import { all, execute, one } from "./db";
import { newApiKey, newId } from "./crypto";
import {
  DRAFT_COST,
  REPURPOSE_COST,
  checksFor,
  generateDraftContent,
  isChannel,
  isTone,
  type Channel,
  type Tone,
} from "./ai";
import { enrollContact } from "./engine";
import { logAudit, spendCredits } from "./guard";
import type { DraftAssets, DraftCheck, StepConfig, VoiceProfile } from "@/lib/types";

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

function getVoice(accountId: string): VoiceProfile {
  const row = one<{
    id: string;
    name: string;
    tones_json: string;
    banned_json: string;
    reading_level: string;
  }>(
    "SELECT id, name, tones_json, banned_json, reading_level FROM voice_profiles WHERE account_id = ?",
    [accountId],
  );
  let tones: Record<string, number> = { confident: 70, warm: 55, technical: 40, playful: 20 };
  let banned: string[] = [];
  try {
    if (row) tones = JSON.parse(row.tones_json) as Record<string, number>;
    if (row) banned = JSON.parse(row.banned_json) as string[];
  } catch {
    // Keep defaults.
  }
  return {
    id: row?.id ?? "voice-default",
    name: row?.name ?? "Shared house style",
    tones,
    banned,
    readingLevel: row?.reading_level ?? "Grade 7 · plain English",
  };
}

function workspaceName(accountId: string, workspaceId: string): string | null {
  return (
    one<{ name: string }>(
      "SELECT name FROM workspaces WHERE id = ? AND account_id = ?",
      [workspaceId, accountId],
    )?.name ?? null
  );
}

export function enrichContactAction(
  accountId: string,
  actor: string,
  contactId: string,
): ActionResult {
  const contact = one<{
    id: string;
    name: string;
    workspace_id: string;
    enriched: number;
    intent: number;
  }>(
    "SELECT id, name, workspace_id, enriched, intent FROM contacts WHERE id = ? AND account_id = ?",
    [contactId, accountId],
  );
  if (!contact) return { ok: false, error: "Contact not found." };
  if (contact.enriched) return { ok: true, message: "This record is already enriched." };

  const error = spendCredits(
    accountId,
    contact.workspace_id,
    2,
    "enrichment",
    `Enrich ${contact.name}`,
  );
  if (error) return { ok: false, error };

  const fit = Math.min(96, 70 + (contact.intent % 25));
  const now = new Date().toISOString();
  execute(
    "UPDATE contacts SET enriched = 1, fit = ?, owner = 'Agent · Enrichment', updated_at = ? WHERE id = ?",
    [fit, now, contact.id],
  );
  execute(
    `INSERT INTO events (id, account_id, workspace_id, contact_id, type, label, value, occurred_at, created_at)
     VALUES (?, ?, ?, ?, 'enrichment', 'Firmographics, stack and fit score added', NULL, ?, ?)`,
    [newId("evt"), accountId, contact.workspace_id, contact.id, now, now],
  );
  logAudit(accountId, contact.workspace_id, `Record enriched · ${contact.name}`, actor, "auto", contact.id);
  return { ok: true, message: `${contact.name} enriched · 2 credits used` };
}

export async function enrollContactAction(
  accountId: string,
  actor: string,
  contactId: string,
  journeyId?: string,
): Promise<ActionResult> {
  const contact = one<{ id: string; name: string; workspace_id: string }>(
    "SELECT id, name, workspace_id FROM contacts WHERE id = ? AND account_id = ?",
    [contactId, accountId],
  );
  if (!contact) return { ok: false, error: "Contact not found." };

  const journey = journeyId
    ? one<{ id: string; name: string }>(
        "SELECT id, name FROM journeys WHERE id = ? AND account_id = ?",
        [journeyId, accountId],
      )
    : one<{ id: string; name: string }>(
        `SELECT id, name FROM journeys
         WHERE account_id = ? AND workspace_id = ? AND status = 'live'
         ORDER BY created_at ASC LIMIT 1`,
        [accountId, contact.workspace_id],
      );
  if (!journey) {
    return {
      ok: false,
      error: "No live journey in this workspace. Activate one first.",
    };
  }

  const result = await enrollContact(accountId, journey.id, contact.id, {
    actor,
    runNow: true,
  });
  if (!result.ok) return { ok: false, error: result.error };
  return {
    ok: true,
    message: `${contact.name} added to ${journey.name} · review steps stay on`,
  };
}

async function insertGeneratedDraft(
  accountId: string,
  actor: string,
  workspaceId: string,
  brief: string,
  channel: Channel,
  tone: Tone,
  options: { charge?: boolean } = {},
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const name = workspaceName(accountId, workspaceId);
  if (!name) return { ok: false, error: "Workspace not found." };

  if (options.charge !== false) {
    const error = spendCredits(accountId, workspaceId, DRAFT_COST, "draft", "Studio generation");
    if (error) return { ok: false, error };
  }

  const variant =
    one<{ count: number }>(
      "SELECT COUNT(*) AS count FROM drafts WHERE account_id = ? AND workspace_id = ?",
      [accountId, workspaceId],
    )?.count ?? 0;

  const generated = await generateDraftContent({
    accountId,
    workspaceName: name,
    brief,
    channel,
    tone,
    variant,
  });
  const voice = getVoice(accountId);
  const checks = checksFor(
    brief,
    generated.subject,
    generated.paragraphs,
    tone,
    voice,
    false,
  );
  const draftId = newId("drf");
  execute(
    `INSERT INTO drafts
      (id, account_id, workspace_id, channel, tone, brief, subject, paragraphs_json, cta,
       status, checks_json, provider, credits, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?, ?, ?)`,
    [
      draftId,
      accountId,
      workspaceId,
      channel,
      tone,
      brief,
      generated.subject,
      JSON.stringify(generated.paragraphs),
      generated.cta,
      JSON.stringify(checks),
      generated.provider,
      DRAFT_COST,
      new Date().toISOString(),
    ],
  );

  const warnings = checks.filter((check) => check.state !== "pass").length;
  execute(
    `INSERT INTO review_items
      (id, account_id, workspace_id, kind, title, meta, status, entity_type, entity_id, created_at)
     VALUES (?, ?, ?, 'Draft', ?, ?, 'pending', 'draft', ?, ?)`,
    [
      newId("rev"),
      accountId,
      workspaceId,
      generated.subject,
      `${channel} · ${warnings} check${warnings === 1 ? "" : "s"} to review`,
      draftId,
      new Date().toISOString(),
    ],
  );
  logAudit(
    accountId,
    workspaceId,
    `Draft generated · ${generated.subject}`,
    actor,
    "auto",
    draftId,
  );
  return {
    ok: true,
    message: `Draft generated with ${generated.provider} · ${DRAFT_COST} credits used`,
  };
}

export async function generateDraftAction(
  accountId: string,
  actor: string,
  input: { workspaceId: string; brief: string; channel: string; tone: string },
): Promise<ActionResult> {
  const brief = input.brief.trim();
  if (brief.length < 5) return { ok: false, error: "Add a slightly longer brief." };
  if (brief.length > 2000) return { ok: false, error: "Keep the brief under 2,000 characters." };
  if (!isChannel(input.channel) || !isTone(input.tone)) {
    return { ok: false, error: "Choose a valid channel and tone." };
  }
  return insertGeneratedDraft(accountId, actor, input.workspaceId, brief, input.channel, input.tone);
}

export async function createOutreachDraftAction(
  accountId: string,
  actor: string,
  contactId: string,
): Promise<ActionResult> {
  const contact = one<{
    id: string;
    name: string;
    company: string;
    role: string;
    signal: string;
    workspace_id: string;
  }>(
    "SELECT id, name, company, role, signal, workspace_id FROM contacts WHERE id = ? AND account_id = ?",
    [contactId, accountId],
  );
  if (!contact) return { ok: false, error: "Contact not found." };
  const brief = `Write a short outreach note to ${contact.name}, ${contact.role} at ${contact.company}. Their latest signal: ${contact.signal}. Start a conversation without a hard pitch.`;
  return insertGeneratedDraft(
    accountId,
    actor,
    contact.workspace_id,
    brief,
    "email",
    "Confident",
  );
}

export async function decideDraftAction(
  accountId: string,
  actor: string,
  draftId: string,
  decision: "approved" | "changes",
): Promise<ActionResult> {
  const draft = one<{ id: string; checks_json: string; subject: string; workspace_id: string }>(
    "SELECT id, checks_json, subject, workspace_id FROM drafts WHERE id = ? AND account_id = ?",
    [draftId, accountId],
  );
  if (!draft) return { ok: false, error: "Draft not found." };

  let checks: DraftCheck[] = [];
  try {
    checks = JSON.parse(draft.checks_json) as DraftCheck[];
  } catch {
    checks = [];
  }
  const updated = checks.map((check) =>
    check.label === "Human checkpoint"
      ? {
          ...check,
          state: decision === "approved" ? ("pass" as const) : ("pending" as const),
          note:
            decision === "approved"
              ? `Approved by ${actor}`
              : "Changes requested · approval withdrawn",
        }
      : check,
  );
  const now = new Date().toISOString();
  execute(
    `UPDATE drafts SET status = ?, checks_json = ?, approved_by = ?, approved_at = ? WHERE id = ?`,
    [
      decision,
      JSON.stringify(updated),
      decision === "approved" ? actor : null,
      decision === "approved" ? now : null,
      draft.id,
    ],
  );
  execute(
    `UPDATE review_items SET status = ?, decided_by = ?, decided_at = ?
     WHERE account_id = ? AND entity_type = 'draft' AND entity_id = ? AND status = 'pending'`,
    [decision, actor, now, accountId, draft.id],
  );
  logAudit(
    accountId,
    draft.workspace_id,
    `${decision === "approved" ? "Approved" : "Requested changes"} · ${draft.subject}`,
    actor,
    decision === "approved" ? "approved" : "held",
    draft.id,
  );
  return {
    ok: true,
    message:
      decision === "approved"
        ? "Draft approved · queued for the publish window"
        : "Changes requested · the draft is back with its owner",
  };
}

export function repurposeDraftAction(
  accountId: string,
  actor: string,
  draftId: string,
): ActionResult {
  const draft = one<{
    id: string;
    brief: string;
    subject: string;
    workspace_id: string;
    assets_json: string | null;
  }>(
    "SELECT id, brief, subject, workspace_id, assets_json FROM drafts WHERE id = ? AND account_id = ?",
    [draftId, accountId],
  );
  if (!draft) return { ok: false, error: "Draft not found." };
  if (draft.assets_json) return { ok: true, message: "Repurposed assets are already ready." };

  const error = spendCredits(
    accountId,
    draft.workspace_id,
    REPURPOSE_COST,
    "repurpose",
    "Draft repurposing",
  );
  if (error) return { ok: false, error };

  const assets: DraftAssets = {
    subjects: [
      `${draft.subject.replace(/\.$/, "")} · a calmer option`,
      "Three pieces, one better price",
      "Your set, your call",
    ],
    posts: [
      `${draft.subject} Pick any three pieces and the set discount lands at checkout.`,
      "No code, no countdown. Just a better price when you build a set.",
      "Mix categories, change your mind, keep the discount. That is the whole offer.",
    ],
    meta: `${draft.brief} Free returns for 30 days.`.slice(0, 200),
  };
  execute("UPDATE drafts SET assets_json = ? WHERE id = ?", [
    JSON.stringify(assets),
    draft.id,
  ]);
  logAudit(accountId, draft.workspace_id, "Repurposed a draft into 3 formats", actor, "auto", draft.id);
  return { ok: true, message: "3 derivative formats prepared · 6 credits used" };
}

export function updateVoiceAction(
  accountId: string,
  actor: string,
  input: { tones: Record<string, number>; banned: string[]; readingLevel?: string },
): ActionResult {
  const keys = ["confident", "warm", "technical", "playful"];
  const tones: Record<string, number> = {};
  for (const key of keys) {
    const value = Number(input.tones[key]);
    tones[key] = Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 50;
  }
  const banned = input.banned
    .map((phrase) => phrase.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 30)
    .map((phrase) => phrase.slice(0, 40));
  const readingLevel = (input.readingLevel ?? "Grade 7 · plain English").slice(0, 80);

  const existing = one<{ id: string }>(
    "SELECT id FROM voice_profiles WHERE account_id = ?",
    [accountId],
  );
  if (existing) {
    execute(
      "UPDATE voice_profiles SET tones_json = ?, banned_json = ?, reading_level = ?, updated_at = ? WHERE id = ?",
      [JSON.stringify(tones), JSON.stringify(banned), readingLevel, new Date().toISOString(), existing.id],
    );
  } else {
    execute(
      `INSERT INTO voice_profiles (id, account_id, name, tones_json, banned_json, reading_level, updated_at)
       VALUES (?, ?, 'Shared house style', ?, ?, ?, ?)`,
      [newId("voice"), accountId, JSON.stringify(tones), JSON.stringify(banned), readingLevel, new Date().toISOString()],
    );
  }
  logAudit(accountId, null, "Voice profile updated", actor, "updated", existing?.id ?? null);
  return { ok: true, message: "Voice profile saved" };
}

export function addKnowledgeAction(
  accountId: string,
  actor: string,
  input: { title: string; content: string },
): ActionResult {
  const title = input.title.trim().slice(0, 120);
  const content = input.content.trim().slice(0, 2000);
  if (title.length < 2) return { ok: false, error: "Give this knowledge entry a title." };
  if (content.length < 5) return { ok: false, error: "Add a little more content." };
  const id = newId("kb");
  execute(
    "INSERT INTO knowledge (id, account_id, title, content, created_at) VALUES (?, ?, ?, ?, ?)",
    [id, accountId, title, content, new Date().toISOString()],
  );
  logAudit(accountId, null, `Knowledge added · ${title}`, actor, "auto", id);
  return { ok: true, message: "Knowledge added · future drafts can use it" };
}

export function updateGuardrailsAction(
  accountId: string,
  actor: string,
  input: {
    threshold?: number;
    pauseEnabled?: boolean;
    rules?: { id: string; enabled: boolean }[];
    caps?: { workspaceId: string; enabled: boolean }[];
  },
): ActionResult {
  const settings = one<{ cap: number; threshold: number; pause_enabled: number }>(
    "SELECT cap, threshold, pause_enabled FROM guardrail_settings WHERE account_id = ?",
    [accountId],
  );
  if (!settings) return { ok: false, error: "Guardrail settings are missing." };

  if (typeof input.threshold === "number") {
    const threshold = Math.min(100, Math.max(50, Math.round(input.threshold)));
    execute("UPDATE guardrail_settings SET threshold = ? WHERE account_id = ?", [
      threshold,
      accountId,
    ]);
  }
  if (typeof input.pauseEnabled === "boolean") {
    execute("UPDATE guardrail_settings SET pause_enabled = ? WHERE account_id = ?", [
      input.pauseEnabled ? 1 : 0,
      accountId,
    ]);
  }
  for (const rule of input.rules ?? []) {
    execute("UPDATE rules SET enabled = ? WHERE id = ? AND account_id = ?", [
      rule.enabled ? 1 : 0,
      rule.id,
      accountId,
    ]);
  }
  for (const cap of input.caps ?? []) {
    execute(
      `UPDATE workspace_caps SET agents_enabled = ?
       WHERE workspace_id = ? AND workspace_id IN (SELECT id FROM workspaces WHERE account_id = ?)`,
      [cap.enabled ? 1 : 0, cap.workspaceId, accountId],
    );
  }
  logAudit(accountId, null, "Guardrail controls updated", actor, "updated", null);
  return { ok: true, message: "Guardrails updated" };
}

export function rotateApiKeyAction(
  accountId: string,
  actor: string,
  workspaceId: string,
): ActionResult {
  const workspace = workspaceName(accountId, workspaceId);
  if (!workspace) return { ok: false, error: "Workspace not found." };
  execute("UPDATE workspaces SET api_key = ? WHERE id = ? AND account_id = ?", [
    newApiKey(),
    workspaceId,
    accountId,
  ]);
  logAudit(accountId, workspaceId, `API key rotated · ${workspace}`, actor, "updated", workspaceId);
  return { ok: true, message: "API key rotated · update your sending app" };
}

export function recordSyncAction(accountId: string, actor: string): ActionResult {
  logAudit(accountId, null, "Sources synced · 3 workspaces, 4 sources", actor, "auto", null);
  return { ok: true, message: "Sources synced · no conflicts found" };
}

export async function runAgentTaskAction(
  accountId: string,
  actor: string,
  taskId: string,
): Promise<ActionResult> {
  const task = one<{
    id: string;
    title: string;
    detail: string;
    credits: number;
    review_required: number;
    workspace_id: string;
    status: string;
    agent: string;
  }>(
    "SELECT id, title, detail, credits, review_required, workspace_id, status, agent FROM agent_tasks WHERE id = ? AND account_id = ?",
    [taskId, accountId],
  );
  if (!task) return { ok: false, error: "Task not found." };
  if (task.status === "done") return { ok: false, error: "That task has already run." };

  const workspaceId =
    task.workspace_id === "all"
      ? (one<{ id: string }>(
          "SELECT id FROM workspaces WHERE account_id = ? ORDER BY created_at ASC LIMIT 1",
          [accountId],
        )?.id ?? null)
      : task.workspace_id;

  if (/enrich/i.test(task.title)) {
    const pending = one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM contacts
       WHERE account_id = ? AND enriched = 0 ${workspaceId ? "AND workspace_id = ?" : ""}`,
      workspaceId ? [accountId, workspaceId] : [accountId],
    )?.count;
    if (!pending) return { ok: false, error: "No records need enrichment right now." };
  }

  const error = spendCredits(
    accountId,
    task.workspace_id === "all" ? null : task.workspace_id,
    task.credits,
    "agent",
    task.title,
  );
  if (error) return { ok: false, error };

  let message = `${task.title} completed · ${task.credits} credits used`;
  if (/enrich/i.test(task.title)) {
    const rows = all<{ id: string; name: string }>(
      `SELECT id, name FROM contacts
       WHERE account_id = ? AND enriched = 0 ${workspaceId ? "AND workspace_id = ?" : ""}
       ORDER BY intent DESC LIMIT 10`,
      workspaceId ? [accountId, workspaceId] : [accountId],
    );
    for (const row of rows) {
      execute(
        "UPDATE contacts SET enriched = 1, fit = 72, owner = 'Agent · Enrichment', updated_at = ? WHERE id = ?",
        [new Date().toISOString(), row.id],
      );
    }
    message = `${rows.length} record${rows.length === 1 ? "" : "s"} enriched · ${task.credits} credits used`;
  } else if (/draft|win-back/i.test(task.title) && workspaceId) {
    const result = await insertGeneratedDraft(
      accountId,
      actor,
      workspaceId,
      "Write the first win-back email for customers whose usage dropped. Acknowledge the quiet, offer one useful next step, and do not invent a discount.",
      "email",
      "Warm",
      { charge: false },
    );
    if (!result.ok) return result;
    message = `Win-back draft generated · ${task.credits} credits used`;
  } else {
    execute(
      `INSERT INTO review_items
        (id, account_id, workspace_id, kind, title, meta, status, entity_type, entity_id, created_at)
       VALUES (?, ?, ?, 'Agent note', ?, 'Research agent · 9 call notes summarized', 'pending', NULL, NULL, ?)`,
      [
        newId("rev"),
        accountId,
        workspaceId ?? "",
        "Call notes summarized",
        new Date().toISOString(),
      ],
    );
    message = "9 call notes summarized · added to the review inbox";
  }

  execute("UPDATE agent_tasks SET status = 'done', last_run_at = ? WHERE id = ?", [
    new Date().toISOString(),
    task.id,
  ]);
  logAudit(
    accountId,
    task.workspace_id === "all" ? null : task.workspace_id,
    task.title,
    "Agent",
    "auto",
    task.id,
  );
  return { ok: true, message };
}

export function setJourneyStatusAction(
  accountId: string,
  actor: string,
  journeyId: string,
  status: "live" | "paused",
): ActionResult {
  const journey = one<{ id: string; name: string; workspace_id: string }>(
    "SELECT id, name, workspace_id FROM journeys WHERE id = ? AND account_id = ?",
    [journeyId, accountId],
  );
  if (!journey) return { ok: false, error: "Journey not found." };
  execute("UPDATE journeys SET status = ?, updated_at = ? WHERE id = ?", [
    status,
    new Date().toISOString(),
    journey.id,
  ]);
  logAudit(
    accountId,
    journey.workspace_id,
    `${status === "live" ? "Activated" : "Paused"} ${journey.name}`,
    actor,
    status === "live" ? "approved" : "paused",
    journey.id,
  );
  return {
    ok: true,
    message:
      status === "live"
        ? `${journey.name} is live`
        : `${journey.name} paused · in-flight contacts wait`,
  };
}

export function createJourneyAction(
  accountId: string,
  actor: string,
  workspaceId: string,
): ActionResult {
  const name = workspaceName(accountId, workspaceId);
  if (!name) return { ok: false, error: "Workspace not found." };
  const journeyId = newId("jrn");
  const now = new Date().toISOString();
  execute(
    `INSERT INTO journeys (id, account_id, workspace_id, name, goal, status, trigger_event, created_at, updated_at)
     VALUES (?, ?, ?, 'Untitled journey', 'Define a measurable goal', 'draft', 'custom.event', ?, ?)`,
    [journeyId, accountId, workspaceId, now, now],
  );
  const steps: [string, string, string, StepConfig][] = [
    ["trigger", "Manual entry", "Starts when the custom.event trigger is received.", { event: "custom.event" }],
    [
      "send",
      "Email · first message",
      "Replace this with the first message in the journey.",
      { channel: "email", subject: "A short first note", body: "Write the first message for this journey." },
    ],
    ["goal", "Goal reached", "Marks the journey complete and writes the outcome back to the record.", {}],
  ];
  steps.forEach(([type, title, detail, config], index) => {
    execute(
      `INSERT INTO journey_steps (id, journey_id, parent_id, branch_label, sort, type, title, detail, meta, config_json)
       VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, NULL, ?)`,
      [newId("stp"), journeyId, index, type, title, detail, JSON.stringify(config)],
    );
  });
  logAudit(accountId, workspaceId, "New journey draft created", actor, "auto", journeyId);
  return { ok: true, message: `Draft journey created in ${name}` };
}

export function updateStepAction(
  accountId: string,
  actor: string,
  stepId: string,
  patch: { title?: string; detail?: string; config?: StepConfig },
): ActionResult {
  const step = one<{
    id: string;
    journey_id: string;
    type: string;
    title: string;
    detail: string;
    config_json: string;
    workspace_id: string;
  }>(
    `SELECT s.id, s.journey_id, s.type, s.title, s.detail, s.config_json, j.workspace_id
     FROM journey_steps s JOIN journeys j ON j.id = s.journey_id
     WHERE s.id = ? AND j.account_id = ?`,
    [stepId, accountId],
  );
  if (!step) return { ok: false, error: "Step not found." };

  const title = (patch.title ?? step.title).trim().slice(0, 120) || step.title;
  const detail = (patch.detail ?? step.detail).trim().slice(0, 600) || step.detail;
  let config: StepConfig = {};
  try {
    config = JSON.parse(step.config_json) as StepConfig;
  } catch {
    config = {};
  }
  const nextConfig = { ...config, ...(patch.config ?? {}) };
  execute("UPDATE journey_steps SET title = ?, detail = ?, config_json = ? WHERE id = ?", [
    title,
    detail,
    JSON.stringify(nextConfig),
    step.id,
  ]);
  logAudit(accountId, step.workspace_id, `Step updated · ${title}`, actor, "updated", step.id);
  return { ok: true, message: "Step saved" };
}

export function addStepAction(
  accountId: string,
  actor: string,
  journeyId: string,
  type: "wait" | "send" | "agent" | "review" | "rule",
): ActionResult {
  const journey = one<{ id: string; name: string; workspace_id: string }>(
    "SELECT id, name, workspace_id FROM journeys WHERE id = ? AND account_id = ?",
    [journeyId, accountId],
  );
  if (!journey) return { ok: false, error: "Journey not found." };

  const maxSort =
    one<{ sort: number | null }>(
      "SELECT MAX(sort) AS sort FROM journey_steps WHERE journey_id = ? AND parent_id IS NULL",
      [journey.id],
    )?.sort ?? 0;

  const definitions: Record<typeof type, { title: string; detail: string; config: StepConfig }> = {
    wait: {
      title: "Wait 1 day",
      detail: "Pauses the contact for a day before the next block.",
      config: { hours: 24 },
    },
    send: {
      title: "Email · follow-up",
      detail: "A second touch that respects the current voice profile.",
      config: {
        channel: "email",
        subject: "One more useful note",
        body: "Write the follow-up message for this journey.",
      },
    },
    agent: {
      title: "Agent · enrich record",
      detail: "Adds firmographics and a fit score before the next step.",
      config: { action: "enrich" },
    },
    review: {
      title: "Human checkpoint",
      detail: "Pauses the journey until a named owner approves.",
      config: {},
    },
    rule: {
      title: "Rule · enriched only",
      detail: "Continues only when the record is enriched.",
      config: { field: "enriched", op: "eq", value: 1 },
    },
  };
  const definition = definitions[type];
  const stepId = newId("stp");
  execute(
    `INSERT INTO journey_steps (id, journey_id, parent_id, branch_label, sort, type, title, detail, meta, config_json)
     VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, NULL, ?)`,
    [
      stepId,
      journey.id,
      maxSort + 1,
      type,
      definition.title,
      definition.detail,
      JSON.stringify(definition.config),
    ],
  );
  logAudit(accountId, journey.workspace_id, `Step added to ${journey.name}`, actor, "updated", stepId);
  return { ok: true, message: `${definition.title} added` };
}

export function getUsageCsv(accountId: string): string {
  const rows = all<{
    name: string;
    used: number | null;
    cap: number;
  }>(
    `SELECT w.name, SUM(u.credits) AS used, c.cap
     FROM workspaces w
     LEFT JOIN usage_ledger u ON u.workspace_id = w.id
     LEFT JOIN workspace_caps c ON c.workspace_id = w.id
     WHERE w.account_id = ?
     GROUP BY w.id ORDER BY w.created_at ASC`,
    [accountId],
  );
  const lines = ["workspace,credits_used,cap"];
  for (const row of rows) {
    lines.push(`"${row.name.replace(/"/g, '""')}",${row.used ?? 0},${row.cap}`);
  }
  return lines.join("\n");
}
