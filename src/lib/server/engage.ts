import { all, execute, one } from "./db";
import { newId } from "./crypto";
import { logAudit } from "./guard";
import { aiConfig, chatJson } from "./llm";
import { brandBrief, getBrand } from "./brand";
import { blueskyEnv, replyOnBluesky, searchBluesky } from "./bluesky";

/**
 * Daily, relevant outreach.
 *
 * The app looks for real public conversations in the owner's field, asks the model to judge
 * whether a helpful answer belongs there, writes one reply, and posts it only after the owner
 * approves. It never posts to a random thread: a minimum score, a daily cap, an explicit switch
 * and a banned-phrase check all run on the server before any request leaves the app.
 *
 * X replies need a paid X API plan. Reddit comments use a free Reddit app (OAuth password
 * grant). Bluesky replies use a free app password from the account's own settings. Nothing is
 * fabricated: a missing key or a refused call is returned as a plain reason.
 */

export type EngageSourceKey = "x" | "reddit" | "bluesky" | "ai";

export type EngageSource = {
  key: EngageSourceKey;
  label: string;
  ready: boolean;
  reason: string;
};

export type EngageCandidate = {
  id: string;
  source: "x" | "reddit" | "bluesky";
  externalId: string;
  url: string;
  author: string;
  title: string;
  text: string;
  score: number;
  reason: string;
  status: "suggested" | "drafted" | "sent" | "skipped" | "failed";
  draft: string;
  error: string;
  createdAt: string;
  sentAt: string;
};

export type EngageSettings = {
  enabled: boolean;
  dailyLimit: number;
  minScore: number;
  subreddits: string;
  autoSend: boolean;
};

export type EngageState = {
  settings: EngageSettings;
  candidates: EngageCandidate[];
  sources: EngageSource[];
  sentToday: number;
  fetchedAt: string;
};

export type EngageOutcome =
  | { ok: true; message: string }
  | { ok: false; error: string };

const DEFAULT_SUBREDDITS = "grantwriting,nonprofit,smallbusiness,Entrepreneur";
const SENT_WINDOW_MS = 24 * 60 * 60 * 1000;
const TIMEOUT = 20_000;

type SettingsRow = {
  account_id: string;
  enabled: number;
  daily_limit: number;
  min_score: number;
  subreddits: string;
  auto_send: number;
  updated_at: string;
};

type CandidateRow = {
  id: string;
  account_id: string;
  source: string;
  external_id: string;
  url: string;
  author: string;
  title: string;
  text: string;
  score: number;
  reason: string;
  status: string;
  draft: string;
  error: string;
  created_at: string;
  sent_at: string | null;
};

let ensured = false;

function ensureTable(): void {
  if (ensured) return;
  execute(`
    CREATE TABLE IF NOT EXISTS engage_settings (
      account_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      daily_limit INTEGER NOT NULL DEFAULT 1,
      min_score INTEGER NOT NULL DEFAULT 75,
      subreddits TEXT NOT NULL DEFAULT '${DEFAULT_SUBREDDITS}',
      auto_send INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )
  `);
  execute(`
    CREATE TABLE IF NOT EXISTS engage_candidates (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      source TEXT NOT NULL,
      external_id TEXT NOT NULL,
      url TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '',
      score INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'suggested',
      draft TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      sent_at TEXT,
      UNIQUE(account_id, source, external_id)
    )
  `);
  try {
    execute(
      "CREATE INDEX IF NOT EXISTS idx_engage_candidates_account ON engage_candidates(account_id, created_at)",
    );
  } catch {
    // An index only speeds reads. It never blocks a reply.
  }
  ensured = true;
}

function settingsRow(accountId: string): SettingsRow {
  ensureTable();
  const existing = one<SettingsRow>(
    "SELECT account_id, enabled, daily_limit, min_score, subreddits, auto_send, updated_at FROM engage_settings WHERE account_id = ?",
    [accountId],
  );
  if (existing) return existing;
  const now = new Date().toISOString();
  execute(
    `INSERT INTO engage_settings (account_id, enabled, daily_limit, min_score, subreddits, auto_send, updated_at)
     VALUES (?, 0, 1, 75, ?, 0, ?)`,
    [accountId, DEFAULT_SUBREDDITS, now],
  );
  return {
    account_id: accountId,
    enabled: 0,
    daily_limit: 1,
    min_score: 75,
    subreddits: DEFAULT_SUBREDDITS,
    auto_send: 0,
    updated_at: now,
  };
}

function toSettings(row: SettingsRow): EngageSettings {
  return {
    enabled: Boolean(row.enabled),
    dailyLimit: row.daily_limit,
    minScore: row.min_score,
    subreddits: row.subreddits,
    autoSend: Boolean(row.auto_send),
  };
}

function toCandidate(row: CandidateRow): EngageCandidate {
  const status = ["suggested", "drafted", "sent", "skipped", "failed"].includes(row.status)
    ? (row.status as EngageCandidate["status"])
    : "suggested";
  return {
    id: row.id,
    source: row.source === "x" ? "x" : row.source === "bluesky" ? "bluesky" : "reddit",
    externalId: row.external_id,
    url: row.url,
    author: row.author,
    title: row.title,
    text: row.text,
    score: row.score,
    reason: row.reason,
    status,
    draft: row.draft,
    error: row.error,
    createdAt: row.created_at,
    sentAt: row.sent_at ?? "",
  };
}

type XConnection = { handle: string; access_token: string; status: string };

function xConnection(accountId: string): XConnection | undefined {
  return one<XConnection>(
    "SELECT handle, access_token, status FROM social_accounts WHERE account_id = ? AND platform = 'x'",
    [accountId],
  );
}

function redditEnv(): { id: string; secret: string; username: string; password: string } | null {
  const id = (process.env.REDDIT_CLIENT_ID ?? "").trim();
  const secret = (process.env.REDDIT_CLIENT_SECRET ?? "").trim();
  const username = (process.env.REDDIT_USERNAME ?? "").trim();
  const password = (process.env.REDDIT_PASSWORD ?? "").trim();
  if (!id || !secret || !username || !password) return null;
  return { id, secret, username, password };
}

export function engageSources(accountId: string): EngageSource[] {
  const x = xConnection(accountId);
  const reddit = redditEnv();
  return [
    {
      key: "x",
      label: "X search and replies",
      ready: Boolean(x?.access_token && x.status === "connected"),
      reason: !x
        ? "X is not connected. Add an X token in Social → Channels."
        : x.status !== "connected"
          ? `The X connection is ${x.status}. Connect it again.`
          : "Recent search needs a paid X API plan. Writing a reply needs post write access.",
    },
    {
      key: "reddit",
      label: "Reddit",
      ready: Boolean(reddit),
      reason: reddit
        ? "Ready. Comments post as u/" + reddit.username + "."
        : "Add REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET, REDDIT_USERNAME and REDDIT_PASSWORD on the server.",
    },
    {
      key: "bluesky",
      label: "Bluesky",
      ready: Boolean(blueskyEnv()),
      reason: blueskyEnv()
        ? `Ready. Replies post as @${blueskyEnv()?.handle ?? ""}.`
        : "Add BLUESKY_HANDLE and BLUESKY_APP_PASSWORD on the server. The app password is free and you can cancel it on its own.",
    },
    {
      key: "ai",
      label: "Relevance judge and writer",
      ready: Boolean(aiConfig()),
      reason: aiConfig()
        ? "Ready. The model judges relevance and writes the reply."
        : "Add GROQ_API_KEY. Without it this app cannot judge whether a thread is relevant.",
    },
  ];
}

export function getEngageState(accountId: string): EngageState {
  const settings = settingsRow(accountId);
  ensureTable();
  const rows = all<CandidateRow>(
    `SELECT id, account_id, source, external_id, url, author, title, text, score, reason,
            status, draft, error, created_at, sent_at
     FROM engage_candidates WHERE account_id = ?
     ORDER BY CASE status WHEN 'suggested' THEN 0 WHEN 'drafted' THEN 1 ELSE 2 END,
              score DESC, created_at DESC
     LIMIT 40`,
    [accountId],
  );
  const cutoff = new Date(Date.now() - SENT_WINDOW_MS).toISOString();
  const sentToday =
    one<{ count: number }>(
      "SELECT COUNT(*) AS count FROM engage_candidates WHERE account_id = ? AND status = 'sent' AND sent_at >= ?",
      [accountId, cutoff],
    )?.count ?? 0;
  return {
    settings: toSettings(settings),
    candidates: rows.map(toCandidate),
    sources: engageSources(accountId),
    sentToday,
    fetchedAt: new Date().toISOString(),
  };
}

export function saveEngageSettings(accountId: string, patch: Record<string, unknown>): EngageOutcome {
  const current = settingsRow(accountId);
  const daily =
    typeof patch.dailyLimit === "number" && Number.isFinite(patch.dailyLimit)
      ? Math.round(patch.dailyLimit)
      : current.daily_limit;
  if (daily < 1 || daily > 3) return { ok: false, error: "Replies per day must be 1, 2 or 3." };
  const min =
    typeof patch.minScore === "number" && Number.isFinite(patch.minScore)
      ? Math.round(patch.minScore)
      : current.min_score;
  if (min < 60 || min > 95) return { ok: false, error: "The minimum score must be between 60 and 95." };

  let subreddits = current.subreddits;
  if (typeof patch.subreddits === "string") {
    const list = patch.subreddits
      .split(/[,\s]+/)
      .map((name) => name.replace(/^r\//i, "").trim())
      .filter(Boolean);
    const clean = list.filter((name) => /^[A-Za-z0-9_]{2,21}$/.test(name));
    if (clean.length !== list.length) {
      return { ok: false, error: "Use only subreddit names, letters, numbers and underscores." };
    }
    if (clean.length === 0) return { ok: false, error: "Add at least one subreddit." };
    subreddits = clean.join(",");
  }

  const enabled = typeof patch.enabled === "boolean" ? patch.enabled : Boolean(current.enabled);
  const autoSend = typeof patch.autoSend === "boolean" ? patch.autoSend : Boolean(current.auto_send);
  if (autoSend && !enabled) {
    return { ok: false, error: "Switch outreach on before you allow sending without review." };
  }

  execute(
    `UPDATE engage_settings SET enabled = ?, daily_limit = ?, min_score = ?, subreddits = ?,
       auto_send = ?, updated_at = ? WHERE account_id = ?`,
    [
      enabled ? 1 : 0,
      daily,
      min,
      subreddits,
      autoSend ? 1 : 0,
      new Date().toISOString(),
      accountId,
    ],
  );
  logAudit(
    accountId,
    null,
    enabled
      ? `Daily outreach switched on · ${daily} reply${daily === 1 ? "" : "s"} a day · score ${min}+${autoSend ? " · sends without review" : ""}`
      : "Daily outreach switched off",
    "Owner",
    "updated",
    null,
  );
  return { ok: true, message: "Outreach settings saved." };
}

/* ------------------------------- finding threads ------------------------------ */

type Found = {
  source: "x" | "reddit" | "bluesky";
  externalId: string;
  url: string;
  author: string;
  title: string;
  text: string;
  createdAt: string;
};

function uniqueTerms(words: string[], limit: number): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const word of words) {
    const clean = word.trim().toLowerCase().slice(0, 40);
    if (clean.length < 3 || seen.has(clean)) continue;
    seen.add(clean);
    list.push(clean);
    if (list.length >= limit) break;
  }
  return list;
}

function searchQuery(accountId: string): string {
  const brand = getBrand(accountId);
  const terms = uniqueTerms(
    [
      ...(brand?.keywords ?? []),
      ...(brand?.pillars ?? []),
      "grant",
      "funding",
    ],
    3,
  );
  const quoted = terms.map((term) => `"${term}"`).join(" OR ");
  return `(${quoted || '"grant"'}) (grant OR grants OR funding OR nonprofit OR "small business") -is:retweet lang:en`;
}

function blueskyQuery(accountId: string): string {
  const brand = getBrand(accountId);
  const terms = uniqueTerms([...(brand?.keywords ?? []), "grant", "grants", "funding"], 4);
  return terms.map((term) => `"${term}"`).join(" OR ") || "grant";
}

async function searchX(accountId: string): Promise<{ items: Found[]; error?: string }> {
  const conn = xConnection(accountId);
  if (!conn?.access_token) return { items: [], error: "X is not connected." };
  if (conn.status !== "connected") {
    return { items: [], error: `The X connection is ${conn.status}. Connect it again.` };
  }
  const query = searchQuery(accountId).slice(0, 480);
  const url =
    "https://api.x.com/2/tweets/search/recent?max_results=15" +
    "&expansions=author_id&user.fields=username" +
    "&tweet.fields=created_at,author_id,public_metrics" +
    `&query=${encodeURIComponent(query)}`;
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${conn.access_token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      data?: { id?: string; text?: string; created_at?: string; author_id?: string }[];
      includes?: { users?: { id?: string; username?: string }[] };
      detail?: string;
      title?: string;
      errors?: { message?: string }[];
    };
    if (!response.ok) {
      const reason =
        payload.detail ?? payload.title ?? payload.errors?.[0]?.message ?? `http_${response.status}`;
      return {
        items: [],
        error: `X search refused (${String(reason).slice(0, 160)}). X search needs a paid API plan.`,
      };
    }
    const users = new Map<string, string>();
    for (const user of payload.includes?.users ?? []) {
      if (user.id && user.username) users.set(user.id, user.username);
    }
    const items: Found[] = [];
    for (const tweet of payload.data ?? []) {
      const id = tweet.id?.trim();
      const text = (tweet.text ?? "").trim();
      if (!id || !text) continue;
      const handle = users.get(tweet.author_id ?? "") ?? tweet.author_id ?? "";
      items.push({
        source: "x",
        externalId: id,
        url: `https://x.com/i/web/status/${id}`,
        author: handle ? `@${handle}` : "X user",
        title: "",
        text: text.slice(0, 900),
        createdAt: tweet.created_at ?? new Date().toISOString(),
      });
    }
    return { items };
  } catch (error) {
    return {
      items: [],
      error: `X search failed: ${error instanceof Error ? error.message : "network error"}`,
    };
  }
}

let redditToken: { token: string; expiresAt: number } | null = null;

async function redditAccessToken(
  env: { id: string; secret: string; username: string; password: string },
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  if (redditToken && redditToken.expiresAt > Date.now() + 30_000) {
    return { ok: true, token: redditToken.token };
  }
  const body = new URLSearchParams({
    grant_type: "password",
    username: env.username,
    password: env.password,
  });
  try {
    const response = await fetch("https://www.reddit.com/api/v1/access_token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${env.id}:${env.secret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "MarketingAI/1.0 (outreach)",
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
    };
    if (!response.ok || !payload.access_token) {
      return {
        ok: false,
        error: `Reddit refused the login: ${payload.error ?? `http_${response.status}`}`,
      };
    }
    redditToken = {
      token: payload.access_token,
      expiresAt: Date.now() + Math.max(60, payload.expires_in ?? 3_600) * 1_000,
    };
    return { ok: true, token: payload.access_token };
  } catch (error) {
    return {
      ok: false,
      error: `Reddit login failed: ${error instanceof Error ? error.message : "network error"}`,
    };
  }
}

async function searchReddit(
  accountId: string,
  limitPerSub: number,
): Promise<{ items: Found[]; error?: string }> {
  const env = redditEnv();
  if (!env) {
    return { items: [], error: "Reddit keys are not set on the server." };
  }
  const settings = settingsRow(accountId);
  const subs = settings.subreddits
    .split(",")
    .map((name) => name.trim())
    .filter((name) => /^[A-Za-z0-9_]{2,21}$/.test(name));
  if (subs.length === 0) return { items: [], error: "No subreddit is configured." };

  const auth = await redditAccessToken(env);
  if (!auth.ok) return { items: [], error: auth.error };

  const brand = getBrand(accountId);
  const terms = uniqueTerms([...(brand?.keywords ?? []), "grant", "funding"], 3);
  const query = terms.join(" OR ") || "grant";
  const items: Found[] = [];
  const problems: string[] = [];

  for (const sub of subs.slice(0, 6)) {
    if (items.length >= limitPerSub * 4) break;
    const url =
      `https://oauth.reddit.com/r/${encodeURIComponent(sub)}/search` +
      `?q=${encodeURIComponent(query)}&restrict_sr=1&sort=new&t=week&limit=${limitPerSub}`;
    try {
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${auth.token}`,
          "User-Agent": "MarketingAI/1.0 (outreach)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(TIMEOUT),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        data?: {
          children?: {
            data?: {
              id?: string;
              title?: string;
              selftext?: string;
              author?: string;
              permalink?: string;
              created_utc?: number;
              subreddit?: string;
            };
          }[];
        };
        message?: string;
      };
      if (!response.ok) {
        problems.push(`r/${sub}: ${payload.message ?? `http_${response.status}`}`);
        continue;
      }
      for (const child of payload.data?.children ?? []) {
        const post = child.data;
        if (!post?.id) continue;
        const text = `${post.title ?? ""}\n${post.selftext ?? ""}`.trim().slice(0, 1_200);
        if (text.length < 20) continue;
        items.push({
          source: "reddit",
          externalId: post.id,
          url: post.permalink ? `https://www.reddit.com${post.permalink}` : "",
          author: `u/${post.author ?? "unknown"}`,
          title: (post.title ?? "").slice(0, 200),
          text,
          createdAt: post.created_utc
            ? new Date(post.created_utc * 1_000).toISOString()
            : new Date().toISOString(),
        });
      }
    } catch (error) {
      problems.push(`r/${sub}: ${error instanceof Error ? error.message : "network error"}`);
    }
  }
  return {
    items,
    ...(problems.length > 0 ? { error: `Some subreddits failed: ${problems.slice(0, 2).join(" · ")}` } : {}),
  };
}

type Scored = { score: number; reason: string };

function brandForJudging(accountId: string): string {
  const brand = getBrand(accountId);
  return brandBrief(brand);
}

async function judge(
  accountId: string,
  found: Found[],
): Promise<{ ok: true; scores: Map<string, Scored> } | { ok: false; error: string }> {
  if (!aiConfig()) {
    return { ok: false, error: "Add GROQ_API_KEY to judge relevance. Nothing was saved." };
  }
  const brief = brandForJudging(accountId);
  if (!brief) {
    return { ok: false, error: "Analyse your website in Studio → Brand first." };
  }
  const list = found.slice(0, 18).map((item, index) => ({
    key: `${item.source}:${item.externalId}`,
    index,
    source: item.source,
    title: item.title,
    text: item.text.slice(0, 700),
  }));
  const reply = await chatJson<{ items?: { key?: string; score?: number; reason?: string }[] }>(
    "You judge whether a social thread is a good place for this brand to leave one helpful, non-promotional reply. " +
      "Return JSON: {\"items\":[{\"key\":string,\"score\":0-100,\"reason\":\"one short sentence\"}]}. " +
      "Score low when the thread is an advert, a job post, a competitor promoting itself, a giveaway, or a topic the brand cannot answer. " +
      "Score high only when the person has a real question or problem this brand solves and a helpful answer would be welcome. " +
      "Be strict. Never guess facts about the brand.",
    `Brand:\n${brief}\n\nThreads:\n${JSON.stringify(list)}`,
    { temperature: 0.2, maxTokens: 1_800 },
  );
  if (!reply.ok) {
    return { ok: false, error: `The relevance judge is unavailable (${reply.reason}).` };
  }
  const scores = new Map<string, Scored>();
  for (const entry of reply.data.items ?? []) {
    if (typeof entry.key !== "string") continue;
    const score = typeof entry.score === "number" && Number.isFinite(entry.score)
      ? Math.min(100, Math.max(0, Math.round(entry.score)))
      : 0;
    scores.set(entry.key, {
      score,
      reason: typeof entry.reason === "string" ? entry.reason.slice(0, 240) : "",
    });
  }
  return { ok: true, scores };
}

export async function findCandidates(
  accountId: string,
  actor: string,
): Promise<EngageOutcome & { found?: number }> {
  ensureTable();
  if (!aiConfig()) {
    return { ok: false, error: "Add GROQ_API_KEY to judge relevance. Nothing was saved." };
  }
  if (!getBrand(accountId)) {
    return { ok: false, error: "Analyse your website in Studio → Brand first." };
  }

  const [x, reddit, bsky] = await Promise.all([
    searchX(accountId),
    searchReddit(accountId, 10),
    searchBluesky(blueskyQuery(accountId), 12),
  ]);
  const blueskyItems: Found[] = bsky.items.map((post) => ({
    source: "bluesky",
    externalId: post.uri,
    url: post.url,
    author: post.author,
    title: "",
    text: post.text,
    createdAt: post.createdAt,
  }));
  const seen = new Set<string>();
  const pool: Found[] = [];
  for (const item of [...x.items, ...reddit.items, ...blueskyItems]) {
    const key = `${item.source}:${item.externalId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pool.push(item);
  }
  if (pool.length === 0) {
    const reasons = [x.error, reddit.error, bsky.error].filter(Boolean).join(" ");
    return {
      ok: false,
      error: reasons || "No public conversations matched your field this week.",
    };
  }

  const judged = await judge(accountId, pool);
  if (!judged.ok) return { ok: false, error: judged.error };

  const now = new Date().toISOString();
  let saved = 0;
  for (const item of pool) {
    const scored = judged.scores.get(`${item.source}:${item.externalId}`);
    if (!scored || scored.score < 40) continue;
    const changed = execute(
      `INSERT OR IGNORE INTO engage_candidates
        (id, account_id, source, external_id, url, author, title, text, score, reason, status, draft, error, created_at, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'suggested', '', '', ?, NULL)`,
      [
        newId("eng"),
        accountId,
        item.source,
        item.externalId,
        item.url,
        item.author,
        item.title,
        item.text,
        scored.score,
        scored.reason,
        now,
      ],
    );
    saved += changed;
  }

  const problems = [x.error, reddit.error, bsky.error].filter(Boolean).join(" ");
  if (saved === 0) {
    return {
      ok: false,
      error:
        (problems ? `${problems} ` : "") +
        "No thread scored high enough to save. Nothing was added.",
    };
  }
  logAudit(
    accountId,
    null,
    `Found ${saved} relevant conversation${saved === 1 ? "" : "s"} for outreach`,
    actor,
    "auto",
    null,
  );
  return {
    ok: true,
    found: saved,
    message: `Saved ${saved} relevant conversation${saved === 1 ? "" : "s"}.${problems ? ` ${problems}` : ""}`,
  };
}

/* --------------------------------- drafting --------------------------------- */

const BLOCKED = ["guarantee", "guaranteed", "100%", "risk-free", "act now", "limited time", "dm me"];

function cleanReply(value: string): { ok: true; text: string } | { ok: false; error: string } {
  const text = value.trim();
  if (text.length < 20) return { ok: false, error: "Write at least 20 characters." };
  if (text.length > 900) return { ok: false, error: "Keep the reply under 900 characters." };
  const lower = text.toLowerCase();
  const hits = BLOCKED.filter((phrase) => lower.includes(phrase));
  if (hits.length > 0) {
    return { ok: false, error: `Remove these phrases first: ${hits.join(", ")}.` };
  }
  const links = text.match(/https?:\/\//g) ?? [];
  if (links.length > 1) return { ok: false, error: "Use at most one link." };
  return { ok: true, text };
}

export async function draftCandidate(
  accountId: string,
  actor: string,
  candidateId: string,
): Promise<EngageOutcome> {
  ensureTable();
  const row = one<CandidateRow>(
    `SELECT id, account_id, source, external_id, url, author, title, text, score, reason,
            status, draft, error, created_at, sent_at
     FROM engage_candidates WHERE id = ? AND account_id = ?`,
    [candidateId, accountId],
  );
  if (!row) return { ok: false, error: "That conversation is not in this account." };
  if (row.status === "sent") return { ok: false, error: "That reply already went out." };
  if (!aiConfig()) return { ok: false, error: "Add GROQ_API_KEY to write the reply." };
  const brand = getBrand(accountId);
  const brief = brandBrief(brand);
  if (!brief) return { ok: false, error: "Analyse your website in Studio → Brand first." };

  const reply = await chatJson<{ reply?: string }>(
    "You write ONE helpful reply from this brand to a public thread. Rules: 60-120 words, plain English, " +
      "answer the person's actual question, add one concrete next step, no hard sell, no invented facts, " +
      "no guarantee, no price claim, at most one link to the brand website, " +
      (row.source === "bluesky" ? "and under 300 characters because Bluesky caps a post at 300. " : "") +
      "If the thread is hostile or off-topic, return {\"reply\":\"\"}. Return JSON: {\"reply\":string}.",
    `Brand:\n${brief}\nWebsite: ${brand?.website ?? ""}\n\nThread (${row.source}) by ${row.author}:\n${row.title}\n${row.text}`,
    { temperature: 0.4, maxTokens: 700 },
  );
  if (!reply.ok) return { ok: false, error: `The writer is unavailable (${reply.reason}).` };
  const draft = typeof reply.data.reply === "string" ? reply.data.reply : "";
  if (!draft.trim()) {
    return { ok: false, error: "The writer says this thread is not a good place to reply." };
  }
  const clean = cleanReply(draft);
  if (!clean.ok) return { ok: false, error: `The draft failed the safety check: ${clean.error}` };

  execute(
    "UPDATE engage_candidates SET draft = ?, status = 'drafted', error = '', created_at = created_at WHERE id = ?",
    [clean.text, row.id],
  );
  logAudit(accountId, null, `Drafted a helpful reply for ${row.source}`, actor, "updated", row.id);
  return { ok: true, message: "Reply drafted. Read it before you send." };
}

/* ---------------------------------- sending --------------------------------- */

function sentInWindow(accountId: string): number {
  const cutoff = new Date(Date.now() - SENT_WINDOW_MS).toISOString();
  return (
    one<{ count: number }>(
      "SELECT COUNT(*) AS count FROM engage_candidates WHERE account_id = ? AND status = 'sent' AND sent_at >= ?",
      [accountId, cutoff],
    )?.count ?? 0
  );
}

async function sendToX(
  accountId: string,
  externalId: string,
  text: string,
): Promise<EngageOutcome & { url?: string }> {
  const conn = xConnection(accountId);
  if (!conn?.access_token) return { ok: false, error: "X is not connected." };
  try {
    const response = await fetch("https://api.x.com/2/tweets", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${conn.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text, reply: { in_reply_to_tweet_id: externalId } }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      data?: { id?: string };
      detail?: string;
      title?: string;
    };
    if (!response.ok || !payload.data?.id) {
      const reason = payload.detail ?? payload.title ?? `http_${response.status}`;
      return { ok: false, error: `X refused the reply: ${String(reason).slice(0, 200)}` };
    }
    return {
      ok: true,
      message: "Reply posted on X.",
      url: `https://x.com/i/web/status/${payload.data.id}`,
    };
  } catch (error) {
    return { ok: false, error: `X request failed: ${error instanceof Error ? error.message : "network error"}` };
  }
}

async function sendToReddit(
  accountId: string,
  externalId: string,
  text: string,
): Promise<EngageOutcome & { url?: string }> {
  const env = redditEnv();
  if (!env) return { ok: false, error: "Reddit keys are not set on the server." };
  const auth = await redditAccessToken(env);
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    const response = await fetch("https://oauth.reddit.com/api/comment", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${auth.token}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "MarketingAI/1.0 (outreach)",
      },
      body: new URLSearchParams({
        api_type: "json",
        thing_id: `t3_${externalId}`,
        text,
      }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      json?: {
        errors?: unknown[];
        data?: { things?: { data?: { permalink?: string } }[] };
      };
    };
    const errors = payload.json?.errors ?? [];
    const permalink = payload.json?.data?.things?.[0]?.data?.permalink ?? "";
    if (!response.ok || errors.length > 0 || !permalink) {
      const reason = errors.length > 0 ? JSON.stringify(errors[0]) : `http_${response.status}`;
      return { ok: false, error: `Reddit refused the comment: ${reason.slice(0, 200)}` };
    }
    redditToken = null;
    return { ok: true, message: "Comment posted on Reddit.", url: `https://www.reddit.com${permalink}` };
  } catch (error) {
    return {
      ok: false,
      error: `Reddit request failed: ${error instanceof Error ? error.message : "network error"}`,
    };
  }
}

export async function sendCandidate(
  accountId: string,
  actor: string,
  candidateId: string,
  overrideText?: string,
): Promise<EngageOutcome> {
  ensureTable();
  const settings = settingsRow(accountId);
  if (!settings.enabled) {
    return { ok: false, error: "Daily outreach is switched off. Switch it on first." };
  }
  const row = one<CandidateRow>(
    `SELECT id, account_id, source, external_id, url, author, title, text, score, reason,
            status, draft, error, created_at, sent_at
     FROM engage_candidates WHERE id = ? AND account_id = ?`,
    [candidateId, accountId],
  );
  if (!row) return { ok: false, error: "That conversation is not in this account." };
  if (row.status === "sent") return { ok: false, error: "That reply already went out." };
  if (row.score < settings.min_score) {
    return {
      ok: false,
      error: `This thread scored ${row.score}. Your minimum is ${settings.min_score}.`,
    };
  }
  const used = sentInWindow(accountId);
  if (used >= settings.daily_limit) {
    return {
      ok: false,
      error: `You already sent ${used} repl${used === 1 ? "y" : "ies"} in the last 24 hours. The limit is ${settings.daily_limit}.`,
    };
  }
  const text = (overrideText ?? row.draft).trim();
  const clean = cleanReply(text);
  if (!clean.ok) return { ok: false, error: clean.error };

  const result =
    row.source === "x"
      ? await sendToX(accountId, row.external_id, clean.text)
      : row.source === "bluesky"
        ? await replyOnBluesky(row.external_id, clean.text)
        : await sendToReddit(accountId, row.external_id, clean.text);
  if (!result.ok) {
    execute("UPDATE engage_candidates SET status = 'failed', error = ? WHERE id = ?", [
      result.error.slice(0, 400),
      row.id,
    ]);
    return { ok: false, error: result.error };
  }

  execute(
    "UPDATE engage_candidates SET status = 'sent', draft = ?, url = ?, error = ?, sent_at = ? WHERE id = ?",
    [clean.text, result.url ?? row.url, "", new Date().toISOString(), row.id],
  );
  logAudit(
    accountId,
    null,
    `Sent a helpful reply on ${row.source === "x" ? "X" : row.source === "bluesky" ? "Bluesky" : "Reddit"}`,
    actor,
    "sent",
    row.id,
  );
  return { ok: true, message: result.message };
}

export function skipCandidate(accountId: string, candidateId: string): EngageOutcome {
  ensureTable();
  const row = one<{ id: string; status: string }>(
    "SELECT id, status FROM engage_candidates WHERE id = ? AND account_id = ?",
    [candidateId, accountId],
  );
  if (!row) return { ok: false, error: "That conversation is not in this account." };
  if (row.status === "sent") return { ok: false, error: "That reply already went out." };
  execute("UPDATE engage_candidates SET status = 'skipped' WHERE id = ?", [row.id]);
  return { ok: true, message: "Skipped. It will not be sent." };
}

/**
 * Called by the server ticker once the owner switches outreach on.
 * It finds, drafts and sends at most one reply a day, and only when the owner allowed
 * sending without review. Every safety gate inside sendCandidate still runs.
 */
export async function runEngageDailyIfDue(): Promise<void> {
  ensureTable();
  const accounts = all<{ account_id: string; auto_send: number }>(
    "SELECT account_id, auto_send FROM engage_settings WHERE enabled = 1 AND auto_send = 1",
  );
  const dayStart = new Date().toISOString().slice(0, 10);
  for (const row of accounts) {
    try {
      if (sentInWindow(row.account_id) > 0) continue;
      const already = one<{ count: number }>(
        "SELECT COUNT(*) AS count FROM engage_candidates WHERE account_id = ? AND created_at >= ?",
        [row.account_id, `${dayStart}T00:00:00.000Z`],
      )?.count ?? 0;
      if (already === 0) {
        const found = await findCandidates(row.account_id, "Autopilot");
        if (!found.ok) {
          console.warn("Daily outreach found nothing:", found.error);
          continue;
        }
      }
      const settings = settingsRow(row.account_id);
      const next = one<{ id: string }>(
        `SELECT id FROM engage_candidates
         WHERE account_id = ? AND status IN ('suggested','drafted') AND score >= ?
         ORDER BY score DESC, created_at DESC LIMIT 1`,
        [row.account_id, settings.min_score],
      );
      if (!next) continue;
      if (!one<{ draft: string }>("SELECT draft FROM engage_candidates WHERE id = ?", [next.id])?.draft) {
        const drafted = await draftCandidate(row.account_id, "Autopilot", next.id);
        if (!drafted.ok) {
          console.warn("Daily outreach could not draft:", drafted.error);
          continue;
        }
      }
      const sent = await sendCandidate(row.account_id, "Autopilot", next.id);
      if (!sent.ok) console.warn("Daily outreach did not send:", sent.error);
    } catch (error) {
      console.error("Daily outreach run failed", row.account_id, error);
    }
  }
}
