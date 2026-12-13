import { createHash, randomBytes } from "node:crypto";
import { all, execute, one } from "./db";

/**
 * First-party visitors for a site the owner runs. The page loads a small script, the script
 * sends pageviews, clicks and time on page to this server, and this server stores them.
 *
 * Nothing is guessed. An empty table means no visits, and the UI says so. No IP address is
 * stored. The visitor id is a random number the browser keeps, and the database holds only a
 * hash of it.
 */

const MAX_BODY = 8_000;
const MAX_ROWS = 60_000;

let ensured = false;

function ensureTable(): void {
  if (ensured) return;
  execute(`
    CREATE TABLE IF NOT EXISTS site_tracking (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      key TEXT NOT NULL UNIQUE,
      domain TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(workspace_id)
    )
  `);
  execute(`
    CREATE TABLE IF NOT EXISTS site_events (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      path TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      referrer TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'direct',
      visitor TEXT NOT NULL,
      session TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT '',
      zone TEXT NOT NULL DEFAULT '',
      device TEXT NOT NULL DEFAULT '',
      seconds INTEGER NOT NULL DEFAULT 0,
      label TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `);
  try {
    execute(
      "CREATE INDEX IF NOT EXISTS idx_site_events_workspace ON site_events(workspace_id, created_at)",
    );
  } catch {
    // An index only speeds reads. It never blocks a visit.
  }
  ensured = true;
}

export type SiteTracking = {
  workspaceId: string;
  domain: string;
  key: string;
  createdAt: string;
};

type SiteRow = {
  id: string;
  account_id: string;
  workspace_id: string;
  key: string;
  domain: string;
  created_at: string;
};

function siteRow(accountId: string, workspaceId: string): SiteRow {
  ensureTable();
  const existing = one<SiteRow>(
    "SELECT id, account_id, workspace_id, key, domain, created_at FROM site_tracking WHERE account_id = ? AND workspace_id = ?",
    [accountId, workspaceId],
  );
  if (existing) return existing;

  const brand = one<{ website: string }>(
    "SELECT website FROM brand_profiles WHERE account_id = ?",
    [accountId],
  );
  let domain = "";
  if (brand?.website) {
    try {
      domain = new URL(brand.website).hostname.replace(/^www\./, "");
    } catch {
      domain = "";
    }
  }
  const row: SiteRow = {
    id: `st_${randomBytes(9).toString("hex")}`,
    account_id: accountId,
    workspace_id: workspaceId,
    key: `sk_${randomBytes(16).toString("hex")}`,
    domain,
    created_at: new Date().toISOString(),
  };
  execute(
    "INSERT INTO site_tracking (id, account_id, workspace_id, key, domain, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [row.id, row.account_id, row.workspace_id, row.key, row.domain, row.created_at],
  );
  return row;
}

/** The workspace must belong to this account before its tracking key is handed out. */
export function siteFor(
  accountId: string,
  workspaceId: string,
): { ok: true; site: SiteTracking } | { ok: false; error: string } {
  const workspace = one<{ id: string; name: string }>(
    "SELECT id, name FROM workspaces WHERE id = ? AND account_id = ?",
    [workspaceId, accountId],
  );
  if (!workspace) return { ok: false, error: "That workspace does not belong to this account." };
  const row = siteRow(accountId, workspaceId);
  return {
    ok: true,
    site: { workspaceId: row.workspace_id, domain: row.domain, key: row.key, createdAt: row.created_at },
  };
}

export function siteDomain(accountId: string, workspaceId: string): string {
  const site = siteFor(accountId, workspaceId);
  return site.ok ? site.site.domain : "";
}

/* ------------------------------------------------------------------ collection */

const SEARCH_HOSTS: [string, string][] = [
  ["google.", "Google"],
  ["bing.", "Bing"],
  ["duckduckgo.", "DuckDuckGo"],
  ["ecosia.", "Ecosia"],
  ["search.brave.", "Brave Search"],
  ["yahoo.", "Yahoo"],
];
const SOCIAL_HOSTS: [string, string][] = [
  ["linkedin.", "LinkedIn"],
  ["lnkd.in", "LinkedIn"],
  ["t.co", "X"],
  ["twitter.", "X"],
  ["x.com", "X"],
  ["facebook.", "Facebook"],
  ["instagram.", "Instagram"],
  ["reddit.", "Reddit"],
  ["news.ycombinator.", "Hacker News"],
  ["producthunt.", "Product Hunt"],
  ["youtube.", "YouTube"],
  ["tiktok.", "TikTok"],
  ["pinterest.", "Pinterest"],
];

/** Names the place a visit came from, using the referrer the browser sent. */
export function sourceFrom(referrer: string, siteHost: string): string {
  if (!referrer) return "direct";
  let host = "";
  try {
    host = new URL(referrer).hostname.replace(/^www\./, "");
  } catch {
    return "direct";
  }
  if (!host) return "direct";
  if (siteHost && (host === siteHost || host.endsWith(`.${siteHost}`))) return "internal";
  for (const [needle, name] of SEARCH_HOSTS) if (host.includes(needle)) return name;
  for (const [needle, name] of SOCIAL_HOSTS) if (host.includes(needle)) return name;
  return host;
}

function deviceFrom(width: number): string {
  if (width >= 1024) return "Desktop";
  if (width >= 600) return "Tablet";
  if (width > 0) return "Phone";
  return "Unknown";
}

const BOT = /(bot|crawler|spider|crawl|headless|preview|curl|wget|python-requests)/i;

function cleanPath(value: string): string {
  let path = value.slice(0, 300);
  try {
    if (/^https?:/i.test(path)) path = new URL(path).pathname;
  } catch {
    path = "/";
  }
  if (!path.startsWith("/")) path = `/${path}`;
  return path.split("?")[0].split("#")[0] || "/";
}

const buckets = new Map<string, { count: number; reset: number }>();

function rateLimited(key: string): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.reset < now) {
    buckets.set(key, { count: 1, reset: now + 60_000 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > 600;
}

export type CollectOutcome = { ok: true } | { ok: false; error: string };

function textOf(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 32);
}

/**
 * Stores one visit event. The body is JSON sent as text/plain so a browser sends it without a
 * preflight request.
 */
export async function collectEvent(
  request: Request,
  body: string,
): Promise<CollectOutcome> {
  ensureTable();
  if (body.length > MAX_BODY) return { ok: false, error: "Event too large." };

  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(body);
    payload = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return { ok: false, error: "Invalid event." };
  }

  const key = textOf(payload.key, 80);
  if (!/^sk_[a-f0-9]{16,64}$/.test(key)) return { ok: false, error: "Unknown site key." };
  if (rateLimited(key)) return { ok: false, error: "Rate limit exceeded." };

  const site = one<SiteRow>(
    "SELECT id, account_id, workspace_id, key, domain, created_at FROM site_tracking WHERE key = ?",
    [key],
  );
  if (!site) return { ok: false, error: "Unknown site key." };

  const userAgent = request.headers.get("user-agent") ?? "";
  if (BOT.test(userAgent)) return { ok: true };

  const kind = textOf(payload.kind, 20);
  if (!["pageview", "click", "leave", "custom"].includes(kind)) {
    return { ok: false, error: "Unknown event kind." };
  }

  const visitorRaw = textOf(payload.visitor, 80);
  const sessionRaw = textOf(payload.session, 80);
  if (!visitorRaw || !sessionRaw) return { ok: false, error: "Missing visitor id." };

  const referrer = textOf(payload.referrer, 500);
  const header =
    request.headers.get("cf-ipcountry") ??
    request.headers.get("x-vercel-ip-country") ??
    request.headers.get("x-geo-country") ??
    "";
  const country = /^[a-z]{2}$/i.test(header) ? header.toUpperCase() : "";
  const seconds = Math.max(0, Math.min(86_400, Math.round(Number(payload.seconds) || 0)));
  const width = Math.max(0, Math.min(10_000, Math.round(Number(payload.width) || 0)));

  execute(
    `INSERT INTO site_events
      (id, account_id, workspace_id, kind, path, title, referrer, source, visitor, session,
       country, zone, device, seconds, label, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      `se_${randomBytes(10).toString("hex")}`,
      site.account_id,
      site.workspace_id,
      kind,
      cleanPath(textOf(payload.path, 300)),
      textOf(payload.title, 200),
      referrer,
      sourceFrom(referrer, site.domain || new URL(request.url).hostname),
      hash(visitorRaw),
      hash(sessionRaw),
      country,
      textOf(payload.zone, 64),
      deviceFrom(width),
      seconds,
      textOf(payload.label, 160),
      new Date().toISOString(),
    ],
  );
  return { ok: true };
}

/* ------------------------------------------------------------------ summary */

export type SiteSummary = {
  workspaceId: string;
  domain: string;
  key: string;
  scriptUrl: string;
  snippet: string;
  days: number;
  receiving: boolean;
  lastEventAt: string | null;
  totals: {
    visitors: number;
    pageviews: number;
    sessions: number;
    returningVisitors: number;
    clicks: number;
    avgSeconds: number;
  };
  live: { visitors: number; pageviews: number; windowMinutes: number };
  daily: { date: string; visitors: number; pageviews: number }[];
  pages: { path: string; title: string; views: number; visitors: number; avgSeconds: number }[];
  bestTimes: { label: string; pageviews: number; days: number }[];
  bestTimeNote: string;
  sources: { source: string; visitors: number }[];
  places: { place: string; kind: "country" | "zone" | "unknown"; visitors: number }[];
  devices: { device: string; visitors: number }[];
  clicks: { label: string; count: number }[];
  recent: {
    path: string;
    title: string;
    source: string;
    place: string;
    device: string;
    kind: string;
    at: string;
  }[];
};

type EventRow = {
  kind: string;
  path: string;
  title: string;
  source: string;
  visitor: string;
  session: string;
  country: string;
  zone: string;
  device: string;
  seconds: number;
  label: string;
  created_at: string;
};

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * The hours that already bring visits. A slot only counts when it holds at least 10 page views
 * on at least 3 different days, so a single busy hour cannot look like a pattern.
 * Times use the visitor's own time zone when the browser sent one, else UTC, and the label says so.
 */
function bestTimeSlots(rows: EventRow[]): {
  slots: { label: string; pageviews: number; days: number }[];
  note: string;
} {
  const counts = new Map<string, { pageviews: number; days: Set<string>; weekday: number; hour: number; utc: boolean }>();
  let timezoneShown: string | null = null;
  for (const row of rows) {
    if (row.kind !== "pageview") continue;
    const when = new Date(row.created_at);
    if (Number.isNaN(when.getTime())) continue;
    let weekday = when.getUTCDay();
    let hour = when.getUTCHours();
    let utc = true;
    if (row.zone) {
      try {
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: row.zone,
          weekday: "short",
          hour: "numeric",
          hour12: false,
        }).formatToParts(when);
        const name = parts.find((part) => part.type === "weekday")?.value ?? "";
        const found = WEEKDAY_NAMES.findIndex((day) => day.startsWith(name));
        const hourValue = Number(parts.find((part) => part.type === "hour")?.value ?? NaN);
        if (found >= 0 && Number.isFinite(hourValue)) {
          weekday = found;
          hour = hourValue % 24;
          utc = false;
          timezoneShown = row.zone;
        }
      } catch {
        // An unknown zone falls back to UTC for this event.
      }
    }
    const key = `${weekday}-${hour}`;
    const entry = counts.get(key) ?? { pageviews: 0, days: new Set<string>(), weekday, hour, utc };
    entry.pageviews += 1;
    entry.days.add(row.created_at.slice(0, 10));
    counts.set(key, entry);
  }

  const usable = [...counts.values()]
    .filter((entry) => entry.pageviews >= 10 && entry.days.size >= 3)
    .sort((left, right) => right.pageviews - left.pageviews)
    .slice(0, 3);

  if (usable.length === 0) {
    const pageviews = rows.filter((row) => row.kind === "pageview").length;
    return {
      slots: [],
      note:
        pageviews === 0
          ? "No visits yet. Best time appears after real visits arrive."
          : `${pageviews} page view${pageviews === 1 ? "" : "s"} so far. A time needs 10 views on 3 different days.`,
    };
  }

  return {
    slots: usable.map((entry) => ({
      label: `${WEEKDAY_NAMES[entry.weekday]} ${String(entry.hour).padStart(2, "0")}:00`,
      pageviews: entry.pageviews,
      days: entry.days.size,
    })),
    note: timezoneShown
      ? `Local time of your visitors (${timezoneShown}).`
      : "UTC. Your visitors' browsers sent no time zone.",
  };
}

export function siteSummary(
  accountId: string,
  workspaceId: string,
  days: number,
  origin: string,
): SiteSummary | { error: string } {
  const found = siteFor(accountId, workspaceId);
  if (!found.ok) return { error: found.error };
  const site = found.site;

  const window = Math.min(365, Math.max(1, Math.round(days)));
  const since = new Date(Date.now() - window * 86_400_000).toISOString();
  const rows = all<EventRow>(
    `SELECT kind, path, title, source, visitor, session, country, zone, device, seconds, label, created_at
     FROM site_events WHERE workspace_id = ? AND created_at >= ?
     ORDER BY created_at DESC LIMIT ${MAX_ROWS}`,
    [workspaceId, since],
  );

  const visitors = new Set<string>();
  const sessions = new Set<string>();
  const sessionsPerVisitor = new Map<string, Set<string>>();
  const pages = new Map<string, { views: number; visitors: Set<string>; title: string }>();
  const sources = new Map<string, Set<string>>();
  const places = new Map<string, Set<string>>();
  const devices = new Map<string, Set<string>>();
  const clicks = new Map<string, number>();
  const leaveSeconds = new Map<string, { total: number; count: number }>();
  const pageviewsByDay = new Map<string, number>();
  const visitorsByDay = new Map<string, Set<string>>();

  let pageviews = 0;
  let clickCount = 0;

  for (const row of rows) {
    if (row.kind === "pageview") {
      pageviews += 1;
      visitors.add(row.visitor);
      sessions.add(row.session);
      if (!sessionsPerVisitor.has(row.visitor)) sessionsPerVisitor.set(row.visitor, new Set());
      sessionsPerVisitor.get(row.visitor)?.add(row.session);

      const page = pages.get(row.path) ?? {
        views: 0,
        visitors: new Set<string>(),
        title: "",
      };
      page.views += 1;
      page.visitors.add(row.visitor);
      if (row.title) page.title = row.title;
      pages.set(row.path, page);

      const source = row.source || "direct";
      if (!sources.has(source)) sources.set(source, new Set());
      sources.get(source)?.add(row.visitor);

      const place = row.country ? `country:${row.country}` : row.zone ? `zone:${row.zone}` : "unknown:";
      if (!places.has(place)) places.set(place, new Set());
      places.get(place)?.add(row.visitor);

      const device = row.device || "Unknown";
      if (!devices.has(device)) devices.set(device, new Set());
      devices.get(device)?.add(row.visitor);

      const day = dayKey(row.created_at);
      pageviewsByDay.set(day, (pageviewsByDay.get(day) ?? 0) + 1);
      if (!visitorsByDay.has(day)) visitorsByDay.set(day, new Set());
      visitorsByDay.get(day)?.add(row.visitor);
    } else if (row.kind === "leave") {
      if (row.seconds > 0) {
        const entry = leaveSeconds.get(row.path) ?? { total: 0, count: 0 };
        entry.total += row.seconds;
        entry.count += 1;
        leaveSeconds.set(row.path, entry);
      }
    } else if (row.kind === "click") {
      clickCount += 1;
      const label = row.label || row.path;
      clicks.set(label, (clicks.get(label) ?? 0) + 1);
    }
  }

  const totalSeconds = rows
    .filter((row) => row.kind === "leave" && row.seconds > 0)
    .reduce((sum, row) => sum + row.seconds, 0);
  const sessionsWithTime = new Set(
    rows.filter((row) => row.kind === "leave" && row.seconds > 0).map((row) => row.session),
  ).size;

  const returningVisitors = [...sessionsPerVisitor.values()].filter((set) => set.size > 1).length;

  const daily: SiteSummary["daily"] = [];
  for (let offset = window - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
    daily.push({
      date,
      visitors: visitorsByDay.get(date)?.size ?? 0,
      pageviews: pageviewsByDay.get(date) ?? 0,
    });
  }

  const liveSince = Date.now() - 30 * 60_000;
  const liveRows = rows.filter((row) => new Date(row.created_at).getTime() >= liveSince);
  const live = {
    visitors: new Set(liveRows.filter((row) => row.kind === "pageview").map((row) => row.visitor)).size,
    pageviews: liveRows.filter((row) => row.kind === "pageview").length,
    windowMinutes: 30,
  };

  const pageList = [...pages.entries()]
    .map(([path, page]) => ({
      path,
      title: page.title,
      views: page.views,
      visitors: page.visitors.size,
      avgSeconds: leaveSeconds.has(path)
        ? Math.round(
            (leaveSeconds.get(path)?.total ?? 0) / Math.max(1, leaveSeconds.get(path)?.count ?? 1),
          )
        : 0,
    }))
    .sort((left, right) => right.views - left.views)
    .slice(0, 12);

  const placeList = [...places.entries()]
    .map(([tag, set]) => {
      const [kind, value] = tag.split(":");
      return {
        place: value || "Unknown",
        kind: (kind === "country" ? "country" : kind === "zone" ? "zone" : "unknown") as
          | "country"
          | "zone"
          | "unknown",
        visitors: set.size,
      };
    })
    .sort((left, right) => right.visitors - left.visitors)
    .slice(0, 12);

  const bestTimes = bestTimeSlots(rows);
  const scriptUrl = `${origin.replace(/\/$/, "")}/track.js`;
  const snippet = `<script async src="${scriptUrl}" data-key="${site.key}"></script>`;

  const summary: SiteSummary = {
    workspaceId,
    domain: site.domain,
    key: site.key,
    scriptUrl,
    snippet,
    days: window,
    receiving: rows.length > 0,
    lastEventAt: rows[0]?.created_at ?? null,
    totals: {
      visitors: visitors.size,
      pageviews,
      sessions: sessions.size,
      returningVisitors,
      clicks: clickCount,
      avgSeconds: sessionsWithTime ? Math.round(totalSeconds / sessionsWithTime) : 0,
    },
    live,
    daily,
    pages: pageList,
    bestTimes: bestTimes.slots,
    bestTimeNote: bestTimes.note,
    sources: [...sources.entries()]
      .map(([source, set]) => ({ source, visitors: set.size }))
      .sort((left, right) => right.visitors - left.visitors)
      .slice(0, 10),
    places: placeList,
    devices: [...devices.entries()]
      .map(([device, set]) => ({ device, visitors: set.size }))
      .sort((left, right) => right.visitors - left.visitors),
    clicks: [...clicks.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((left, right) => right.count - left.count)
      .slice(0, 10),
    recent: rows
      .filter((row) => row.kind === "pageview")
      .slice(0, 10)
      .map((row) => ({
        path: row.path,
        title: row.title,
        source: row.source || "direct",
        place: row.country || row.zone || "Unknown",
        device: row.device,
        kind: row.kind,
        at: row.created_at,
      })),
  };
  return summary;
}

/** Every stored event as CSV, so the owner can keep the data after this app stops. */
export function siteCsv(accountId: string, workspaceId: string): string {
  const found = siteFor(accountId, workspaceId);
  if (!found.ok) return "";
  const rows = all<EventRow>(
    `SELECT kind, path, title, source, visitor, session, country, zone, device, seconds, label, created_at
     FROM site_events WHERE workspace_id = ? ORDER BY created_at ASC LIMIT ${MAX_ROWS}`,
    [workspaceId],
  );
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = [
    "created_at,kind,path,title,source,country,zone,device,seconds,label,visitor,session",
    ...rows.map((row) =>
      [
        row.created_at,
        row.kind,
        row.path,
        row.title,
        row.source,
        row.country,
        row.zone,
        row.device,
        String(row.seconds),
        row.label,
        row.visitor,
        row.session,
      ]
        .map(escape)
        .join(","),
    ),
  ];
  return lines.join("\n");
}

export function clearSiteEvents(accountId: string, workspaceId: string): number {
  const found = siteFor(accountId, workspaceId);
  if (!found.ok) return 0;
  return execute(
    "DELETE FROM site_events WHERE account_id = ? AND workspace_id = ?",
    [accountId, workspaceId],
  );
}
