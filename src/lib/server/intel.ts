import { all, execute, one } from "./db";
import { newId } from "./crypto";
import { chatJson } from "./llm";
import { brandBrief, getBrand } from "./brand";
import { listCompetitors, type Competitor, type CompetitorSnapshot } from "./competitors";

/**
 * Market intelligence.
 *
 * Three jobs:
 * 1. Read what the sector is talking about, from Google News RSS (no key, no scraping of a
 *    private page). Every headline is stored with the link it came from.
 * 2. Compare the owner's business with the competitors the owner added. The comparison needs a
 *    model; without a key it says so and shows only the facts already stored.
 * 3. Turn the two into a plan for the next seven days.
 *
 * Nothing here is invented. A missing key, a missing rival or a refused feed becomes a visible
 * reason, never a filled-in row.
 */

const GOOGLE_NEWS = "https://news.google.com/rss/search";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";
const MAX_ITEMS_PER_QUERY = 10;
const MAX_AGE_DAYS = 30;

export type IntelItem = {
  id: string;
  topic: string;
  source: string;
  title: string;
  url: string;
  publishedAt: string;
  summary: string;
  createdAt: string;
};

export type CompetitorFact = {
  id: string;
  name: string;
  url: string;
  pageCount: number | null;
  newestPageAt: string | null;
  newestKind: "post" | "page" | null;
  topWords: string[];
  notes: string[];
  error: string | null;
};

export type PositioningRow = {
  name: string;
  audience: string;
  offer: string;
  claims: string;
  tone: string;
  stronger: string;
  win: string;
  action: string;
};

export type Positioning = {
  difference: string;
  competitors: PositioningRow[];
  provider: string;
  createdAt: string;
};

export type PlanPost = {
  platform: string;
  hook: string;
  angle: string;
  why: string;
};

export type PlanTarget = { topic: string; why: string };

export type Plan = {
  pillars: string[];
  posts: PlanPost[];
  targets: PlanTarget[];
  stop: string;
  provider: string;
  createdAt: string;
};

export type IntelState = {
  brand: {
    name: string;
    website: string;
    oneLiner: string;
    audience: string;
    keywords: string[];
    pillars: string[];
  } | null;
  aiReady: boolean;
  items: IntelItem[];
  competitors: CompetitorFact[];
  positioning: Positioning | null;
  plan: Plan | null;
  refreshedAt: string | null;
};

export type IntelOutcome =
  | { ok: true; message: string; state: IntelState }
  | { ok: false; error: string };

type ItemRow = {
  id: string;
  topic: string;
  source: string;
  title: string;
  url: string;
  published_at: string;
  summary: string;
  created_at: string;
};

type AnalysisRow = {
  body_json: string;
  provider: string;
  created_at: string;
};

const NO_KEY = "Add GROQ_API_KEY in the server panel to use the model. The stored facts still show below.";

let ensured = false;

function ensureTable(): void {
  if (ensured) return;
  execute(`
    CREATE TABLE IF NOT EXISTS intel_items (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      topic TEXT NOT NULL,
      source TEXT NOT NULL,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      published_at TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(account_id, url)
    )
  `);
  execute(`
    CREATE TABLE IF NOT EXISTS intel_analyses (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      body_json TEXT NOT NULL,
      provider TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
  try {
    execute("CREATE INDEX IF NOT EXISTS idx_intel_items_account ON intel_items(account_id, created_at)");
  } catch {
    // An index only speeds reads. It never blocks the page.
  }
  ensured = true;
}

function decode(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'");
}

function clean(value: string): string {
  return decode(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function short(value: string, max: number): string {
  const cleanValue = clean(value);
  return cleanValue.length <= max ? cleanValue : `${cleanValue.slice(0, max - 1).trimEnd()}…`;
}

function textOf(value: unknown, max = 400): string {
  return typeof value === "string" ? clean(value).slice(0, max) : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function itemFrom(row: ItemRow): IntelItem {
  return {
    id: row.id,
    topic: row.topic,
    source: row.source,
    title: row.title,
    url: row.url,
    publishedAt: row.published_at,
    summary: row.summary,
    createdAt: row.created_at,
  };
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

type NewsItem = {
  title: string;
  url: string;
  publishedAt: string;
  source: string;
  summary: string;
};

/** Google News returns standard RSS. Parse it without a package, like the research feeds. */
export function parseNews(xml: string): NewsItem[] {
  const items: NewsItem[] = [];
  const blocks = [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map((match) => match[0]);
  for (const block of blocks) {
    const title = short(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "", 240);
    const link = decode(block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ?? "").trim();
    const published = clean(block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ?? "");
    const sourceTag = short(block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] ?? "", 80);
    const description = short(
      block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] ?? "",
      280,
    );
    if (!title || !/^https?:\/\//i.test(link)) continue;
    const stamp = Date.parse(published);
    items.push({
      title,
      url: link,
      publishedAt: Number.isNaN(stamp) ? "" : new Date(stamp).toISOString(),
      source: sourceTag || hostOf(link) || "Google News",
      summary: description,
    });
  }
  return items;
}

function sectorQueries(brand: NonNullable<ReturnType<typeof getBrand>>): string[] {
  const keyword = brand.keywords[0] || brand.name;
  const audience = brand.audience.split(/[,.;]/)[0]?.trim() ?? "";
  const candidates = [
    `${keyword} grants small business`,
    brand.pillars[0] ? `${brand.pillars[0]} funding` : "",
    audience.length > 3 ? `${audience} funding news` : "",
    `${keyword} federal funding news`,
  ];
  const seen = new Set<string>();
  const queries: string[] = [];
  for (const candidate of candidates) {
    const value = candidate.trim().slice(0, 120);
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    queries.push(value);
    if (queries.length === 3) break;
  }
  return queries;
}

async function fetchQuery(query: string): Promise<{ ok: true; items: NewsItem[] } | { ok: false; error: string }> {
  const url = `${GOOGLE_NEWS}?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!response.ok) {
      return { ok: false, error: `Google News answered ${response.status} for "${query}".` };
    }
    const xml = await response.text();
    const items = parseNews(xml).slice(0, MAX_ITEMS_PER_QUERY);
    if (items.length === 0) {
      return { ok: false, error: `Google News returned no stories for "${query}".` };
    }
    return { ok: true, items };
  } catch (error) {
    return {
      ok: false,
      error: `Could not reach Google News for "${query}": ${
        error instanceof Error ? error.message : "network error"
      }`,
    };
  }
}

export function getIntelState(accountId: string): IntelState {
  ensureTable();
  const stored = getBrand(accountId);
  const items = all<ItemRow>(
    `SELECT id, topic, source, title, url, published_at, summary, created_at
     FROM intel_items WHERE account_id = ?
     ORDER BY (published_at = '') ASC, published_at DESC, created_at DESC LIMIT 30`,
    [accountId],
  ).map(itemFrom);

  const competitors = listCompetitors(accountId).slice(0, 12).map(toFact);

  const positioningRow = one<AnalysisRow>(
    "SELECT body_json, provider, created_at FROM intel_analyses WHERE account_id = ? AND kind = 'positioning' ORDER BY created_at DESC LIMIT 1",
    [accountId],
  );
  const planRow = one<AnalysisRow>(
    "SELECT body_json, provider, created_at FROM intel_analyses WHERE account_id = ? AND kind = 'plan' ORDER BY created_at DESC LIMIT 1",
    [accountId],
  );

  return {
    brand: stored
      ? {
          name: stored.name,
          website: stored.website,
          oneLiner: stored.oneLiner,
          audience: stored.audience,
          keywords: stored.keywords,
          pillars: stored.pillars,
        }
      : null,
    aiReady:
      Boolean(process.env.GROQ_API_KEY) ||
      (process.env.AI_PROVIDER === "openai" && Boolean(process.env.AI_API_KEY)),
    items,
    competitors,
    positioning: parsePositioning(positioningRow),
    plan: parsePlan(planRow),
    refreshedAt: items[0]?.createdAt ?? null,
  };
}

function toFact(competitor: Competitor): CompetitorFact {
  const snapshot: CompetitorSnapshot | null = competitor.snapshot;
  const dates = (snapshot?.newestPosts ?? [])
    .map((post) => post.publishedAt ?? "")
    .filter(Boolean)
    .sort();
  return {
    id: competitor.id,
    name: competitor.name,
    url: competitor.url,
    pageCount: snapshot?.sitemapPageCount ?? null,
    newestPageAt: dates.length > 0 ? dates[dates.length - 1] : null,
    newestKind: snapshot?.newestKind ?? null,
    topWords: (snapshot?.topTitleWords ?? []).slice(0, 6).map((entry) => entry.word),
    notes: (snapshot?.notes ?? []).slice(0, 2),
    error: snapshot?.error ?? null,
  };
}

function parsePositioning(row: AnalysisRow | undefined): Positioning | null {
  if (!row) return null;
  try {
    const body = JSON.parse(row.body_json) as unknown;
    if (!isRecord(body)) return null;
    const rows = Array.isArray(body.competitors) ? body.competitors : [];
    return {
      difference: textOf(body.difference, 400),
      competitors: rows.filter(isRecord).map((entry) => ({
        name: textOf(entry.name, 120),
        audience: textOf(entry.audience, 300),
        offer: textOf(entry.offer, 300),
        claims: textOf(entry.claims, 300),
        tone: textOf(entry.tone, 200),
        stronger: textOf(entry.stronger, 300),
        win: textOf(entry.win, 300),
        action: textOf(entry.action, 300),
      })),
      provider: row.provider,
      createdAt: row.created_at,
    };
  } catch {
    return null;
  }
}

function parsePlan(row: AnalysisRow | undefined): Plan | null {
  if (!row) return null;
  try {
    const body = JSON.parse(row.body_json) as unknown;
    if (!isRecord(body)) return null;
    const pillars = Array.isArray(body.pillars)
      ? body.pillars.map((item) => textOf(item, 90)).filter(Boolean).slice(0, 5)
      : [];
    const posts = Array.isArray(body.posts)
      ? body.posts.filter(isRecord).map((entry) => ({
          platform: textOf(entry.platform, 40),
          hook: textOf(entry.hook, 240),
          angle: textOf(entry.angle, 300),
          why: textOf(entry.why, 300),
        }))
      : [];
    const targets = Array.isArray(body.targets)
      ? body.targets.filter(isRecord).map((entry) => ({
          topic: textOf(entry.topic, 240),
          why: textOf(entry.why, 300),
        }))
      : [];
    return {
      pillars,
      posts: posts.slice(0, 6),
      targets: targets.slice(0, 3),
      stop: textOf(body.stop, 300),
      provider: row.provider,
      createdAt: row.created_at,
    };
  } catch {
    return null;
  }
}

function saveAnalysis(
  accountId: string,
  kind: "positioning" | "plan",
  body: unknown,
  provider: string,
): void {
  execute(
    `INSERT INTO intel_analyses (id, account_id, kind, body_json, provider, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [newId("int"), accountId, kind, JSON.stringify(body), provider, new Date().toISOString()],
  );
}

export async function refreshSector(accountId: string): Promise<IntelOutcome> {
  ensureTable();
  const brand = getBrand(accountId);
  if (!brand) {
    return {
      ok: false,
      error: "Analyse your own site in Studio → Brand first, so the sector search knows what to look for.",
    };
  }

  const queries = sectorQueries(brand);
  const problems: string[] = [];
  const before =
    one<{ n: number }>("SELECT COUNT(*) AS n FROM intel_items WHERE account_id = ?", [accountId])
      ?.n ?? 0;
  const now = new Date().toISOString();
  const cutoff = Date.now() - MAX_AGE_DAYS * 24 * 60 * 60 * 1000;

  for (const query of queries) {
    const result = await fetchQuery(query);
    if (!result.ok) {
      problems.push(result.error);
      continue;
    }
    for (const item of result.items) {
      const stamp = Date.parse(item.publishedAt);
      if (!Number.isNaN(stamp) && stamp < cutoff) continue;
      try {
        execute(
          `INSERT OR IGNORE INTO intel_items
            (id, account_id, topic, source, title, url, published_at, summary, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newId("itm"),
            accountId,
            query,
            item.source,
            item.title,
            item.url,
            item.publishedAt,
            item.summary,
            now,
          ],
        );
      } catch {
        // A duplicate URL is ignored by the unique index; anything else is reported below.
        problems.push("One headline could not be saved.");
      }
    }
  }

  const state = getIntelState(accountId);
  const inserted =
    (one<{ n: number }>("SELECT COUNT(*) AS n FROM intel_items WHERE account_id = ?", [accountId])
      ?.n ?? 0) - before;
  if (inserted === 0) {
    return {
      ok: false,
      error:
        problems[0] ??
        "Google News returned no new headlines for this brand. Try again later or add a keyword in Brand.",
    };
  }
  return {
    ok: true,
    message: `Added ${inserted} sector ${inserted === 1 ? "headline" : "headlines"}${
      problems.length > 0 ? ` · ${problems.length} search${problems.length === 1 ? "" : "es"} failed` : ""
    }.`,
    state,
  };
}

function competitorFactsText(facts: CompetitorFact[]): string {
  return facts.map((fact) =>
    [
      `Name: ${fact.name}`,
      `Site: ${fact.url}`,
      `Pages listed in its sitemap: ${fact.pageCount === null ? "not known" : fact.pageCount}`,
      `Newest dated page: ${fact.newestPageAt ?? "not known"}`,
      `Words it repeats in its titles: ${fact.topWords.length > 0 ? fact.topWords.join(", ") : "not known"}`,
      `Notes read from the site: ${fact.notes.length > 0 ? fact.notes.join(" | ") : "none"}`,
      fact.error ? `Read error: ${fact.error}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  ).join("\n\n");
}

export async function analyseCompetitors(accountId: string): Promise<IntelOutcome> {
  ensureTable();
  const brand = getBrand(accountId);
  if (!brand) {
    return { ok: false, error: "Analyse your own site in Studio → Brand first." };
  }
  const facts = listCompetitors(accountId).slice(0, 6).map(toFact);
  if (facts.length === 0) {
    return {
      ok: false,
      error: "Add at least one competitor in Social → Competitors, then come back.",
    };
  }

  const reply = await chatJson<Record<string, unknown>>(
    "You are a careful competitive analyst for a small business. Use ONLY the facts given. Never invent numbers, clients, prices or claims. When a fact is missing, write 'not known'. Return JSON only.",
    [
      brandBrief(brand),
      "",
      "Competitors, as read from their own public sites:",
      competitorFactsText(facts),
      "",
      "Return JSON with this shape:",
      '{"difference":"one sentence on what makes the owner different, based only on the facts",',
      '"competitors":[{"name":"exact competitor name","audience":"who they appear to serve","offer":"what they appear to sell","claims":"claims they make on their site","tone":"how they sound","stronger":"where they are clearly stronger","win":"where the owner can win, tied to the owner brand","action":"one concrete action this week"}]}',
    ].join("\n"),
    { maxTokens: 2_600, temperature: 0.3 },
  );

  if (!reply.ok) {
    return {
      ok: false,
      error:
        reply.reason === "no_key"
          ? NO_KEY
          : `The model did not answer (${reply.reason}). Nothing was saved.`,
    };
  }

  const body = reply.data;
  const rows = Array.isArray(body.competitors) ? body.competitors.filter(isRecord) : [];
  const known = new Set(facts.map((fact) => fact.name.toLowerCase()));
  const mapped = rows
    .map((entry) => ({
      name: textOf(entry.name, 120),
      audience: textOf(entry.audience, 300),
      offer: textOf(entry.offer, 300),
      claims: textOf(entry.claims, 300),
      tone: textOf(entry.tone, 200),
      stronger: textOf(entry.stronger, 300),
      win: textOf(entry.win, 300),
      action: textOf(entry.action, 300),
    }))
    .filter((entry) => entry.name && known.has(entry.name.toLowerCase()));

  if (mapped.length === 0) {
    return {
      ok: false,
      error: "The model did not return a usable comparison. Nothing was saved. Try again.",
    };
  }

  const difference = textOf(body.difference, 400);
  saveAnalysis(
    accountId,
    "positioning",
    { difference, competitors: mapped },
    reply.provider,
  );
  return {
    ok: true,
    message: `Compared ${mapped.length} competitor${mapped.length === 1 ? "" : "s"} · ${reply.provider}.`,
    state: getIntelState(accountId),
  };
}

export async function makePlan(accountId: string): Promise<IntelOutcome> {
  ensureTable();
  const brand = getBrand(accountId);
  if (!brand) {
    return { ok: false, error: "Analyse your own site in Studio → Brand first." };
  }
  const state = getIntelState(accountId);
  const headlines = state.items
    .slice(0, 10)
    .map((item) => `- ${item.title} (${item.source})`)
    .join("\n");
  const positioning = state.positioning
    ? [
        `Difference: ${state.positioning.difference}`,
        ...state.positioning.competitors.map(
          (row) => `Against ${row.name}: win on ${row.win}; act on ${row.action}.`,
        ),
      ].join("\n")
    : "No competitor comparison has been made yet.";

  const reply = await chatJson<Record<string, unknown>>(
    "You are a marketing planner for a small business. Use only the brand facts and headlines given. Never invent statistics, customers, results or prices. Every idea must be possible this week. Return JSON only.",
    [
      brandBrief(brand),
      "",
      "Sector headlines right now:",
      headlines || "No headlines have been read yet.",
      "",
      "Competitive position:",
      positioning,
      "",
      "Return JSON with this shape:",
      '{"pillars":["3 content pillars for the next 7 days"],',
      '"posts":[{"platform":"X or LinkedIn or Instagram or Facebook","hook":"first line","angle":"what the post says","why":"why this fits the audience"}],',
      '"targets":[{"topic":"a conversation topic worth replying to, no invented URL","why":"why it earns attention"}],',
      '"stop":"one thing to stop doing"}',
      "Return exactly 3 pillars, 5 posts, 2 targets and 1 stop.",
    ].join("\n"),
    { maxTokens: 2_600, temperature: 0.5 },
  );

  if (!reply.ok) {
    return {
      ok: false,
      error:
        reply.reason === "no_key"
          ? NO_KEY
          : `The model did not answer (${reply.reason}). Nothing was saved.`,
    };
  }

  const body = reply.data;
  const pillars = Array.isArray(body.pillars)
    ? body.pillars.map((item) => textOf(item, 90)).filter(Boolean).slice(0, 3)
    : [];
  const posts = Array.isArray(body.posts)
    ? body.posts.filter(isRecord).map((entry) => ({
        platform: textOf(entry.platform, 40),
        hook: textOf(entry.hook, 240),
        angle: textOf(entry.angle, 300),
        why: textOf(entry.why, 300),
      }))
    : [];
  const targets = Array.isArray(body.targets)
    ? body.targets.filter(isRecord).map((entry) => ({
        topic: textOf(entry.topic, 240),
        why: textOf(entry.why, 300),
      }))
    : [];
  const stop = textOf(body.stop, 300);

  if (pillars.length === 0 || posts.length === 0) {
    return {
      ok: false,
      error: "The model did not return a usable plan. Nothing was saved. Try again.",
    };
  }

  saveAnalysis(
    accountId,
    "plan",
    { pillars, posts: posts.slice(0, 5), targets: targets.slice(0, 2), stop },
    reply.provider,
  );
  return {
    ok: true,
    message: `Plan ready · ${reply.provider}.`,
    state: getIntelState(accountId),
  };
}
