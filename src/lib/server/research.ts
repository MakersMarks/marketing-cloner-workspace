import { all, execute, one } from "./db";
import { newId } from "./crypto";
import { logAudit, spendCredits } from "./guard";
import { chatJson } from "./llm";
import { brandContext, brandTopicWords, getBrand } from "./brand";

const DEFAULT_FEEDS = [
  "https://blog.hubspot.com/marketing/rss.xml",
  "https://seths.blog/feed/",
  "https://techcrunch.com/feed/",
];

const TOPIC_WORDS = [
  "ai",
  "agent",
  "automation",
  "brand",
  "content",
  "customer",
  "email",
  "growth",
  "launch",
  "marketing",
  "social",
  "video",
];

export const RESEARCH_COST = 2;
const MAX_ITEMS = 8;

/**
 * A news search for the brand's own words. Free, no key, and it answers "what is new in our field".
 * Bing carries a real summary line and a direct link to the article, so the writer has facts to
 * use instead of a bare headline.
 */
function newsFeed(query: string): string {
  return `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=RSS`;
}

/** Bing wraps the article address in a click tracker. Take the real address out of it. */
function articleUrl(raw: string): string {
  const decoded = decodeEntities(raw).replace(/&amp;/g, "&");
  try {
    const url = new URL(decoded);
    const target = url.searchParams.get("url");
    return target && /^https?:\/\//i.test(target) ? target : decoded;
  } catch {
    return decoded;
  }
}

/**
 * Stories must come from the owner's own field, not from general marketing blogs.
 * With a brand profile the feeds are news searches built from the brand's keywords and pillars.
 * The marketing defaults stay only for an account that has no brand yet.
 */
export function researchFeeds(accountId?: string): string[] {
  const configured = process.env.SOCIAL_RESEARCH_FEEDS;
  if (configured) {
    return configured
      .split(",")
      .map((feed) => feed.trim())
      .filter((feed) => feed.startsWith("http"))
      .slice(0, 8);
  }
  const brand = accountId ? getBrand(accountId) : null;
  if (!brand) return DEFAULT_FEEDS;

  const queries = [
    brand.keywords.slice(0, 3).join(" "),
    brand.pillars[0]?.split(/\s+/).slice(0, 4).join(" ") ?? "",
  ]
    .map((query) => query.trim())
    .filter((query) => query.length > 3);

  if (queries.length === 0) return DEFAULT_FEEDS;
  return [...new Set(queries)].slice(0, 3).map(newsFeed);
}

type FeedItem = {
  title: string;
  link: string;
  description: string;
  published: string;
  source: string;
};

function decodeEntities(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)));
}

// Decode first, then strip: feed descriptions often carry escaped HTML that
// only becomes tag-like after entity decoding.
function stripTags(value: string): string {
  return decodeEntities(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function firstSentence(value: string, max = 260): string {
  const clean = stripTags(value);
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return (stop > 80 ? cut.slice(0, stop + 1) : `${cut.trimEnd()}…`).trim();
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function parseFeed(xml: string, source: string): FeedItem[] {
  const items: FeedItem[] = [];
  const blocks = [
    ...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi),
    ...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi),
  ].map((match) => match[0]);

  for (const block of blocks.slice(0, 12)) {
    const title = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
    const linkAttr = block.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1];
    const linkText = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1];
    const rawLink = (linkAttr ?? linkText ?? "").trim();
    const description =
      block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] ??
      block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i)?.[1] ??
      block.match(/<content[^>]*>([\s\S]*?)<\/content>/i)?.[1] ??
      "";
    const published =
      block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ??
      block.match(/<published[^>]*>([\s\S]*?)<\/published>/i)?.[1] ??
      block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i)?.[1] ??
      "";

    // A news search puts the publisher in its own tag and repeats it after the headline.
    // Keep the headline clean and credit the publisher, not the search page.
    const publisher = stripTags(
      block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] ??
        block.match(/<News:Source[^>]*>([\s\S]*?)<\/News:Source>/i)?.[1] ??
        "",
    );
    let cleanTitle = stripTags(title);
    if (publisher && cleanTitle.endsWith(` - ${publisher}`)) {
      cleanTitle = cleanTitle.slice(0, cleanTitle.length - publisher.length - 3).trim();
    }
    if (!cleanTitle) continue;
    const link = articleUrl(rawLink);
    if (!link || !/^https?:\/\//i.test(link)) continue;
    // A feed that repeats its own headline in the summary leaves nothing to write from.
    const summary = firstSentence(description);
    const useful = stripTags(summary).toLowerCase() !== cleanTitle.toLowerCase();

    items.push({
      title: cleanTitle.slice(0, 200),
      link,
      description: useful ? summary : "",
      published: stripTags(published),
      source: publisher || hostOf(link) || source,
    });
  }
  return items;
}

/** Google's daily trending searches, free and without a key. */
const TRENDS_FEED = "https://trends.google.com/trending/rss?geo=US";

type TrendItem = {
  term: string;
  traffic: string;
  title: string;
  url: string;
  source: string;
};

/**
 * Reads the Google Trends RSS feed. Each entry is a search term plus the news story that drove
 * it, so a trend always arrives with a real article to work from.
 */
export function parseTrends(xml: string): TrendItem[] {
  const trends: TrendItem[] = [];
  for (const match of xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)) {
    const block = match[0];
    const term = stripTags(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
    if (!term) continue;
    const traffic = stripTags(block.match(/<ht:approx_traffic[^>]*>([\s\S]*?)<\/ht:approx_traffic>/i)?.[1] ?? "");
    const news = block.match(/<ht:news_item\b[\s\S]*?<\/ht:news_item>/i)?.[0] ?? "";
    const title = stripTags(news.match(/<ht:news_item_title[^>]*>([\s\S]*?)<\/ht:news_item_title>/i)?.[1] ?? "");
    const url = decodeEntities(news.match(/<ht:news_item_url[^>]*>([\s\S]*?)<\/ht:news_item_url>/i)?.[1] ?? "").trim();
    const source = stripTags(news.match(/<ht:news_item_source[^>]*>([\s\S]*?)<\/ht:news_item_source>/i)?.[1] ?? "");
    if (!title || !/^https?:\/\//i.test(url)) continue;
    trends.push({ term, traffic, title, url, source });
  }
  return trends;
}

/**
 * Keeps only the trends that touch the brand's own field. A trending singer or a sports score is
 * not useful marketing content for this account, so it is dropped rather than forced in.
 */
export function relevantTrends(trends: TrendItem[], brandWords: string[]): TrendItem[] {
  const words = brandWords
    .map((word) => word.toLowerCase().trim())
    .filter((word) => word.length > 3);
  if (words.length === 0) return [];
  return trends.filter((trend) => {
    const haystack = `${trend.term} ${trend.title}`.toLowerCase();
    return words.some((word) => haystack.includes(word));
  });
}

async function fetchTrends(): Promise<TrendItem[]> {
  try {
    const response = await fetch(TRENDS_FEED, {
      headers: { Accept: "application/rss+xml,text/xml" },
      signal: AbortSignal.timeout(9_000),
    });
    if (!response.ok) return [];
    return parseTrends(await response.text());
  } catch {
    return [];
  }
}

async function fetchFeed(url: string): Promise<FeedItem[]> {
  const response = await fetch(url, {
    headers: { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" },
    signal: AbortSignal.timeout(9_000),
  });
  if (!response.ok) throw new Error(`feed_${response.status}`);
  const xml = await response.text();
  return parseFeed(xml, hostOf(url));
}

function heuristicScore(item: FeedItem, brandWords: string[]): number {
  const haystack = `${item.title} ${item.description}`.toLowerCase();
  const hits = TOPIC_WORDS.filter((word) => haystack.includes(word)).length;
  const brandHits = brandWords.filter((word) => word.length > 3 && haystack.includes(word)).length;
  const recency = item.published ? 4 : 0;
  return Math.min(96, 46 + hits * 6 + brandHits * 7 + recency);
}

function parseDate(value: string): number {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

type IdeaReply = {
  items?: { i?: number; angle?: string; score?: number }[];
};

export type ResearchResult = { ok: true; message: string } | { ok: false; error: string };

export async function runResearch(
  accountId: string,
  actor: string,
  workspaceId?: string,
): Promise<ResearchResult> {
  const workspace =
    (workspaceId
      ? one<{ id: string; name: string }>(
          "SELECT id, name FROM workspaces WHERE id = ? AND account_id = ?",
          [workspaceId, accountId],
        )
      : undefined) ??
    one<{ id: string; name: string }>(
      "SELECT id, name FROM workspaces WHERE account_id = ? ORDER BY created_at ASC LIMIT 1",
      [accountId],
    );
  if (!workspace) return { ok: false, error: "Create a workspace before running research." };

  const blocked = spendCredits(
    accountId,
    workspace.id,
    RESEARCH_COST,
    "research",
    "Social research sweep",
  );
  if (blocked) return { ok: false, error: blocked };

  const feeds = researchFeeds(accountId);
  const results = await Promise.allSettled(feeds.map((feed) => fetchFeed(feed)));
  // A story is skipped only while it is still fresh in the list. After a week it can be drafted
  // again, which is how a strong story gets a second post with a new opening line.
  const seen = new Set(
    all<{ url: string }>(
      "SELECT url FROM research_items WHERE account_id = ? AND created_at >= ?",
      [accountId, new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()],
    ).map((row) => row.url),
  );

  // People scroll past last year's news. A dated story older than 120 days is dropped, so the
  // draft is about what is happening now. A feed with no date is kept, because it cannot be aged.
  const cutoff = Date.now() - 120 * 24 * 60 * 60 * 1000;
  const collected: FeedItem[] = [];
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const item of result.value) {
      if (seen.has(item.link)) continue;
      const published = parseDate(item.published);
      if (published > 0 && published < cutoff) continue;
      seen.add(item.link);
      collected.push(item);
    }
  }

  // Google's trending searches: only the terms that touch this brand's field are added, and each
  // one arrives with the article that drove it, so the writer still works from a real story.
  const brandWordsAll = brandTopicWords(accountId);
  const brandProfile = accountId ? getBrand(accountId) : null;
  const fieldWords = [
    ...brandWordsAll,
    ...(brandProfile?.keywords ?? []),
    ...(brandProfile?.pillars ?? []),
    ...(brandProfile?.audience ?? "").split(/[,/]| and /),
  ];
  const trends = relevantTrends(await fetchTrends(), fieldWords);
  let trendCount = 0;
  for (const trend of trends.slice(0, 3)) {
    if (seen.has(trend.url)) continue;
    seen.add(trend.url);
    collected.push({
      title: trend.title,
      link: trend.url,
      description: `Google search trend: “${trend.term}”${trend.traffic ? ` (${trend.traffic} searches)` : ""}. ${trend.title}`,
      published: new Date().toISOString(),
      source: trend.source || "Google Trends",
    });
    trendCount += 1;
  }

  if (collected.length === 0) {
    return {
      ok: false,
      error: "No new stories came back from the configured feeds. Try again later or add a feed.",
    };
  }

  collected.sort((left, right) => parseDate(right.published) - parseDate(left.published));
  const brandWords = brandWordsAll;
  const shortlist = collected
    .slice(0, MAX_ITEMS)
    .map((item) => ({ ...item, score: heuristicScore(item, brandWords), angle: "" }));
  const brand = brandContext(accountId);

  const reply = await chatJson<IdeaReply>(
    [
      brand,
      brand ? "Score stories for how useful they are to this brand's audience and pillars." : "",
      "You are a content strategist for a small marketing team.",
      "For each story you receive, return a short angle (one sentence, under 160 characters) that turns it into a useful post for the team's own audience.",
      'Also return a relevance score from 1 to 100 for how useful the story is as marketing content. Return JSON only: {"items":[{"i":0,"angle":"...","score":72}]}.',
      "Never invent statistics, quotes or company names that are not in the story.",
      "The angle must be about the story itself. Do not invent integrations, partnerships or product features for the brand, and do not claim the brand is mentioned in the story.",
    ]
      .filter(Boolean)
      .join("\n"),
    JSON.stringify(
      shortlist.map((item, index) => ({
        i: index,
        title: item.title,
        summary: item.description,
        source: item.source,
      })),
    ),
    { maxTokens: 900 },
  );

  if (reply.ok && Array.isArray(reply.data.items)) {
    for (const suggestion of reply.data.items) {
      const index = typeof suggestion.i === "number" ? suggestion.i : -1;
      const target = shortlist[index];
      if (!target) continue;
      if (typeof suggestion.angle === "string" && suggestion.angle.trim()) {
        target.angle = suggestion.angle.trim().slice(0, 200);
      }
      if (typeof suggestion.score === "number" && Number.isFinite(suggestion.score)) {
        target.score = Math.max(1, Math.min(100, Math.round(suggestion.score)));
      }
    }
  }

  const now = new Date().toISOString();
  for (const item of shortlist) {
    execute(
      `INSERT INTO research_items
        (id, account_id, workspace_id, source, title, url, summary, angle, score, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
      [
        newId("res"),
        accountId,
        workspace.id,
        item.source,
        item.title,
        item.link,
        item.description,
        item.angle ||
          `Explain what this story means for ${workspace.name} customers, without repeating the headline.`,
        item.score,
        now,
      ],
    );
  }

  logAudit(
    accountId,
    workspace.id,
    `Researched ${shortlist.length} social content ideas`,
    actor || "Research agent",
    "auto",
    workspace.id,
  );

  return {
    ok: true,
    message: `Found ${shortlist.length} story idea${shortlist.length === 1 ? "" : "s"} across ${feeds.length} feed${
      feeds.length === 1 ? "" : "s"
    }${trendCount > 0 ? `, ${trendCount} of them from Google Trends` : ""}.`,
  };
}

export function latestResearch(accountId: string, limit = 12) {
  return all<{
    id: string;
    title: string;
    url: string;
    source: string;
    summary: string;
    angle: string;
    score: number;
    created_at: string;
  }>(
    `SELECT id, title, url, source, summary, angle, score, created_at
     FROM research_items WHERE account_id = ? ORDER BY created_at DESC, score DESC LIMIT ?`,
    [accountId, limit],
  );
}
