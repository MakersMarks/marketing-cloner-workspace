import { all, execute, one } from "./db";
import { newId } from "./crypto";
import { logAudit } from "./guard";
import { brandBrief, getBrand } from "./brand";
import { aiConfig, chatJson } from "./llm";
import { readInbox, sendInboxReply, type InboxItem, type InboxPayload } from "./inbox";

/**
 * Automatic replies to comments on the owner's own posts.
 *
 * Two hard rules:
 * 1. This module never invents a fact. Without a model key it queues the comment and says why.
 * 2. Billing, legal, safety and complaint comments always wait for a person. No exception.
 *
 * Everything is off until the owner switches it on. Sending is capped per rolling 24 hours,
 * and each comment is answered at most once per account and platform.
 */

export type AutoReplySettings = {
  enabled: boolean;
  maxPerDay: number;
  requireApproval: boolean;
  lastRunAt: string | null;
};

export type AutoReplyRow = {
  id: string;
  platform: string;
  itemId: string;
  author: string;
  text: string;
  draft: string;
  status: "pending" | "sent" | "skipped" | "failed";
  reason: string;
  error: string;
  createdAt: string;
  sentAt: string | null;
};

export type AutoReplyState = {
  settings: AutoReplySettings;
  queue: AutoReplyRow[];
  aiReady: boolean;
  sentToday: number;
};

type SettingsRow = {
  account_id: string;
  enabled: number;
  max_per_day: number;
  require_approval: number;
  last_run_at: string | null;
  updated_at: string;
};

type QueueRow = {
  id: string;
  platform: string;
  item_id: string;
  author: string;
  text: string;
  draft: string;
  status: string;
  reason: string | null;
  error: string | null;
  created_at: string;
  sent_at: string | null;
};

const SENSITIVE = [
  "refund",
  "lawsuit",
  "legal",
  "lawyer",
  "scam",
  "guarantee",
  "cancel",
  "billing",
  "invoice",
  "charge",
  "price",
  "pricing",
  "contract",
  "complaint",
  "angry",
  "terrible",
  "hack",
  "breach",
];

const MAX_NEW_PER_SWEEP = 5;
const SWEEP_MINUTES = 15;
const running = new Set<string>();

let ensured = false;

function ensureTables(): void {
  if (ensured) return;
  execute(`
    CREATE TABLE IF NOT EXISTS autoreply_settings (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id),
      enabled INTEGER NOT NULL DEFAULT 0,
      max_per_day INTEGER NOT NULL DEFAULT 3,
      require_approval INTEGER NOT NULL DEFAULT 1,
      last_run_at TEXT,
      updated_at TEXT NOT NULL
    )
  `);
  execute(`
    CREATE TABLE IF NOT EXISTS autoreply_queue (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      platform TEXT NOT NULL,
      item_id TEXT NOT NULL,
      author TEXT NOT NULL,
      text TEXT NOT NULL,
      draft TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      reason TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      sent_at TEXT,
      UNIQUE(account_id, platform, item_id)
    )
  `);
  try {
    execute(
      "CREATE INDEX IF NOT EXISTS idx_autoreply_status ON autoreply_queue(account_id, status, created_at)",
    );
  } catch {
    // An index only speeds reads. It never blocks a reply.
  }
  ensured = true;
}

function iso(value: number): string {
  return new Date(value).toISOString();
}

function toSettings(row: SettingsRow): AutoReplySettings {
  return {
    enabled: Boolean(row.enabled),
    maxPerDay: row.max_per_day,
    requireApproval: Boolean(row.require_approval),
    lastRunAt: row.last_run_at,
  };
}

function toRow(row: QueueRow): AutoReplyRow {
  return {
    id: row.id,
    platform: row.platform,
    itemId: row.item_id,
    author: row.author,
    text: row.text,
    draft: row.draft,
    status: (["pending", "sent", "skipped", "failed"].includes(row.status)
      ? row.status
      : "pending") as AutoReplyRow["status"],
    reason: row.reason ?? "",
    error: row.error ?? "",
    createdAt: row.created_at,
    sentAt: row.sent_at,
  };
}

function ensureSettings(accountId: string): AutoReplySettings {
  ensureTables();
  const now = new Date().toISOString();
  const existing = one<SettingsRow>(
    "SELECT account_id, enabled, max_per_day, require_approval, last_run_at, updated_at FROM autoreply_settings WHERE account_id = ?",
    [accountId],
  );
  if (existing) return toSettings(existing);
  execute(
    `INSERT INTO autoreply_settings (account_id, enabled, max_per_day, require_approval, last_run_at, updated_at)
     VALUES (?, 0, 3, 1, NULL, ?)`,
    [accountId, now],
  );
  return { enabled: false, maxPerDay: 3, requireApproval: true, lastRunAt: null };
}

function sentInLastDay(accountId: string): number {
  const cutoff = iso(Date.now() - 24 * 60 * 60 * 1000);
  const row = one<{ total: number | null }>(
    "SELECT COUNT(*) AS total FROM autoreply_queue WHERE account_id = ? AND status = 'sent' AND sent_at > ?",
    [accountId, cutoff],
  );
  return row?.total ?? 0;
}

export function getAutoReplyState(accountId: string): AutoReplyState {
  const settings = ensureSettings(accountId);
  const queue = all<QueueRow>(
    `SELECT id, platform, item_id, author, text, draft, status, reason, error, created_at, sent_at
     FROM autoreply_queue WHERE account_id = ? ORDER BY created_at DESC LIMIT 40`,
    [accountId],
  ).map(toRow);
  return {
    settings,
    queue,
    aiReady: Boolean(aiConfig()),
    sentToday: sentInLastDay(accountId),
  };
}

function isSensitive(text: string): boolean {
  const lower = text.toLowerCase();
  return SENSITIVE.some((word) => lower.includes(word));
}

function limitFor(platform: string): number {
  return platform === "x" ? 280 : 900;
}

function cleanReply(value: unknown, platform: string): string {
  if (typeof value !== "string") return "";
  const text = value
    .replace(/\s+/g, " ")
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .trim();
  if (text.length < 10) return "";
  return text.slice(0, limitFor(platform));
}

async function draftReply(
  accountId: string,
  item: InboxItem,
  platform: string,
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const brand = getBrand(accountId);
  if (!brand) {
    return { ok: false, error: "Analyse your brand first, so a reply knows what it stands for." };
  }
  const max = limitFor(platform);
  const system = [
    "You write one short reply from a company to a comment on its own social post.",
    "Be useful and human. Answer the question if there is one. Thank the person if it is praise.",
    "Never invent a fact, a number, a customer, a result or a feature.",
    "Never promise a discount, a refund, a timeline or an outcome.",
    "Do not include a link unless the comment asks where to find something.",
    "Return JSON: {\"reply\": \"...\"}.",
  ].join(" ");
  const user = [
    brandBrief(brand),
    `Platform: ${platform}. Keep the reply under ${max} characters.`,
    `Comment by ${item.author}: ${item.text}`,
    "Write the reply now.",
  ]
    .filter(Boolean)
    .join("\n");

  const result = await chatJson<{ reply?: unknown }>(system, user, {
    maxTokens: 400,
    temperature: 0.4,
  });
  if (!result.ok) {
    return { ok: false, error: `No reply was drafted (${result.reason}).` };
  }
  const text = cleanReply(result.data.reply, platform);
  if (!text) return { ok: false, error: "The model returned no usable reply." };
  return { ok: true, text };
}

function insertPending(
  accountId: string,
  item: InboxItem,
  platform: string,
  draft: string,
  reason: string,
): string | null {
  const id = newId("arq");
  try {
    execute(
      `INSERT INTO autoreply_queue
        (id, account_id, platform, item_id, author, text, draft, status, reason, error, created_at, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL, ?, NULL)`,
      [
        id,
        accountId,
        platform,
        item.id,
        item.author.slice(0, 120),
        item.text.slice(0, 2_000),
        draft,
        reason,
        new Date().toISOString(),
      ],
    );
    return id;
  } catch {
    // The unique key means this comment was already queued by an earlier sweep.
    return null;
  }
}

function insertQueued(
  accountId: string,
  item: InboxItem,
  platform: string,
): { id: string; draft: string; sensitive: boolean } | null {
  const sensitive = isSensitive(item.text);
  const id = insertPending(
    accountId,
    item,
    platform,
    "",
    sensitive ? "A person must answer this one." : "Waiting for a draft.",
  );
  return id ? { id, draft: "", sensitive } : null;
}

export type SweepOutcome =
  | { ok: true; message: string; added: number; sent: number }
  | { ok: false; error: string };

export async function sweepComments(accountId: string, actor: string): Promise<SweepOutcome> {
  ensureTables();
  if (running.has(accountId)) {
    return { ok: false, error: "A sweep is already running for this account." };
  }
  running.add(accountId);
  try {
    const settings = ensureSettings(accountId);
    let inbox: InboxPayload;
    try {
      inbox = await readInbox(accountId);
    } catch (error) {
      return {
        ok: false,
        error: `The inbox could not be read: ${error instanceof Error ? error.message : "network error"}`,
      };
    }

    const readable = inbox.sources.filter((source) => source.state === "ok");
    if (readable.length === 0) {
      const first = inbox.sources[0];
      return {
        ok: true,
        added: 0,
        sent: 0,
        message: first?.reason
          ? `No platform could be read. ${first.reason}`
          : "No platform is connected, so there were no comments to answer.",
      };
    }

    const known = new Set(
      all<{ platform: string; item_id: string }>(
        "SELECT platform, item_id FROM autoreply_queue WHERE account_id = ?",
        [accountId],
      ).map((row) => `${row.platform}::${row.item_id}`),
    );

    const aiReady = Boolean(aiConfig());
    const brandReady = Boolean(getBrand(accountId));
    let added = 0;
    let sent = 0;

    for (const source of readable) {
      for (const item of source.items) {
        if (added >= MAX_NEW_PER_SWEEP) break;
        if (item.kind !== "comment") continue;
        const key = `${source.platform}::${item.id}`;
        if (known.has(key)) continue;

        const queued = insertQueued(accountId, item, source.platform);
        if (!queued) continue;
        known.add(key);
        added += 1;

        if (queued.sensitive) {
          execute("UPDATE autoreply_queue SET reason = ? WHERE id = ?", [
            "A person must answer this one.",
            queued.id,
          ]);
          continue;
        }

        if (!aiReady) {
          execute("UPDATE autoreply_queue SET reason = ? WHERE id = ?", [
            "Add GROQ_API_KEY to draft a reply.",
            queued.id,
          ]);
          continue;
        }
        if (!brandReady) {
          execute("UPDATE autoreply_queue SET reason = ? WHERE id = ?", [
            "Analyse your brand first, so a reply knows what it stands for.",
            queued.id,
          ]);
          continue;
        }
        if (sentInLastDay(accountId) >= settings.maxPerDay) {
          execute("UPDATE autoreply_queue SET reason = ? WHERE id = ?", [
            "Daily limit reached.",
            queued.id,
          ]);
          continue;
        }

        const drafted = await draftReply(accountId, item, source.platform);
        if (!drafted.ok) {
          execute("UPDATE autoreply_queue SET reason = ? WHERE id = ?", [drafted.error, queued.id]);
          continue;
        }
        execute("UPDATE autoreply_queue SET draft = ?, reason = NULL WHERE id = ?", [
          drafted.text,
          queued.id,
        ]);

        if (!settings.requireApproval && settings.enabled) {
          const outcome = await sendQueued(accountId, actor, queued.id);
          if (outcome.ok) sent += 1;
        }
      }
      if (added >= MAX_NEW_PER_SWEEP) break;
    }

    if (added === 0) {
      return {
        ok: true,
        added: 0,
        sent: 0,
        message: "No new comments to answer.",
      };
    }
    const message = `Queued ${added} comment${added === 1 ? "" : "s"}${
      settings.requireApproval ? " for your approval" : ""
    }${sent > 0 ? ` · ${sent} replied automatically` : ""}.`;
    logAudit(accountId, null, message, actor || "Auto-reply", "auto", null);
    return { ok: true, added, sent, message };
  } finally {
    running.delete(accountId);
  }
}

export async function sendQueued(
  accountId: string,
  actor: string,
  id: string,
  overrideText?: string,
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  ensureTables();
  const row = one<QueueRow>(
    `SELECT id, platform, item_id, author, text, draft, status, reason, error, created_at, sent_at
     FROM autoreply_queue WHERE id = ? AND account_id = ?`,
    [id, accountId],
  );
  if (!row) return { ok: false, error: "That reply is not in the queue." };
  if (row.status === "sent") return { ok: false, error: "This comment already got a reply." };
  if (row.status === "skipped") return { ok: false, error: "This reply was skipped." };

  const settings = ensureSettings(accountId);
  const text = (overrideText ?? row.draft).trim();
  if (!text) {
    return {
      ok: false,
      error: row.reason || "Write a reply first.",
    };
  }
  if (text.length > limitFor(row.platform)) {
    return {
      ok: false,
      error: `Keep the reply under ${limitFor(row.platform)} characters.`,
    };
  }
  if (sentInLastDay(accountId) >= settings.maxPerDay) {
    return {
      ok: false,
      error: `Daily limit reached (${settings.maxPerDay}). This one stays queued.`,
    };
  }

  const outcome = await sendInboxReply(accountId, actor, {
    type: "reply",
    platform: row.platform,
    itemId: row.item_id,
    text,
    kind: "comment",
  });
  if (!outcome.ok) {
    execute("UPDATE autoreply_queue SET status = 'failed', error = ? WHERE id = ?", [
      outcome.error.slice(0, 400),
      row.id,
    ]);
    return { ok: false, error: outcome.error };
  }

  execute(
    "UPDATE autoreply_queue SET status = 'sent', draft = ?, error = NULL, sent_at = ? WHERE id = ?",
    [text, new Date().toISOString(), row.id],
  );
  return { ok: true, message: outcome.message };
}

export function decide(
  accountId: string,
  actor: string,
  id: string,
  action: "skip" | "approve",
  overrideText?: string,
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  ensureTables();
  const row = one<{ id: string; status: string }>(
    "SELECT id, status FROM autoreply_queue WHERE id = ? AND account_id = ?",
    [id, accountId],
  );
  if (!row) return Promise.resolve({ ok: false, error: "That reply is not in the queue." });
  if (action === "skip") {
    execute("UPDATE autoreply_queue SET status = 'skipped' WHERE id = ?", [row.id]);
    return Promise.resolve({ ok: true, message: "Reply skipped. The comment stays unanswered." });
  }
  return sendQueued(accountId, actor, row.id, overrideText);
}

export function saveSettings(
  accountId: string,
  actor: string,
  input: { enabled: boolean; maxPerDay: number; requireApproval: boolean },
): { ok: true; message: string } | { ok: false; error: string } {
  ensureSettings(accountId);
  if (!aiConfig()) {
    return {
      ok: false,
      error: "Add GROQ_API_KEY first, so a reply can be written without invented facts.",
    };
  }
  const max = Math.max(1, Math.min(10, Math.round(input.maxPerDay)));
  execute(
    `UPDATE autoreply_settings SET enabled = ?, max_per_day = ?, require_approval = ?, updated_at = ?
     WHERE account_id = ?`,
    [input.enabled ? 1 : 0, max, input.requireApproval ? 1 : 0, new Date().toISOString(), accountId],
  );
  logAudit(
    accountId,
    null,
    `Auto-reply ${input.enabled ? "switched on" : "switched off"} · ${max} per day · ${
      input.requireApproval ? "approval required" : "sends without approval"
    }`,
    actor,
    "updated",
    null,
  );
  return {
    ok: true,
    message: input.enabled
      ? `Auto-reply is on. Up to ${max} replies a day${input.requireApproval ? ", each one waits for you" : ""}.`
      : "Auto-reply is off.",
  };
}

/** The server ticker calls this. It never throws and never replies twice to one comment. */
export async function runAutoReplyIfDue(): Promise<void> {
  try {
    ensureTables();
    const due = all<{ account_id: string; last_run_at: string | null }>(
      "SELECT account_id, last_run_at FROM autoreply_settings WHERE enabled = 1",
    );
    const cutoff = Date.now() - SWEEP_MINUTES * 60 * 1000;
    for (const row of due) {
      if (running.has(row.account_id)) continue;
      if (row.last_run_at && Date.parse(row.last_run_at) > cutoff) continue;
      execute("UPDATE autoreply_settings SET last_run_at = ? WHERE account_id = ?", [
        new Date().toISOString(),
        row.account_id,
      ]);
      try {
        await sweepComments(row.account_id, "Auto-reply");
      } catch (error) {
        console.error("Auto-reply sweep failed", row.account_id, error);
      }
    }
  } catch (error) {
    console.error("Auto-reply ticker failed", error);
  }
}
