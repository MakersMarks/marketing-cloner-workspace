import { all, execute, one } from "./db";
import { newId } from "./crypto";
import { logAudit } from "./guard";
import { parseFeed } from "./research";
import { composeSocialPosts, type ActionOutcome } from "./social";

/**
 * Live radar: public conversations and news, with no paid API and no model call.
 *
 * Every source below is a public, keyless endpoint. Each one is best-effort: a
 * blocked or slow source is skipped and reported, never fatal.
 */

const MAX_TERMS = 12;
const TERMS_PER_SCAN = 4;
const PER_TERM = 6;
const MAX_HITS_PER_SCAN = 40;

type RawHit = {
  source: string;
  title: string;
  url: string;
  author: string;
  summary: string;
  publishedAt: string;
  weight: number;
};

export type RadarHitRow = {
  id: string;
  term: string;
  source: string;
  title: string;
  url: string;
  author: string;
  summary: string;
  score: number;
  published_at: string | null;
  created_at: string;
};

export type RadarTermRow = {
  id: string;
  term: string;
  kind: string;
  created_at: string;
};

export function watchTerms(accountId: string): RadarTermRow[] {
  return all<RadarTermRow>(
    "SELECT id, term, kind, created_at FROM radar_terms WHERE account_id = ? ORDER BY created_at ASC",
    [accountId],
  );
}

export function radarHits(accountId: string, limit = 40): RadarHitRow[] {
  return all<RadarHitRow>(
    `SELECT id, term, source, title, url, author, summary, score, published_at, created_at
     FROM radar_hits WHERE account_id = ? ORDER BY created_at DESC, score DESC LIMIT ?`,
    [accountId, limit],
  );
}

function cleanText(value: string, max: number): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function normalizeUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = "";
    if (url.hostname === "news.google.com") return url.toString();
    return `${url.origin}${url.pathname.replace(/\/$/, "")}${url.search}`;
  } catch {
    return "";
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "MarketingAI/1.0 (self-hosted radar)",
    },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`status_${response.status}`);
  return (await response.json()) as unknown;
}

async function getText(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: {
      Accept: "application/rss+xml, application/xml, text/xml",
      "User-Agent": "MarketingAI/1.0 (self-hosted radar)",
    },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`status_${response.status}`);
  return response.text();
}

function asRecords(value: unknown, key: string): Record<string, unknown>[] {
  if (typeof value !== "object" || value === null) return [];
  const list = (value as Record<string, unknown>)[key];
  return Array.isArray(list)
    ? list.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    : [];
}

function str(value: unknown, max = 240): string {
  return typeof value === "string" ? cleanText(value, max) : "";
}

/** Bluesky public search: no key, real-time posts. */
async function searchBluesky(term: string): Promise<RawHit[]> {
  const data = await getJson(
    `https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(term)}&limit=10&sort=latest`,
  );
  return asRecords(data, "posts").flatMap((post) => {
    const uri = str(post.uri, 200);
    const handle = str(
      typeof post.author === "object" && post.author !== null
        ? (post.author as Record<string, unknown>).handle
        : "",
      80,
    );
    const rkey = uri.split("/").pop() ?? "";
    if (!uri || !rkey) return [];
    const record =
      typeof post.record === "object" && post.record !== null
        ? (post.record as Record<string, unknown>)
        : {};
    const text = str(record.text, 260);
    if (!text) return [];
    return [
      {
        source: "Bluesky",
        title: text,
        url: `https://bsky.app/profile/${handle || "bsky.app"}/post/${rkey}`,
        author: handle ? `@${handle}` : "",
        summary: text,
        publishedAt: str(post.indexedAt, 40),
        weight: 8,
      },
    ];
  });
}

/** Reddit public search JSON. Some datacentres get 403; that is skipped, not fatal. */
async function searchReddit(term: string): Promise<RawHit[]> {
  const data = await getJson(
    `https://www.reddit.com/search.json?q=${encodeURIComponent(term)}&sort=new&t=week&limit=10`,
  );
  const children = asRecords(
    typeof data === "object" && data !== null
      ? ((data as Record<string, unknown>).data as Record<string, unknown> | undefined) ?? {}
      : {},
    "children",
  );
  return children.flatMap((child) => {
    const post =
      typeof child.data === "object" && child.data !== null
        ? (child.data as Record<string, unknown>)
        : child;
    const title = str(post.title, 200);
    const permalink = str(post.permalink, 300);
    if (!title || !permalink) return [];
    return [
      {
        source: `reddit · r/${str(post.subreddit, 60)}`,
        title,
        url: `https://www.reddit.com${permalink}`,
        author: str(post.author, 60) ? `u/${str(post.author, 60)}` : "",
        summary: str(post.selftext, 240),
        publishedAt: Number.isFinite(Number(post.created_utc))
          ? new Date(Number(post.created_utc) * 1000).toISOString()
          : "",
        weight: Math.min(20, 4 + Math.floor(Number(post.score ?? 0) / 50)),
      },
    ];
  });
}

/** Hacker News search: free, no key, good for product and AI chatter. */
async function searchHackerNews(term: string): Promise<RawHit[]> {
  const data = await getJson(
    `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(term)}&tags=story&hitsPerPage=10`,
  );
  return asRecords(data, "hits").flatMap((hit) => {
    const title = str(hit.title, 200);
    const objectId = str(hit.objectID, 40);
    if (!title || !objectId) return [];
    const link = str(hit.url, 500);
    return [
      {
        source: "Hacker News",
        title,
        url: link.startsWith("http") ? link : `https://news.ycombinator.com/item?id=${objectId}`,
        author: str(hit.author, 60) ? `@${str(hit.author, 60)}` : "",
        summary: str(hit.story_text, 240),
        publishedAt: str(hit.created_at, 40),
        weight: Math.min(20, 4 + Math.floor(Number(hit.points ?? 0) / 25)),
      },
    ];
  });
}

/** Google News RSS: covers mainstream press for the term. */
async function searchNews(term: string): Promise<RawHit[]> {
  const xml = await getText(
    `https://news.google.com/rss/search?q=${encodeURIComponent(`${term} when:7d`)}&hl=en-US&gl=US&ceid=US:en`,
  );
  return parseFeed(xml, "news.google.com").map((item) => ({
    source: `${item.source}`,
    title: item.title,
    url: item.link,
    author: "",
    summary: item.description,
    publishedAt: item.published,
    weight: 10,
  }));
}

/** Mastodon public search: free and keyless. */
async function searchMastodon(term: string): Promise<RawHit[]> {
  const data = await getJson(
    `https://mastodon.social/api/v2/search?q=${encodeURIComponent(term)}&type=statuses&limit=10`,
  );
  return asRecords(data, "statuses").flatMap((status) => {
    const url = str(status.url, 400);
    if (!url) return [];
    const account =
      typeof status.account === "object" && status.account !== null
        ? (status.account as Record<string, unknown>)
        : {};
    const text = str(status.content, 260);
    return [
      {
        source: "Mastodon",
        title: text || url,
        url,
        author: str(account.acct, 80) ? `@${str(account.acct, 80)}` : "",
        summary: text,
        publishedAt: str(status.created_at, 40),
        weight: Math.min(
          18,
          4 + Math.floor((Number(status.reblogs_count ?? 0) + Number(status.favourites_count ?? 0)) / 5),
        ),
      },
    ];
  });
}

function scoreHit(hit: RawHit, term: string): number {
  const haystack = `${hit.title} ${hit.summary}`.toLowerCase();
  const words = term
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 2);
  const matches = words.filter((word) => haystack.includes(word)).length;
  const age = hit.publishedAt ? Date.now() - Date.parse(hit.publishedAt) : Number.NaN;
  const freshness = Number.isFinite(age)
    ? age < 3_600_000
      ? 14
      : age < 86_400_000
        ? 8
        : age < 604_800_000
          ? 2
          : -22
    : 4;
  return Math.max(1, Math.min(99, 38 + matches * 12 + freshness + hit.weight));
}

function sourceRuns(term: string): { name: string; run: () => Promise<RawHit[]> }[] {
  return [
    { name: "Bluesky", run: () => searchBluesky(term) },
    { name: "Reddit", run: () => searchReddit(term) },
    { name: "Hacker News", run: () => searchHackerNews(term) },
    { name: "News", run: () => searchNews(term) },
    { name: "Mastodon", run: () => searchMastodon(term) },
  ];
}

export function saveWatchTerm(
  accountId: string,
  actor: string,
  input: { term: string; kind?: string; workspaceId?: string },
): ActionOutcome {
  const term = input.term.replace(/\s+/g, " ").trim().slice(0, 60);
  if (term.length < 2) return { ok: false, error: "Add a word or phrase of at least 2 characters." };
  if (!/[\p{L}\p{N}]/u.test(term)) return { ok: false, error: "Use letters or numbers in the watch term." };
  const existing = watchTerms(accountId);
  if (existing.length >= MAX_TERMS) {
    return { ok: false, error: `You can watch up to ${MAX_TERMS} terms. Remove one first.` };
  }
  if (existing.some((row) => row.term.toLowerCase() === term.toLowerCase())) {
    return { ok: false, error: "You already watch that term." };
  }
  const kind = ["brand", "competitor", "topic"].includes(input.kind ?? "") ? input.kind! : "topic";
  execute(
    "INSERT INTO radar_terms (id, account_id, workspace_id, term, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [newId("rad"), accountId, input.workspaceId ?? null, term, kind, new Date().toISOString()],
  );
  logAudit(accountId, input.workspaceId ?? null, `Watching “${term}” on the live radar`, actor, "updated", null);
  return { ok: true, message: `Watching “${term}”. Run a scan to pull live posts.` };
}

export function removeWatchTerm(accountId: string, actor: string, termId: string): ActionOutcome {
  const row = one<{ term: string }>("SELECT term FROM radar_terms WHERE id = ? AND account_id = ?", [
    termId,
    accountId,
  ]);
  if (!row) return { ok: false, error: "That watch term no longer exists." };
  execute("DELETE FROM radar_terms WHERE id = ? AND account_id = ?", [termId, accountId]);
  logAudit(accountId, null, `Stopped watching “${row.term}”`, actor, "updated", null);
  return { ok: true, message: `Stopped watching “${row.term}”.` };
}

/** Reads every watch term from every keyless source. Costs no credits. */
export async function scanRadar(accountId: string, actor: string): Promise<ActionOutcome> {
  const terms = watchTerms(accountId).slice(0, TERMS_PER_SCAN);
  if (terms.length === 0) {
    return {
      ok: false,
      error: "Add a watch term first — your brand, a competitor or a topic.",
    };
  }

  const collected: { hit: RawHit; term: string }[] = [];
  const failed = new Set<string>();
  const jobs: Promise<void>[] = [];
  for (const term of terms) {
    for (const source of sourceRuns(term.term)) {
      jobs.push(
        source
          .run()
          .then((hits) => {
            for (const hit of hits.slice(0, PER_TERM)) collected.push({ hit, term: term.term });
          })
          .catch(() => {
            failed.add(source.name);
          }),
      );
    }
  }
  await Promise.all(jobs);

  if (collected.length === 0) {
    return {
      ok: false,
      error: `No live results came back. ${
        failed.size > 0 ? `Blocked sources: ${[...failed].join(", ")}. ` : ""
      }Try again in a minute.`,
    };
  }

  // Drop stale rows so the panel only shows conversations that are still current.
  const cutoff = new Date(Date.now() - 14 * 86_400_000).toISOString();
  execute(
    `DELETE FROM radar_hits WHERE account_id = ?
     AND ((published_at IS NOT NULL AND published_at <> '' AND published_at < ?) OR created_at < ?)`,
    [accountId, cutoff, cutoff],
  );

  const seen = new Set(
    all<{ url: string }>("SELECT url FROM radar_hits WHERE account_id = ?", [accountId]).map((row) =>
      row.url.toLowerCase(),
    ),
  );
  const now = new Date().toISOString();
  let saved = 0;
  for (const { hit, term } of collected) {
    if (saved >= MAX_HITS_PER_SCAN) break;
    const url = normalizeUrl(hit.url);
    if (!url || seen.has(url.toLowerCase())) continue;
    const title = cleanText(hit.title, 200);
    if (!title) continue;
    seen.add(url.toLowerCase());
    const changes = execute(
      `INSERT OR IGNORE INTO radar_hits
        (id, account_id, term, source, title, url, author, summary, score, published_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId("hit"),
        accountId,
        term,
        cleanText(hit.source, 60),
        title,
        url,
        cleanText(hit.author, 80),
        cleanText(hit.summary, 300),
        scoreHit(hit, term),
        hit.publishedAt || null,
        now,
      ],
    );
    saved += Number(changes) > 0 ? 1 : 0;
  }

  logAudit(
    accountId,
    null,
    `Live radar scan: ${saved} new item${saved === 1 ? "" : "s"} for ${terms.length} term${terms.length === 1 ? "" : "s"}`,
    actor,
    "auto",
    null,
  );

  if (saved === 0) {
    return { ok: true, message: "Radar is up to date. No new posts since the last scan." };
  }
  return {
    ok: true,
    message: `Radar found ${saved} new item${saved === 1 ? "" : "s"} across ${terms.length} term${
      terms.length === 1 ? "" : "s"
    }${failed.size > 0 ? ` (blocked: ${[...failed].join(", ")})` : ""}.`,
  };
}

/** Turn a live hit into a story idea, then into platform posts. */
export async function draftFromHit(
  accountId: string,
  actor: string,
  hitId: string,
  workspaceId?: string,
): Promise<ActionOutcome> {
  const hit = one<RadarHitRow>(
    "SELECT id, term, source, title, url, author, summary, score, published_at, created_at FROM radar_hits WHERE id = ? AND account_id = ?",
    [hitId, accountId],
  );
  if (!hit) return { ok: false, error: "That radar item no longer exists." };

  const workspace =
    (workspaceId
      ? one<{ id: string }>("SELECT id FROM workspaces WHERE id = ? AND account_id = ?", [
          workspaceId,
          accountId,
        ])
      : undefined) ??
    one<{ id: string }>("SELECT id FROM workspaces WHERE account_id = ? ORDER BY created_at ASC LIMIT 1", [
      accountId,
    ]);
  if (!workspace) return { ok: false, error: "Create a workspace before drafting." };

  let idea = one<{ id: string }>(
    "SELECT id FROM research_items WHERE account_id = ? AND url = ?",
    [accountId, hit.url],
  );
  if (!idea) {
    const id = newId("res");
    execute(
      `INSERT INTO research_items
        (id, account_id, workspace_id, source, title, url, summary, angle, score, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
      [
        id,
        accountId,
        workspace.id,
        cleanText(hit.source, 60) || hostOf(hit.url),
        hit.title,
        hit.url,
        hit.summary,
        "",
        hit.score,
        new Date().toISOString(),
      ],
    );
    idea = { id };
  }

  execute("UPDATE radar_hits SET used = 1 WHERE id = ? AND account_id = ?", [hit.id, accountId]);
  return composeSocialPosts(accountId, actor, idea.id, workspace.id);
}
