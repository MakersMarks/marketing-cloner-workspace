"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Globe, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Panel } from "./ui";

type SnapshotPost = { title: string; url: string; publishedAt: string | null };

type Snapshot = {
  fetchedAt: string;
  homeUrl: string;
  title: string;
  description: string;
  feedUrl: string | null;
  sitemapUrl: string | null;
  sitemapPageCount: number | null;
  newestPosts: SnapshotPost[];
  newestKind?: "post" | "page";
  topTitleWords: { word: string; count: number }[];
  hashtags?: string[];
  phrases?: { phrase: string; count: number }[];
  notes: string[];
  error?: string;
};

type Competitor = {
  id: string;
  name: string;
  url: string;
  workspaceId: string | null;
  createdAt: string;
  lastCheckedAt: string | null;
  snapshot: Snapshot | null;
};

type OwnSite = { url: string; snapshot: Snapshot };

type ApiReply = {
  ok: boolean;
  error?: string;
  message?: string;
  items?: Competitor[];
  own?: OwnSite;
};

async function call(body: Record<string, unknown>): Promise<ApiReply> {
  const response = await fetch("/api/competitors", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({ ok: false, error: "Bad response." }))) as ApiReply;
  return data;
}

function newestDate(snapshot: Snapshot): string | null {
  const dates = snapshot.newestPosts
    .map((post) => post.publishedAt)
    .filter((value): value is string => Boolean(value))
    .sort();
  return dates.length ? dates[dates.length - 1] : null;
}

function daysApart(later: string, earlier: string): number {
  const gap = new Date(later).getTime() - new Date(earlier).getTime();
  return Math.max(0, Math.round(gap / 86_400_000));
}

/** Statements built only from the saved snapshots. Every line names the site it came from. */
function gaps(own: OwnSite, rivals: Competitor[]): { tone: "gap" | "lead"; text: string }[] {
  const lines: { tone: "gap" | "lead"; text: string }[] = [];
  const read = rivals.filter((item) => item.snapshot && !item.snapshot.error);
  if (read.length === 0) return lines;

  const ownPages = own.snapshot.sitemapPageCount;
  const theirPages = read
    .map((item) => ({ name: item.name, pages: item.snapshot?.sitemapPageCount ?? 0 }))
    .sort((left, right) => right.pages - left.pages);
  const top = theirPages[0];
  if (top && top.pages > (ownPages ?? 0)) {
    lines.push({
      tone: "gap",
      text: `${top.name} lists ${top.pages} page addresses; your sitemap lists ${
        ownPages === null ? "none" : ownPages
      }.`,
    });
  } else if (top && ownPages !== null && ownPages > top.pages) {
    lines.push({
      tone: "lead",
      text: `Your sitemap lists ${ownPages} pages; ${top.name} lists ${top.pages}.`,
    });
  }

  const ownNewest = newestDate(own.snapshot);
  for (const item of read) {
    const snapshot = item.snapshot;
    if (!snapshot) continue;
    const newer = newestDate(snapshot);
    if (!newer) continue;
    if (!ownNewest) {
      lines.push({
        tone: "gap",
        text: `${item.name} shows a dated page (${newer.slice(0, 10)}); your site shows no dated page in its sitemap or feed.`,
      });
      break;
    }
    if (newer > ownNewest && daysApart(newer, ownNewest) >= 1) {
      lines.push({
        tone: "gap",
        text: `${item.name} published a page ${daysApart(newer, ownNewest)} day${
          daysApart(newer, ownNewest) === 1 ? "" : "s"
        } after your newest one.`,
      });
      break;
    }
  }

  const ownWords = new Set(own.snapshot.topTitleWords.map((entry) => entry.word));
  const missing: { word: string; name: string }[] = [];
  for (const item of read) {
    for (const entry of item.snapshot?.topTitleWords ?? []) {
      if (!ownWords.has(entry.word) && !missing.some((found) => found.word === entry.word)) {
        missing.push({ word: entry.word, name: item.name });
      }
    }
  }
  if (missing.length > 0) {
    lines.push({
      tone: "gap",
      text: `Words in their headlines and not yours: ${missing
        .slice(0, 4)
        .map((entry) => `${entry.word} (${entry.name})`)
        .join(", ")}.`,
    });
  }

  const ownTags = own.snapshot.hashtags ?? [];
  const tagSites = read.filter((item) => (item.snapshot?.hashtags?.length ?? 0) > 0);
  if (ownTags.length === 0 && tagSites.length > 0) {
    const first = tagSites[0];
    const tags = (first.snapshot?.hashtags ?? [])
      .slice(0, 3)
      .map((tag) => `#${tag}`)
      .join(", ");
    lines.push({
      tone: "gap",
      text: `${first.name} prints hashtags on its pages (${tags}); your pages print none.`,
    });
  } else if (ownTags.length > 0 && tagSites.length === 0) {
    lines.push({
      tone: "lead",
      text: `Your pages print ${ownTags.length} hashtag${
        ownTags.length === 1 ? "" : "s"
      }; no rival page that was read prints one.`,
    });
  }

  const ownPhrases = new Set((own.snapshot.phrases ?? []).map((entry) => entry.phrase));
  const repeated: { phrase: string; name: string }[] = [];
  for (const item of read) {
    for (const entry of item.snapshot?.phrases ?? []) {
      if (!ownPhrases.has(entry.phrase) && !repeated.some((found) => found.phrase === entry.phrase)) {
        repeated.push({ phrase: entry.phrase, name: item.name });
      }
    }
  }
  if (repeated.length > 0) {
    lines.push({
      tone: "gap",
      text: `Phrases they repeat and your titles never use: ${repeated
        .slice(0, 3)
        .map((entry) => `“${entry.phrase}” (${entry.name})`)
        .join(", ")}.`,
    });
  }

  return lines;
}

/** What one site prints in its own titles and headings. Empty means empty, never filled in. */
function PublishChips({
  name,
  snapshot,
  you,
}: {
  name: string;
  snapshot: Snapshot;
  you?: boolean;
}) {
  const tags = snapshot.hashtags ?? [];
  const phrases = snapshot.phrases ?? [];
  return (
    <div className="rounded-lg border border-white/[0.06] bg-black/20 p-2.5">
      <p
        className={`font-mono text-[9px] uppercase tracking-wider ${
          you ? "text-emerald-300/80" : "text-[#5f7a6d]"
        }`}
      >
        {name} · hashtags and repeated phrases
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {tags.length > 0 ? (
          tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-[#c7dbd1]"
            >
              #{tag}
            </span>
          ))
        ) : (
          <span className="text-[10px] text-[#5f7a6d]">No hashtags on the public pages.</span>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {phrases.length > 0 ? (
          phrases.map((entry) => (
            <span
              key={entry.phrase}
              className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-[#c7dbd1]"
            >
              {entry.phrase} <span className="text-[#5f7a6d]">{entry.count}</span>
            </span>
          ))
        ) : (
          <span className="text-[10px] text-[#5f7a6d]">
            No phrase repeats in its titles or headings.
          </span>
        )}
      </div>
    </div>
  );
}

function when(value: string | null): string {
  if (!value) return "never checked";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "never checked";
  return date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function Competitors({ workspaceId }: { workspaceId?: string }) {
  const [items, setItems] = useState<Competitor[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [own, setOwn] = useState<OwnSite | null>(null);

  const apply = useCallback((reply: ApiReply) => {
    if (reply.items) setItems(reply.items);
    if (reply.own) setOwn(reply.own);
    if (reply.ok) {
      setError("");
      setMessage(reply.message ?? "");
    } else {
      setError(reply.error ?? "That did not work.");
      setMessage("");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const reply = await call({ type: "competitor.list" });
      if (cancelled) return;
      if (reply.items) setItems(reply.items);
      if (!reply.ok) setError(reply.error ?? "Could not load competitors.");
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function run(key: string, body: Record<string, unknown>) {
    setBusy(key);
    try {
      apply(await call(body));
    } catch {
      setError("The request failed. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || !url.trim()) {
      setError("Add the competitor name and website address.");
      return;
    }
    await run("add", { type: "competitor.add", name, url, workspaceId });
    setName("");
    setUrl("");
  }

  return (
    <Panel className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-[#c7dbd1]">
            <Globe className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-white">Competitors</h2>
            <p className="mt-0.5 max-w-xl text-[11px] leading-4 text-[#7d968b]">
              Reads public web pages only. No follower or like counts.
            </p>
          </div>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void run("own", { type: "competitor.own" })}
          disabled={busy === "own"}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[10px] font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${busy === "own" ? "animate-spin" : ""}`} />
          {busy === "own" ? "Reading your site…" : "Compare with my site"}
        </button>
        {own ? (
          <span className="font-mono text-[9px] text-[#5f7a6d]">yours: {own.snapshot.homeUrl}</span>
        ) : null}
      </div>

      <form className="mt-3 flex flex-wrap gap-2" onSubmit={(event) => void add(event)}>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Competitor name"
          className="min-w-[9rem] flex-1 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-[#5f7a6d] focus:border-emerald-300/40 focus:outline-none"
        />
        <input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="theirwebsite.com"
          className="min-w-[11rem] flex-[2] rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-[#5f7a6d] focus:border-emerald-300/40 focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy === "add"}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/25 bg-emerald-400/[0.08] px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-400/15 disabled:opacity-50"
        >
          {busy === "add" ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
          {busy === "add" ? "Reading…" : "Add competitor"}
        </button>
      </form>

      {error ? (
        <p className="mt-2 rounded-lg border border-rose-400/25 bg-rose-400/[0.06] px-3 py-2 text-[11px] text-rose-200">
          {error}
        </p>
      ) : null}
      {message && !error ? (
        <p className="mt-2 text-[11px] text-[#8fa79c]">{message}</p>
      ) : null}

      {own ? (
        <div className="mt-4 rounded-xl border border-white/[0.07] bg-black/20 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-white">Where we stand</p>
            <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
              same reading method on both sides
            </p>
          </div>
          <table className="mt-2 w-full text-left">
            <thead>
              <tr className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                <th className="pb-1 font-normal">Site</th>
                <th className="pb-1 text-right font-normal">Pages</th>
                <th className="pb-1 text-right font-normal">Newest page</th>
                <th className="pb-1 text-right font-normal">Feed</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-white/[0.05] text-[11px] text-emerald-200">
                <td className="py-1">You</td>
                <td className="text-right">{own.snapshot.sitemapPageCount ?? "none"}</td>
                <td className="text-right">{newestDate(own.snapshot)?.slice(0, 10) ?? "—"}</td>
                <td className="text-right">{own.snapshot.feedUrl ? "yes" : "no"}</td>
              </tr>
              {items.map((item) =>
                item.snapshot && !item.snapshot.error ? (
                  <tr key={item.id} className="border-t border-white/[0.05] text-[11px] text-[#c7dbd1]">
                    <td className="py-1">{item.name}</td>
                    <td className="text-right">{item.snapshot.sitemapPageCount ?? "none"}</td>
                    <td className="text-right">{newestDate(item.snapshot)?.slice(0, 10) ?? "—"}</td>
                    <td className="text-right">{item.snapshot.feedUrl ? "yes" : "no"}</td>
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <PublishChips name="You" snapshot={own.snapshot} you />
            {items.map((item) =>
              item.snapshot && !item.snapshot.error ? (
                <PublishChips key={item.id} name={item.name} snapshot={item.snapshot} />
              ) : null,
            )}
          </div>
          {gaps(own, items).length > 0 ? (
            <ul className="mt-2 space-y-1">
              {gaps(own, items).map((line) => (
                <li
                  key={line.text}
                  className={`text-[11px] leading-4 ${line.tone === "gap" ? "text-amber-200/90" : "text-emerald-200/90"}`}
                >
                  {line.tone === "gap" ? "Gap · " : "You lead · "}
                  {line.text}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[11px] text-[#7d968b]">No gap to report from these public pages.</p>
          )}
          <p className="mt-2 text-[10px] leading-4 text-[#5f7a6d]">
            Page counts, dates and headline words only. Their traffic is private, so this app cannot
            show it, and it does not estimate it.
          </p>
        </div>
      ) : null}

      {loading ? (
        <p className="mt-4 text-[11px] text-[#7d968b]">Loading competitors…</p>
      ) : items.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-white/10 px-3 py-4 text-[11px] leading-4 text-[#7d968b]">
          No competitors yet. Add a rival website and the app reads its home page, sitemap and
          feed. It cannot read Instagram or Facebook follower numbers without those network APIs.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map((item) => {
            const snapshot = item.snapshot;
            const checking = busy === item.id;
            return (
              <li key={item.id} className="rounded-xl border border-white/[0.07] bg-black/20 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">{item.name}</p>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] text-[#7d968b] hover:text-emerald-200"
                    >
                      {item.url}
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void run(item.id, { type: "competitor.check", id: item.id })}
                      disabled={checking}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[10px] font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${checking ? "animate-spin" : ""}`} />
                      {checking ? "Reading…" : "Check now"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void run(`remove-${item.id}`, { type: "competitor.remove", id: item.id })}
                      disabled={busy === `remove-${item.id}`}
                      aria-label={`Remove ${item.name}`}
                      className="grid h-7 w-7 place-items-center rounded-lg border border-white/10 text-[#8fa79c] transition hover:border-rose-300/30 hover:text-rose-200 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <p className="mt-2 font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                  last read {when(item.lastCheckedAt)}
                </p>

                {!snapshot ? (
                  <p className="mt-2 text-[11px] text-[#7d968b]">
                    Not read yet. Press Check now.
                  </p>
                ) : snapshot.error ? (
                  <p className="mt-2 rounded-lg border border-amber-300/25 bg-amber-400/[0.06] px-2.5 py-2 text-[11px] text-amber-200">
                    The last read failed: {snapshot.error}
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {snapshot.title ? (
                      <p className="text-[11px] leading-4 text-[#c7dbd1]">
                        <span className="text-[#7d968b]">Page title: </span>
                        {snapshot.title}
                      </p>
                    ) : null}
                    {snapshot.description ? (
                      <p className="text-[11px] leading-4 text-[#8fa79c]">{snapshot.description}</p>
                    ) : null}
                    <p className="text-[11px] text-[#8fa79c]">
                      <span className="text-[#7d968b]">Sitemap: </span>
                      {snapshot.sitemapPageCount === null
                        ? "no sitemap found"
                        : `${snapshot.sitemapPageCount} addresses`}
                      <span className="mx-1.5 text-[#3d5347]">·</span>
                      <span className="text-[#7d968b]">Feed: </span>
                      {snapshot.feedUrl ? "found" : "not found"}
                    </p>
                    {snapshot.newestPosts.length > 0 ? (
                      <div>
                        <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                          {snapshot.newestKind === "page" ? "Newest pages" : "Newest posts"}
                        </p>
                        <ul className="mt-1 space-y-1">
                          {snapshot.newestPosts.map((post) => (
                            <li key={`${post.url}-${post.title}`} className="text-[11px] leading-4">
                              {post.url ? (
                                <a
                                  href={post.url}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  className="text-[#c7dbd1] hover:text-emerald-200"
                                >
                                  {post.title}
                                </a>
                              ) : (
                                <span className="text-[#c7dbd1]">{post.title}</span>
                              )}
                              {post.publishedAt ? (
                                <span className="ml-1.5 font-mono text-[9px] text-[#5f7a6d]">
                                  {post.publishedAt.slice(0, 10)}
                                </span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {snapshot.topTitleWords.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                          Their words
                        </span>
                        {snapshot.topTitleWords.map((entry) => (
                          <span
                            key={entry.word}
                            className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-[#c7dbd1]"
                          >
                            {entry.word} <span className="text-[#5f7a6d]">{entry.count}</span>
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {snapshot.notes.length > 0 ? (
                      <ul className="space-y-0.5">
                        {snapshot.notes.map((note) => (
                          <li key={note} className="text-[10px] leading-4 text-[#5f7a6d]">
                            {note}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
