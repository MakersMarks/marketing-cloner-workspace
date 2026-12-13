import { all, one } from "./db";
import { singleUserMode, type SessionUser } from "./auth";
import { money, relativeTime } from "@/lib/format";
import type {
  AgentTask,
  Analytics,
  AutopilotInfo,
  AuditEntry,
  Bootstrap,
  Contact,
  ContactStage,
  Draft,
  DraftCheck,
  FlowNode,
  FlowNodeType,
  Journey,
  JourneyStatus,
  KnowledgeItem,
  BrandProfile,
  MessageRecord,
  ReviewItem,
  RuleCheck,
  SocialChannel,
  SocialInfo,
  SocialPlatform,
  SocialPost,
  StepConfig,
  VoiceProfile,
  Workspace,
} from "@/lib/types";
import { PLATFORM_CHANNELS, connectionReady, latestHooks } from "./social";
import { radarHits, watchTerms } from "./radar";
import { savedWebhook } from "./integrations";
import { getBrand } from "./brand";
import { ensureAutopilot, slotsFor } from "./autopilot";
import { latestResearch, researchFeeds } from "./research";
import { videoBinaryAvailable } from "./video";

const DAY = 24 * 60 * 60 * 1000;

/** Card file names are stored as JSON on the post; the UI needs a URL for each one. */
function cardUrlList(value: string | null, version: string): string[] {
  try {
    const parsed = JSON.parse(value ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((name): name is string => typeof name === "string")
      .map((name) => `/api/social/card/${name}?v=${encodeURIComponent(version)}`);
  } catch {
    return [];
  }
}

type WorkspaceRow = {
  id: string;
  name: string;
  kind: string;
  initials: string;
  accent: string;
  api_key: string;
};

type ContactRow = {
  id: string;
  workspace_id: string;
  name: string;
  email: string;
  company: string;
  role: string;
  signal: string;
  intent: number;
  stage: string;
  enriched: number;
  owner: string;
  value_cents: number;
  fit: number;
  region: string;
  tags_json: string;
  created_at: string;
};

type EventRow = { contact_id: string; label: string; occurred_at: string };

type JourneyRow = {
  id: string;
  workspace_id: string;
  name: string;
  status: string;
  goal: string;
};

type StepRow = {
  id: string;
  journey_id: string;
  parent_id: string | null;
  branch_label: string | null;
  sort: number;
  type: string;
  title: string;
  detail: string;
  meta: string | null;
  config_json: string;
};

type DraftRow = {
  id: string;
  workspace_id: string;
  channel: string;
  tone: string;
  brief: string;
  subject: string;
  paragraphs_json: string;
  cta: string;
  status: string;
  checks_json: string;
  provider: string;
  credits: number;
  assets_json: string | null;
  approved_by: string | null;
  created_at: string;
};

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function dayKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function getBootstrap(user: SessionUser): Bootstrap {
  const { accountId } = user;
  const now = Date.now();

  const workspaceRows = all<WorkspaceRow>(
    `SELECT id, name, kind, initials, accent, api_key
     FROM workspaces WHERE account_id = ? ORDER BY created_at ASC`,
    [accountId],
  );
  const workspaces: Workspace[] = workspaceRows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    initials: row.initials,
    accent: row.accent,
    apiKey: row.api_key,
  }));
  const workspaceIds = new Set(workspaces.map((workspace) => workspace.id));

  const contactRows = all<ContactRow>(
    `SELECT id, workspace_id, name, email, company, role, signal, intent, stage, enriched,
            owner, value_cents, fit, region, tags_json, created_at
     FROM contacts WHERE account_id = ? ORDER BY created_at DESC`,
    [accountId],
  );
  const events = all<EventRow>(
    `SELECT contact_id, label, occurred_at FROM events
     WHERE account_id = ? ORDER BY occurred_at DESC`,
    [accountId],
  );
  const eventsByContact = new Map<string, EventRow[]>();
  for (const event of events) {
    const list = eventsByContact.get(event.contact_id) ?? [];
    if (list.length < 4) list.push(event);
    eventsByContact.set(event.contact_id, list);
  }

  const contacts: Contact[] = contactRows
    .filter((row) => workspaceIds.has(row.workspace_id))
    .map((row) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      name: row.name,
      email: row.email,
      company: row.company,
      role: row.role,
      signal: row.signal,
      intent: row.intent,
      stage: row.stage as ContactStage,
      enriched: Boolean(row.enriched),
      owner: row.owner,
      value: money(row.value_cents / 100),
      customerValue: row.value_cents / 100,
      firstSeen: relativeTime(row.created_at, now),
      fit: row.fit,
      region: row.region,
      tags: parseJson<string[]>(row.tags_json, []),
      timeline: (eventsByContact.get(row.id) ?? []).map((event) => ({
        label: event.label,
        when: relativeTime(event.occurred_at, now),
      })),
    }));

  const journeyRows = all<JourneyRow>(
    `SELECT id, workspace_id, name, status, goal FROM journeys
     WHERE account_id = ? ORDER BY created_at ASC`,
    [accountId],
  );
  const stepRows = all<StepRow>(
    `SELECT s.id, s.journey_id, s.parent_id, s.branch_label, s.sort, s.type, s.title, s.detail,
            s.meta, s.config_json
     FROM journey_steps s
     JOIN journeys j ON j.id = s.journey_id
     WHERE j.account_id = ?
     ORDER BY s.sort ASC`,
    [accountId],
  );
  const stepsByJourney = new Map<string, StepRow[]>();
  for (const row of stepRows) {
    const list = stepsByJourney.get(row.journey_id) ?? [];
    list.push(row);
    stepsByJourney.set(row.journey_id, list);
  }

  const metrics = all<{
    journey_id: string;
    total: number;
    completed: number;
    influenced: number | null;
  }>(
    `SELECT e.journey_id,
            COUNT(*) AS total,
            SUM(CASE WHEN e.status = 'completed' THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN e.status = 'completed' THEN c.value_cents ELSE 0 END) AS influenced
     FROM enrollments e
     JOIN contacts c ON c.id = e.contact_id
     WHERE e.account_id = ? AND e.test_mode = 0
     GROUP BY e.journey_id`,
    [accountId],
  );
  const metricsByJourney = new Map(metrics.map((metric) => [metric.journey_id, metric]));

  function buildNode(row: StepRow, rows: StepRow[]): FlowNode {
    const children = rows.filter((step) => step.parent_id === row.id).sort((a, b) => a.sort - b.sort);
    let paths: { label: string; nodes: FlowNode[] }[] | undefined;
    if (row.type === "branch") {
      const labels: string[] = [];
      for (const child of children) {
        const label = child.branch_label ?? "Path";
        if (!labels.includes(label)) labels.push(label);
      }
      paths = labels.map((label) => ({
        label,
        nodes: children
          .filter((child) => (child.branch_label ?? "Path") === label)
          .map((child) => buildNode(child, rows)),
      }));
    }
    return {
      id: row.id,
      type: row.type as FlowNodeType,
      title: row.title,
      detail: row.detail,
      meta: row.meta ?? undefined,
      config: parseJson<StepConfig>(row.config_json, {}),
      paths,
    };
  }

  const journeys: Journey[] = journeyRows
    .filter((row) => workspaceIds.has(row.workspace_id))
    .map((row) => {
      const rows = stepsByJourney.get(row.id) ?? [];
      const root = rows.filter((step) => step.parent_id === null).sort((a, b) => a.sort - b.sort);
      const metric = metricsByJourney.get(row.id);
      const total = metric?.total ?? 0;
      const completed = metric?.completed ?? 0;
      const trigger = root.find((step) => step.type === "trigger");
      return {
        id: row.id,
        workspaceId: row.workspace_id,
        name: row.name,
        status: row.status as JourneyStatus,
        goal: row.goal,
        trigger: trigger?.title ?? "Custom event",
        enrolled: total,
        completion: total > 0 ? Math.round((completed / total) * 100) : 0,
        influenced: money((metric?.influenced ?? 0) / 100),
        steps: root.map((step) => buildNode(step, rows)),
      };
    });

  const taskRows = all<{
    id: string;
    workspace_id: string;
    title: string;
    detail: string;
    credits: number;
    review_required: number;
    agent: string;
    status: string;
  }>(
    `SELECT id, workspace_id, title, detail, credits, review_required, agent, status
     FROM agent_tasks WHERE account_id = ? ORDER BY created_at ASC`,
    [accountId],
  );
  const tasks: AgentTask[] = taskRows.map((row) => ({
    id: row.id,
    workspaceId: row.workspace_id === "all" ? "all" : row.workspace_id,
    title: row.title,
    detail: row.detail,
    credits: row.credits,
    review: Boolean(row.review_required),
    agent: row.agent,
    status: row.status as AgentTask["status"],
  }));

  const reviewRows = all<{
    id: string;
    workspace_id: string;
    kind: string;
    title: string;
    meta: string;
    status: string;
    created_at: string;
  }>(
    `SELECT id, workspace_id, kind, title, meta, status, created_at
     FROM review_items WHERE account_id = ? ORDER BY created_at DESC LIMIT 20`,
    [accountId],
  );
  const reviews: ReviewItem[] = reviewRows
    .filter((row) => workspaceIds.has(row.workspace_id))
    .map((row) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      kind: row.kind as ReviewItem["kind"],
      title: row.title,
      meta: row.meta,
      status: row.status as ReviewItem["status"],
      createdAt: row.created_at,
    }));

  const auditRows = all<{
    id: string;
    action: string;
    actor: string;
    state: string;
    created_at: string;
  }>(
    `SELECT id, action, actor, state, created_at FROM audit_log
     WHERE account_id = ? ORDER BY created_at DESC LIMIT 12`,
    [accountId],
  );
  const audit: AuditEntry[] = auditRows.map((row) => ({
    id: row.id,
    action: row.action,
    who: row.actor,
    when: relativeTime(row.created_at, now),
    state: row.state as AuditEntry["state"],
  }));

  const ruleRows = all<{
    id: string;
    name: string;
    detail: string;
    enabled: number;
    last_run: string;
    tone: string;
  }>(
    `SELECT id, name, detail, enabled, last_run, tone FROM rules
     WHERE account_id = ? ORDER BY rowid ASC`,
    [accountId],
  );
  const rules: RuleCheck[] = ruleRows.map((row) => ({
    id: row.id,
    name: row.name,
    detail: row.detail,
    enabled: Boolean(row.enabled),
    last: row.last_run,
    tone: row.tone === "watch" ? "watch" : "ok",
  }));

  const settings = one<{ cap: number; threshold: number; pause_enabled: number }>(
    "SELECT cap, threshold, pause_enabled FROM guardrail_settings WHERE account_id = ?",
    [accountId],
  );
  const creditsCap = settings?.cap ?? 2000;
  const creditsUsed =
    one<{ used: number | null }>(
      "SELECT SUM(credits) AS used FROM usage_ledger WHERE account_id = ?",
      [accountId],
    )?.used ?? 0;

  const capRows = all<{ workspace_id: string; cap: number; agents_enabled: number }>(
    `SELECT c.workspace_id, c.cap, c.agents_enabled
     FROM workspace_caps c JOIN workspaces w ON w.id = c.workspace_id
     WHERE w.account_id = ?`,
    [accountId],
  );
  const workspaceUsage = new Map(
    all<{ workspace_id: string; used: number | null }>(
      `SELECT workspace_id, SUM(credits) AS used FROM usage_ledger
       WHERE account_id = ? GROUP BY workspace_id`,
      [accountId],
    ).map((row) => [row.workspace_id, row.used ?? 0]),
  );

  const activeEnrollments =
    one<{ count: number }>(
      "SELECT COUNT(DISTINCT contact_id) AS count FROM enrollments WHERE account_id = ? AND test_mode = 0",
      [accountId],
    )?.count ?? 0;
  const customerCount = contacts.filter((contact) => contact.stage === "Customer").length;
  const qualified = contacts.filter((contact) => contact.intent >= 80).length;

  const pipeline = [
    { label: "Captured", count: contacts.length },
    { label: "Enriched", count: contacts.filter((contact) => contact.enriched).length },
    { label: "Qualified", count: qualified },
    { label: "In journey", count: activeEnrollments },
    { label: "Customer", count: customerCount },
  ];

  const seriesDays = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now - (6 - index) * DAY);
    return dayKey(date);
  });
  const eventSeries = new Map(
    all<{ day: string; total: number }>(
      `SELECT substr(occurred_at, 1, 10) AS day, COUNT(*) AS total
       FROM events WHERE account_id = ? AND occurred_at >= ?
       GROUP BY day`,
      [accountId, new Date(now - 7 * DAY).toISOString()],
    ).map((row) => [row.day, row.total]),
  );
  const creditSeries = new Map(
    all<{ day: string; total: number | null }>(
      `SELECT substr(created_at, 1, 10) AS day, SUM(credits) AS total
       FROM usage_ledger WHERE account_id = ? AND created_at >= ?
       GROUP BY day`,
      [accountId, new Date(now - 7 * DAY).toISOString()],
    ).map((row) => [row.day, row.total ?? 0]),
  );
  const reviewSeries = new Map(
    all<{ day: string; total: number }>(
      `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS total
       FROM review_items WHERE account_id = ? AND created_at >= ?
       GROUP BY day`,
      [accountId, new Date(now - 7 * DAY).toISOString()],
    ).map((row) => [row.day, row.total]),
  );

  const nextMonth = new Date();
  nextMonth.setMonth(nextMonth.getMonth() + 1, 1);
  const resetInDays = Math.max(1, Math.ceil((nextMonth.getTime() - now) / DAY));

  const analytics: Analytics = {
    qualified,
    liveJourneys: journeys.filter((journey) => journey.status === "live").length,
    totalJourneys: journeys.length,
    awaitingReview: reviews.filter((review) => review.status === "pending").length,
    creditsUsed,
    creditsCap,
    resetInDays,
    pipeline,
    series: {
      intent: seriesDays.map((day) => eventSeries.get(day) ?? 0),
      credits: seriesDays.map((day) => creditSeries.get(day) ?? 0),
      reviews: seriesDays.map((day) => reviewSeries.get(day) ?? 0),
    },
  };

  const guardrails = {
    threshold: settings?.threshold ?? 90,
    pauseEnabled: Boolean(settings?.pause_enabled ?? 1),
    caps: capRows.map((row) => ({
      workspaceId: row.workspace_id,
      cap: row.cap,
      enabled: Boolean(row.agents_enabled),
      used: workspaceUsage.get(row.workspace_id) ?? 0,
    })),
  };

  const voiceRow = one<{
    id: string;
    name: string;
    tones_json: string;
    banned_json: string;
    reading_level: string;
  }>(
    "SELECT id, name, tones_json, banned_json, reading_level FROM voice_profiles WHERE account_id = ?",
    [accountId],
  );
  const profile: VoiceProfile = {
    id: voiceRow?.id ?? "voice-default",
    name: voiceRow?.name ?? "Shared house style",
    tones: parseJson<Record<string, number>>(voiceRow?.tones_json ?? null, {
      confident: 70,
      warm: 55,
      technical: 40,
      playful: 20,
    }),
    banned: parseJson<string[]>(voiceRow?.banned_json ?? null, []),
    readingLevel: voiceRow?.reading_level ?? "Grade 7 · plain English",
  };

  const knowledge: KnowledgeItem[] = all<{ id: string; title: string; content: string }>(
    "SELECT id, title, content FROM knowledge WHERE account_id = ? ORDER BY created_at ASC",
    [accountId],
  );

  const draftRows = all<DraftRow>(
    `SELECT id, workspace_id, channel, tone, brief, subject, paragraphs_json, cta, status,
            checks_json, provider, credits, assets_json, approved_by, created_at
     FROM drafts WHERE account_id = ? ORDER BY created_at DESC LIMIT 10`,
    [accountId],
  );
  const drafts: Draft[] = draftRows.map((row) => ({
    id: row.id,
    workspaceId: row.workspace_id,
    channel: row.channel as Draft["channel"],
    tone: row.tone,
    brief: row.brief,
    subject: row.subject,
    paragraphs: parseJson<string[]>(row.paragraphs_json, []),
    cta: row.cta,
    status: row.status as Draft["status"],
    checks: parseJson<DraftCheck[]>(row.checks_json, []),
    provider: row.provider,
    credits: row.credits,
    createdAt: row.created_at,
    approvedBy: row.approved_by ?? undefined,
    assets: parseJson<Draft["assets"]>(row.assets_json, undefined),
  }));

  const messageRows = all<{
    id: string;
    name: string;
    channel: string;
    subject: string;
    status: string;
    provider: string;
    sent_at: string | null;
    created_at: string;
  }>(
    `SELECT m.id, c.name, m.channel, m.subject, m.status, m.provider, m.sent_at, m.created_at
     FROM messages m JOIN contacts c ON c.id = m.contact_id
     WHERE m.account_id = ? ORDER BY COALESCE(m.sent_at, m.created_at) DESC LIMIT 20`,
    [accountId],
  );
  const messages: MessageRecord[] = messageRows.map((row) => ({
    id: row.id,
    contactName: row.name,
    channel: row.channel,
    subject: row.subject,
    status: row.status,
    provider: row.provider,
    sentAt: relativeTime(row.sent_at ?? row.created_at, now),
  }));

  const account = one<{ name: string; is_sample: number }>(
    "SELECT name, is_sample FROM accounts WHERE id = ?",
    [accountId],
  );

  const groqConfigured = Boolean(process.env.GROQ_API_KEY);
  const openAiConfigured = Boolean(process.env.AI_API_KEY) && process.env.AI_PROVIDER === "openai";
  const aiConfigured = groqConfigured || openAiConfigured;
  const aiProvider = groqConfigured
    ? `groq · ${process.env.AI_MODEL || "openai/gpt-oss-120b"}`
    : openAiConfigured
      ? (process.env.AI_MODEL || "gpt-4o-mini")
      : "local";
  const brevoConfigured = Boolean(process.env.BREVO_API_KEY);
  const resendConfigured = Boolean(process.env.EMAIL_API_KEY);
  const emailProvider = brevoConfigured ? "brevo" : resendConfigured ? "resend" : "outbox";

  const socialAccountRows = all<{
    platform: string;
    handle: string;
    status: string;
    expires_at: string | null;
    external_id: string;
    access_token: string;
    refresh_token: string;
    client_id: string;
    client_secret: string;
  }>(
    `SELECT platform, handle, status, expires_at, external_id, access_token, refresh_token,
            client_id, client_secret
     FROM social_accounts WHERE account_id = ?`,
    [accountId],
  );
  const socialByPlatform = new Map(socialAccountRows.map((row) => [row.platform, row]));
  const daysLeft = (expiry: string | null | undefined): number | undefined => {
    if (!expiry) return undefined;
    const left = Date.parse(expiry) - Date.now();
    return Number.isNaN(left) ? undefined : Math.floor(left / (24 * 60 * 60 * 1000));
  };
  const channels: SocialChannel[] = PLATFORM_CHANNELS.map((channel) => ({
    platform: channel.platform,
    label: channel.label,
    short: channel.short,
    limit: channel.limit,
    note: channel.note,
    video: channel.video,
    docs: channel.docs,
    setup: channel.setup,
    fields: channel.fields,
    // A row that is missing a field publishing needs must not show as connected.
    connected:
      socialByPlatform.get(channel.platform)?.status === "connected" &&
      connectionReady(socialByPlatform.get(channel.platform)),
    handle: socialByPlatform.get(channel.platform)?.handle || undefined,
    expiresIn: daysLeft(socialByPlatform.get(channel.platform)?.expires_at),
  }));

  const socialPostRows = all<{
    id: string;
    workspace_id: string;
    platform: string;
    body: string;
    status: string;
    scheduled_at: string | null;
    posted_at: string | null;
    external_url: string | null;
    media_path: string | null;
    card_path: string | null;
    cards_json: string | null;
    error: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, workspace_id, platform, body, status, scheduled_at, posted_at, external_url,
            media_path, card_path, cards_json, error, created_at, updated_at
     FROM social_posts WHERE account_id = ? ORDER BY created_at DESC LIMIT 24`,
    [accountId],
  );
  const posts: SocialPost[] = socialPostRows
    .filter((row) => workspaceIds.has(row.workspace_id))
    .map((row) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      platform: row.platform as SocialPlatform,
      body: row.body,
      status: row.status as SocialPost["status"],
      mediaUrl: row.media_path ? `/api/social/media/${row.media_path}` : undefined,
      cardUrl: row.card_path
        ? `/api/social/card/${row.card_path}?v=${encodeURIComponent(row.updated_at)}`
        : undefined,
      cardUrls: cardUrlList(row.cards_json, row.updated_at),
      scheduledAt: row.scheduled_at ?? undefined,
      postedAt: row.posted_at ?? undefined,
      externalUrl: row.external_url ?? undefined,
      error: row.error ?? undefined,
      createdAt: relativeTime(row.created_at, now),
    }));

  // Unwindowed queue: approvals and the calendar must count exactly what approve-all touches.
  const queued: SocialPost[] = all<{
    id: string;
    workspace_id: string;
    platform: string;
    body: string;
    status: string;
    scheduled_at: string | null;
    posted_at: string | null;
    external_url: string | null;
    media_path: string | null;
    card_path: string | null;
    cards_json: string | null;
    error: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, workspace_id, platform, body, status, scheduled_at, posted_at, external_url,
            media_path, card_path, cards_json, error, created_at, updated_at
     FROM social_posts
     WHERE account_id = ? AND status IN ('scheduled', 'pending_review')
     ORDER BY scheduled_at ASC`,
    [accountId],
  )
    .filter((row) => workspaceIds.has(row.workspace_id))
    .map((row) => ({
      id: row.id,
      workspaceId: row.workspace_id,
      platform: row.platform as SocialPlatform,
      body: row.body,
      status: row.status as SocialPost["status"],
      mediaUrl: row.media_path ? `/api/social/media/${row.media_path}` : undefined,
      cardUrl: row.card_path
        ? `/api/social/card/${row.card_path}?v=${encodeURIComponent(row.updated_at)}`
        : undefined,
      cardUrls: cardUrlList(row.cards_json, row.updated_at),
      scheduledAt: row.scheduled_at ?? undefined,
      postedAt: row.posted_at ?? undefined,
      externalUrl: row.external_url ?? undefined,
      error: row.error ?? undefined,
      createdAt: relativeTime(row.created_at, now),
    }));

  const storedBrand = getBrand(accountId);
  const brand: BrandProfile | null = storedBrand
    ? {
        website: storedBrand.website,
        name: storedBrand.name,
        oneLiner: storedBrand.oneLiner,
        audience: storedBrand.audience,
        pillars: storedBrand.pillars,
        keywords: storedBrand.keywords,
        offers: storedBrand.offers,
        tones: storedBrand.tones,
        readingLevel: storedBrand.readingLevel,
        pages: storedBrand.pages,
        provider: storedBrand.provider,
        analyzedAt: relativeTime(storedBrand.analyzedAt, now),
        language: storedBrand.language,
        colors: storedBrand.colors,
      }
    : null;

  const autopilotRow = ensureAutopilot(accountId);
  const autopilot: AutopilotInfo = {
    settings: {
      enabled: Boolean(autopilotRow.enabled),
      postsPerWeek: autopilotRow.posts_per_week,
      requireApproval: Boolean(autopilotRow.require_approval),
      autoVideo: Boolean(autopilotRow.auto_video),
      workspaceId: autopilotRow.workspace_id ?? undefined,
      lastRunAt: autopilotRow.last_run_at ? relativeTime(autopilotRow.last_run_at, now) : undefined,
      lastResult: autopilotRow.last_result ?? undefined,
    },
    slots: slotsFor(accountId, false).map((slot) => ({
      id: slot.id,
      platform: slot.platform as SocialPlatform,
      weekday: slot.weekday,
      hour: slot.hour,
      enabled: Boolean(slot.enabled),
    })),
    queued,
  };

  const social: SocialInfo = {
    channels,
    posts,
    research: latestResearch(accountId).map((row) => ({
      id: row.id,
      title: row.title,
      url: row.url,
      source: row.source,
      summary: row.summary,
      angle: row.angle,
      score: row.score,
      createdAt: relativeTime(row.created_at, now),
    })),
    radar: {
      terms: watchTerms(accountId).map((row) => ({
        id: row.id,
        term: row.term,
        kind: (["brand", "competitor", "topic"].includes(row.kind) ? row.kind : "topic") as
          | "brand"
          | "competitor"
          | "topic",
      })),
      hits: radarHits(accountId, 40).map((row) => ({
        id: row.id,
        term: row.term,
        source: row.source,
        title: row.title,
        url: row.url,
        author: row.author,
        summary: row.summary,
        score: row.score,
        publishedAt: row.published_at ? relativeTime(row.published_at, now) : undefined,
        createdAt: relativeTime(row.created_at, now),
      })),
    },
    hooks: latestHooks(accountId).map((row) => ({
      id: row.id,
      researchId: row.research_id,
      hook: row.hook,
      score: row.score,
    })),
    webhookUrl: savedWebhook(accountId),
    videoEnabled: videoBinaryAvailable(),
    feeds: researchFeeds(),
  };

  return {
    user: { id: user.id, name: user.name, email: user.email },
    singleUser: singleUserMode(),
    sampleData: Boolean(account?.is_sample),
    account: { id: accountId, name: account?.name ?? "Workspace" },
    workspaces,
    contacts,
    journeys,
    tasks,
    reviews,
    audit,
    rules,
    analytics,
    guardrails,
    studio: { profile, knowledge, drafts },
    messages,
    brand,
    social,
    autopilot,
    delivery: {
      aiProvider,
      emailProvider,
      emailConfigured: brevoConfigured || resendConfigured,
      aiConfigured,
      webhookUrl: `${process.env.APP_URL || "http://localhost:3000"}/api/v1/events`,
    },
  };
}
