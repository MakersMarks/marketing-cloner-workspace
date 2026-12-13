import { lookup } from "node:dns/promises";
import { all, execute, one } from "./db";
import { newId } from "./crypto";
import { normalizeWebsite } from "./brand";

/**
 * Reads what a rival publishes on their own public web pages: the page title, the sitemap,
 * the feed and the words they repeat in their headlines.
 *
 * It does not read follower counts, likes or reach. Those numbers come from the social APIs,
 * and this app has no access to a rival's account. The snapshot says so, and the UI repeats it.
 */

const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 15_000;
const MAX_PAGES = 4_000;
const MAX_POSTS = 10;
const MAX_TOP_WORDS = 8;

export type CompetitorPost = { title: string; url: string; publishedAt: string | null };

export type CompetitorSnapshot = {
  fetchedAt: string;
  homeUrl: string;
  title: string;
  description: string;
  feedUrl: string | null;
  sitemapUrl: string | null;
  sitemapPageCount: number | null;
  newestPosts: CompetitorPost[];
  /** "post" when titles came from a feed, "page" when they came from the sitemap. */
  newestKind?: "post" | "page";
  topTitleWords: { word: string; count: number }[];
  /** Hashtags the site itself prints on its pages. Empty when it prints none. */
  hashtags: string[];
  /** Two- and three-word phrases it repeats in its own titles and headings. */
  phrases: { phrase: string; count: number }[];
  notes: string[];
  error?: string;
};

export type Competitor = {
  id: string;
  name: string;
  url: string;
  workspaceId: string | null;
  createdAt: string;
  lastCheckedAt: string | null;
  snapshot: CompetitorSnapshot | null;
};

type Row = {
  id: string;
  name: string;
  url: string;
  workspace_id: string | null;
  snapshot_json: string | null;
  last_checked_at: string | null;
  created_at: string;
};

let ensured = false;

function ensureTable(): void {
  if (ensured) return;
  execute(`
    CREATE TABLE IF NOT EXISTS competitors (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      workspace_id TEXT REFERENCES workspaces(id),
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      snapshot_json TEXT,
      last_checked_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(account_id, url)
    )
  `);
  ensureIndex();
  ensured = true;
}

function ensureIndex(): void {
  try {
    execute("CREATE INDEX IF NOT EXISTS idx_competitors_account ON competitors(account_id, created_at)");
  } catch {
    // An index is a speed aid, never a reason to fail a request.
  }
}

function toCompetitor(row: Row): Competitor {
  let snapshot: CompetitorSnapshot | null = null;
  if (row.snapshot_json) {
    try {
      snapshot = JSON.parse(row.snapshot_json) as CompetitorSnapshot;
      // A snapshot saved before these fields existed has neither key. Show empty, not undefined.
      snapshot.hashtags = Array.isArray(snapshot.hashtags) ? snapshot.hashtags : [];
      snapshot.phrases = Array.isArray(snapshot.phrases) ? snapshot.phrases : [];
    } catch {
      snapshot = null;
    }
  }
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    workspaceId: row.workspace_id,
    createdAt: row.created_at,
    lastCheckedAt: row.last_checked_at,
    snapshot,
  };
}

export function listCompetitors(accountId: string): Competitor[] {
  ensureTable();
  const rows = all<Row>(
    "SELECT id, name, url, workspace_id, snapshot_json, last_checked_at, created_at FROM competitors WHERE account_id = ? ORDER BY created_at ASC",
    [accountId],
  );
  return rows.map(toCompetitor);
}

export type CompetitorOutcome =
  | { ok: true; message: string; competitor?: Competitor }
  | { ok: false; error: string };

const STOP_WORDS = new Set(
  "the and for with that this from your you our are was were has have not but they their them then than into out over under about after before more most other some such only also just very can will would could should may might must does did doing been being its it's we're you're they're how what why when where who which all new".split(
    /\s+/,
  ),
);

const HASHTAG = /#([a-z0-9_]{3,50})/gi;

/**
 * Removes tags, but reads to the real end of a tag: an attribute value can hold `>`
 * (`data-action="mouseenter->menu#open"`), and a plain `<[^>]+>` then leaves the rest
 * of the attribute behind as page text.
 */
function stripTags(html: string): string {
  let text = "";
  let index = 0;
  while (index < html.length) {
    const open = html.indexOf("<", index);
    if (open < 0) {
      text += html.slice(index);
      break;
    }
    text += html.slice(index, open);
    let cursor = open + 1;
    let quote = "";
    while (cursor < html.length) {
      const char = html[cursor];
      if (quote) {
        if (char === quote) quote = "";
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === ">") {
        break;
      }
      cursor += 1;
    }
    text += " ";
    index = cursor + 1;
  }
  return text;
}

/** Page words only: script, style, svg and comment blocks are code, not content. */
function readableText(html: string): string {
  const withoutCode = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<template\b[\s\S]*?<\/template>/gi, " ")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  return decodeEntities(stripTags(withoutCode)).replace(/\s+/g, " ").trim();
}

/** Hashtags a site prints. A hex colour such as #fff is not a hashtag. */
function hashtagsIn(texts: string[]): string[] {
  const counts = new Map<string, number>();
  for (const text of texts) {
    for (const match of text.matchAll(HASHTAG)) {
      const tag = (match[1] ?? "").toLowerCase();
      if (!/[a-z]/.test(tag) || /^[0-9a-f]{3,8}$/.test(tag)) continue;
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 12)
    .map(([tag]) => tag);
}

/** Headings carry the site's own topic words, so phrases come from here, not body copy. */
function headingsIn(html: string): string[] {
  const found: string[] = [];
  // The opening tag may itself hold `>` inside a quoted attribute value.
  const pattern = /<h[1-3]\b(?:[^>"']|"[^"]*"|'[^']*')*>([\s\S]*?)<\/h[1-3]>/gi;
  let match = pattern.exec(html);
  while (match && found.length < 40) {
    const text = cleanText(match[1]).slice(0, 200);
    if (text) found.push(text);
    match = pattern.exec(html);
  }
  return found;
}

function phraseWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]+/g, " ")
    .split(/\s+/)
    .map((word) => word.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

/** Phrases the site repeats in its own titles and headings. One use is not a habit. */
function topPhrases(texts: string[]): { phrase: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const text of texts) {
    const words = phraseWords(text);
    for (const size of [2, 3]) {
      for (let index = 0; index + size <= words.length; index += 1) {
        const window = words.slice(index, index + size);
        if (
          window.some(
            (word) => word.length < 3 || STOP_WORDS.has(word) || /^\d+$/.test(word),
          )
        ) {
          continue;
        }
        const phrase = window.join(" ");
        counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
      }
    }
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([phrase, count]) => ({ phrase, count }))
    .sort((left, right) => right.count - left.count || left.phrase.localeCompare(right.phrase))
    .slice(0, 8);
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'");
}

function cleanText(value: string): string {
  return decodeEntities(value.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function metaContent(html: string, names: string[]): string {
  for (const name of names) {
    const pattern = new RegExp(
      `<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']*)["']`,
      "i",
    );
    const match = html.match(pattern) ?? html.match(
      new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:name|property)=["']${name}["']`, "i"),
    );
    if (match?.[1]) return cleanText(match[1]);
  }
  return "";
}

/* ------------------------------------------------------------------ network guard */

const BLOCKED_HOSTS = /(^localhost$|\.localhost$|\.local$|\.internal$|\.lan$|\.home$|\.corp$)/i;

function isPrivateIpv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(address: string): boolean {
  const value = address.toLowerCase().replace(/^\[|\]$/g, "");
  if (value === "::1" || value === "::") return true;
  const mapped = value.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mapped) return isPrivateIpv4(mapped[1]);
  const first = value.split(":")[0] ?? "";
  if (/^f[cd][0-9a-f]{0,2}$/.test(first)) return true;
  if (/^fe[89ab][0-9a-f]?$/.test(first)) return true;
  return false;
}

function isPrivateIp(address: string): boolean {
  const value = address.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return value.includes(":") ? isPrivateIpv6(value) : isPrivateIpv4(value);
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (BLOCKED_HOSTS.test(host)) return true;
  if (host.includes(":")) return isPrivateIpv6(host);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return isPrivateIpv4(host);
  return false;
}

async function resolvesToPublicAddress(hostname: string): Promise<boolean> {
  if (hostname.includes(":") || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    return !isPrivateHost(hostname);
  }
  try {
    const addresses = await lookup(hostname, { all: true, verbatim: true });
    if (addresses.length === 0) return false;
    return addresses.every((entry) => !isPrivateIp(entry.address));
  } catch {
    return false;
  }
}

async function readCapped(response: Response, limit: number): Promise<string> {
  if (!response.body) return (await response.text()).slice(0, limit);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    while (received < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)))
    .subarray(0, limit)
    .toString("utf8");
}

type Fetched = { ok: true; url: string; body: string } | { ok: false; error: string };

async function fetchPublic(url: URL, accept: string): Promise<Fetched> {
  let current = url;
  for (let hop = 0; hop < 3; hop += 1) {
    if (isPrivateHost(current.hostname) || !(await resolvesToPublicAddress(current.hostname))) {
      return { ok: false, error: `${current.hostname} is not a public address.` };
    }
    let response: Response;
    try {
      response = await fetch(current.toString(), {
        redirect: "manual",
        headers: {
          "User-Agent": "MarketingAI/1.0 (+competitor page reader; contact via site owner)",
          Accept: accept,
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      return {
        ok: false,
        error: `Could not reach ${current.hostname} (${error instanceof Error ? error.message : "network error"}).`,
      };
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) return { ok: false, error: `${current.hostname} redirects with no target.` };
      try {
        current = new URL(location, current);
      } catch {
        return { ok: false, error: "The site redirected to an address that could not be read." };
      }
      continue;
    }
    if (!response.ok) {
      return { ok: false, error: `${current.hostname} returned status ${response.status}.` };
    }
    return { ok: true, url: current.toString(), body: await readCapped(response, MAX_BYTES) };
  }
  return { ok: false, error: "The site redirected too many times." };
}

/* ------------------------------------------------------------------ parsing */

function sitemapLocations(xml: string): string[] {
  const found: string[] = [];
  const pattern = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
  let match = pattern.exec(xml);
  while (match) {
    found.push(decodeEntities(match[1]).trim());
    if (found.length >= MAX_PAGES) break;
    match = pattern.exec(xml);
  }
  return found;
}

type SitemapEntry = { url: string; lastmod: string | null };

/** Page addresses from a urlset, with the last-modified date when the site gives one. */
function sitemapEntries(xml: string): SitemapEntry[] {
  const entries: SitemapEntry[] = [];
  const blocks = xml.match(/<url\b[\s\S]*?<\/url>/gi) ?? [];
  for (const block of blocks) {
    const loc = block.match(/<loc>\s*([^<\s]+)\s*<\/loc>/i)?.[1];
    if (!loc) continue;
    const lastmod = block.match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i)?.[1] ?? null;
    entries.push({ url: decodeEntities(loc).trim(), lastmod });
    if (entries.length >= MAX_PAGES) break;
  }
  return entries;
}

const POST_PATH = /(blog|news|post|insight|article|guide|academy|learn|resources?)/i;

/** A readable title from a page address, used only when the site gives no title. */
function titleFromSlug(url: string): string {
  const path = new URL(url).pathname.replace(/\/$/, "");
  const slug = path.split("/").filter(Boolean).pop() ?? "";
  const words = slug
    .replace(/\.[a-z]{2,5}$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!words) return url;
  return words
    .split(" ")
    .map((word) => (/^[a-z]/.test(word) ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ")
    .slice(0, 160);
}

type SitemapReading = { pageCount: number; files: number; entries: SitemapEntry[] };

/**
 * Reads a sitemap, following one level of a sitemap index. A big site lists its pages
 * across several child files; counting the child files as pages would understate the site.
 */
async function readSitemap(url: URL): Promise<SitemapReading | null> {
  const root = await fetchPublic(url, "application/xml,text/xml");
  if (!root.ok) return null;
  if (/<sitemapindex/i.test(root.body)) {
    const children = sitemapLocations(root.body)
      .filter((entry) => /\.xml/i.test(entry))
      .sort((left, right) => {
        const rank = (value: string) => (POST_PATH.test(value) ? 0 : 1);
        return rank(left) - rank(right);
      })
      .slice(0, 5);
    const readings = await Promise.all(
      children.map(async (child) => {
        const fetched = await fetchPublic(new URL(child), "application/xml,text/xml");
        return fetched.ok ? sitemapEntries(fetched.body) : [];
      }),
    );
    const entries = readings.flat();
    return { pageCount: entries.length, files: sitemapLocations(root.body).length, entries };
  }
  if (!/<urlset/i.test(root.body)) return null;
  const entries = sitemapEntries(root.body);
  return { pageCount: entries.length, files: 1, entries };
}

function feedEntries(xml: string): CompetitorPost[] {
  const posts: CompetitorPost[] = [];
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? [];
  for (const block of blocks) {
    const title = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    if (!title) continue;
    const linkHref = block.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1];
    const linkText = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1];
    const date =
      block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ??
      block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i)?.[1] ??
      block.match(/<dc:date[^>]*>([\s\S]*?)<\/dc:date>/i)?.[1];
    const parsed = date ? new Date(cleanText(date)) : null;
    posts.push({
      title: cleanText(title).slice(0, 200),
      url: cleanText(linkHref ?? linkText ?? "").slice(0, 500),
      publishedAt: parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : null,
    });
  }
  posts.sort((a, b) => {
    if (a.publishedAt && b.publishedAt) return b.publishedAt.localeCompare(a.publishedAt);
    if (a.publishedAt) return -1;
    if (b.publishedAt) return 1;
    return 0;
  });
  return posts.slice(0, MAX_POSTS);
}

function topWords(texts: string[]): { word: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const text of texts) {
    for (const raw of text.toLowerCase().split(/[^a-z0-9']+/)) {
      const word = raw.replace(/^'+|'+$/g, "");
      if (word.length < 4 || STOP_WORDS.has(word) || /^\d+$/.test(word)) continue;
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_TOP_WORDS);
}

/**
 * Reads any public site with the same steps: home page, sitemap, feed.
 * The own-site comparison uses it too, so both sides are measured the same way.
 */
export async function readPublicSite(homeUrl: string): Promise<CompetitorSnapshot> {
  const home = new URL(homeUrl);
  const notes: string[] = [
    "Public page data only. Follower counts, likes and reach are not available without the network's own API.",
  ];
  const snapshot: CompetitorSnapshot = {
    fetchedAt: new Date().toISOString(),
    homeUrl: home.toString(),
    title: "",
    description: "",
    feedUrl: null,
    sitemapUrl: null,
    sitemapPageCount: null,
    newestPosts: [],
    topTitleWords: [],
    hashtags: [],
    phrases: [],
    notes,
  };

  const page = await fetchPublic(home, "text/html,application/xhtml+xml");
  if (!page.ok) {
    snapshot.error = page.error;
    return snapshot;
  }

  snapshot.homeUrl = page.url;
  snapshot.title =
    cleanText(page.body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").slice(0, 200);
  snapshot.description = metaContent(page.body, ["description", "og:description"]).slice(0, 400);

  const origin = new URL(page.url).origin;

  let sitemapEntriesFound: SitemapEntry[] = [];
  for (const path of ["/sitemap.xml", "/sitemap_index.xml"]) {
    const sitemap = await readSitemap(new URL(path, origin));
    if (sitemap) {
      snapshot.sitemapUrl = new URL(path, origin).toString();
      snapshot.sitemapPageCount = sitemap.pageCount;
      sitemapEntriesFound = sitemap.entries;
      notes.push(
        sitemap.files > 1
          ? `Sitemap listed ${sitemap.pageCount} page addresses across ${sitemap.files} sitemap files.`
          : `Sitemap listed ${sitemap.pageCount} page address${sitemap.pageCount === 1 ? "" : "es"}.`,
      );
      break;
    }
  }

  for (const path of ["/feed", "/rss", "/rss.xml", "/feed.xml", "/atom.xml", "/blog/feed"]) {
    const feed = await fetchPublic(
      new URL(path, origin),
      "application/rss+xml,application/atom+xml,application/xml,text/xml",
    );
    if (feed.ok && /<(rss|feed)\b/i.test(feed.body)) {
      const posts = feedEntries(feed.body);
      snapshot.feedUrl = new URL(path, origin).toString();
      snapshot.newestPosts = posts;
      snapshot.newestKind = "post";
      notes.push(
        posts.length === 0
          ? "The feed was found but held no readable entries."
          : `Newest ${posts.length} entr${posts.length === 1 ? "y" : "ies"} came from the feed.`,
      );
      break;
    }
  }

  if (!snapshot.feedUrl) {
    // No feed, but the sitemap still names the pages they publish. Use those, and say where they came from.
    const content = sitemapEntriesFound.filter((entry) => POST_PATH.test(new URL(entry.url).pathname));
    const dated = content
      .filter((entry) => entry.lastmod && !Number.isNaN(new Date(entry.lastmod).getTime()))
      .sort((left, right) => (right.lastmod ?? "").localeCompare(left.lastmod ?? ""));
    const anyDated = sitemapEntriesFound
      .filter((entry) => entry.lastmod && !Number.isNaN(new Date(entry.lastmod).getTime()))
      .sort((left, right) => (right.lastmod ?? "").localeCompare(left.lastmod ?? ""));
    const picked =
      dated.length > 0
        ? dated
        : content.length > 0
          ? content.slice(-MAX_POSTS).reverse()
          : anyDated;
    snapshot.newestPosts = picked.slice(0, MAX_POSTS).map((entry) => {
      const when = entry.lastmod ? new Date(entry.lastmod) : null;
      return {
        title: titleFromSlug(entry.url),
        url: entry.url,
        publishedAt: when && !Number.isNaN(when.getTime()) ? when.toISOString() : null,
      };
    });
    snapshot.newestKind = "page";
    if (snapshot.newestPosts.length > 0) {
      notes.push(
        dated.length > 0
          ? "The site has no feed, so titles come from its page addresses and dates from its sitemap."
          : "The site has no feed, so these are the last pages its sitemap lists, without dates.",
      );
    } else {
      notes.push("No RSS or Atom feed answered, so there are no post titles or dates to show.");
    }
  }

  snapshot.topTitleWords = topWords([
    snapshot.title,
    snapshot.description,
    ...snapshot.newestPosts.map((post) => post.title),
  ]);

  snapshot.hashtags = hashtagsIn([
    readableText(page.body),
    ...snapshot.newestPosts.map((post) => post.title),
  ]);
  snapshot.phrases = topPhrases([
    snapshot.title,
    ...headingsIn(page.body),
    ...snapshot.newestPosts.map((post) => post.title),
  ]);
  if (snapshot.hashtags.length === 0) {
    notes.push("No hashtags on the public pages.");
  }

  return snapshot;
}

/** Reads one rival's public pages and stores an honest snapshot. Never invents a metric. */
export async function checkCompetitor(accountId: string, id: string): Promise<CompetitorOutcome> {
  ensureTable();
  const row = one<Row>(
    "SELECT id, name, url, workspace_id, snapshot_json, last_checked_at, created_at FROM competitors WHERE id = ? AND account_id = ?",
    [id, accountId],
  );
  if (!row) return { ok: false, error: "That competitor no longer exists." };

  const snapshot = await readPublicSite(row.url);
  if (snapshot.error) {
    execute(
      "UPDATE competitors SET snapshot_json = ?, last_checked_at = ? WHERE id = ? AND account_id = ?",
      [JSON.stringify(snapshot), new Date().toISOString(), id, accountId],
    );
    return { ok: false, error: snapshot.error };
  }

  execute(
    "UPDATE competitors SET snapshot_json = ?, last_checked_at = ? WHERE id = ? AND account_id = ?",
    [JSON.stringify(snapshot), snapshot.fetchedAt, id, accountId],
  );

  const saved = one<Row>(
    "SELECT id, name, url, workspace_id, snapshot_json, last_checked_at, created_at FROM competitors WHERE id = ?",
    [id],
  );
  return {
    ok: true,
    message: `Read ${row.name}: ${snapshot.sitemapPageCount ?? 0} sitemap addresses, ${
      snapshot.newestPosts.length
    } ${snapshot.newestKind === "post" ? "feed entries" : "listed pages"}.`,
    competitor: saved ? toCompetitor(saved) : undefined,
  };
}

export async function addCompetitor(
  accountId: string,
  input: { name: string; url: string; workspaceId?: string | null },
): Promise<CompetitorOutcome> {
  ensureTable();
  const name = input.name.trim().slice(0, 80);
  if (!name) return { ok: false, error: "Add the competitor's name." };

  const normalized = normalizeWebsite(input.url);
  if (!normalized.ok) return { ok: false, error: normalized.error };
  const url = normalized.url.toString();

  const existing = one<{ id: string }>(
    "SELECT id FROM competitors WHERE account_id = ? AND url = ?",
    [accountId, url],
  );
  if (existing) return { ok: false, error: "That address is already on the list." };

  const workspaceId = input.workspaceId ?? null;
  if (workspaceId) {
    const owned = one<{ id: string }>("SELECT id FROM workspaces WHERE id = ? AND account_id = ?", [
      workspaceId,
      accountId,
    ]);
    if (!owned) return { ok: false, error: "That workspace does not belong to this account." };
  }

  const id = newId("cmp");
  execute(
    "INSERT INTO competitors (id, account_id, workspace_id, name, url, snapshot_json, last_checked_at, created_at) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)",
    [id, accountId, workspaceId, name, url, new Date().toISOString()],
  );

  const checked = await checkCompetitor(accountId, id);
  if (!checked.ok) {
    return { ok: true, message: `${name} was added. The first read failed: ${checked.error}` };
  }
  return { ok: true, message: checked.message, competitor: checked.competitor };
}

export type OwnSite = { url: string; snapshot: CompetitorSnapshot };

/**
 * Reads the owner's own site with the same steps as a rival, so the comparison is fair.
 * The address comes from the saved brand profile unless the caller names one.
 */
export async function readOwnSite(
  accountId: string,
  website?: string,
): Promise<{ ok: true; own: OwnSite } | { ok: false; error: string }> {
  const profile = one<{ website: string; name: string }>(
    "SELECT website, name FROM brand_profiles WHERE account_id = ?",
    [accountId],
  );
  const target = (website ?? "").trim() || profile?.website || "";
  if (!target) return { ok: false, error: "Save your website in Studio first, then compare." };

  const normalized = normalizeWebsite(target);
  if (!normalized.ok) return { ok: false, error: normalized.error };
  const snapshot = await readPublicSite(normalized.url.toString());
  if (snapshot.error) return { ok: false, error: snapshot.error };
  return { ok: true, own: { url: snapshot.homeUrl, snapshot } };
}

export function removeCompetitor(accountId: string, id: string): CompetitorOutcome {
  ensureTable();
  const removed = execute("DELETE FROM competitors WHERE id = ? AND account_id = ?", [id, accountId]);
  if (removed === 0) return { ok: false, error: "That competitor no longer exists." };
  return { ok: true, message: "Competitor removed." };
}
