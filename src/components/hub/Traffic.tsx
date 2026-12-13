"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, MousePointerClick, RefreshCw, Trash2, Users } from "lucide-react";
import type { SiteSummary, Workspace } from "@/lib/types";
import { Panel, SectionHead } from "./ui";

type Reply = { ok: boolean; error?: string; summary?: SiteSummary; message?: string };

function seconds(value: number): string {
  if (!value) return "0s";
  const minutes = Math.floor(value / 60);
  const rest = value % 60;
  return minutes ? `${minutes}m ${rest}s` : `${rest}s`;
}

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function placeLabel(place: string, kind: string): string {
  if (kind === "country" && place.length === 2) return countryName(place);
  if (kind === "zone") return place.replace(/_/g, " ");
  return "Unknown";
}

function when(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function Traffic({
  workspaces,
  appFilter,
}: {
  workspaces: Workspace[];
  appFilter: string;
}) {
  const [picked, setPicked] = useState(workspaces[0]?.id ?? "");
  const workspaceId = appFilter !== "all" ? appFilter : picked;
  const [days, setDays] = useState(30);
  const [nonce, setNonce] = useState(0);
  const [summary, setSummary] = useState<SiteSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [yt, setYt] = useState<{
    ok: boolean;
    error?: string;
    channel?: string;
    note?: string;
    fetchedAt?: string;
    videos?: { id: string; title: string; publishedAt: string; views: number; likes: number; comments: number; url: string }[];
  } | null>(null);
  const [ytBusy, setYtBusy] = useState(false);

  async function loadYouTube() {
    setYtBusy(true);
    try {
      const response = await fetch("/api/social/results", { cache: "no-store" });
      setYt((await response.json()) as typeof yt);
    } catch {
      setYt({ ok: false, error: "Could not reach YouTube from this server." });
    } finally {
      setYtBusy(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!workspaceId) return;
      try {
        const response = await fetch(
          `/api/site?workspace=${encodeURIComponent(workspaceId)}&days=${days}`,
          { cache: "no-store" },
        );
        const reply = (await response.json().catch(() => ({ ok: false, error: "Bad response." }))) as Reply;
        if (cancelled) return;
        if (!reply.ok || !reply.summary) {
          setError(reply.error ?? "Could not load visitors.");
          setSummary(null);
        } else {
          setSummary(reply.summary);
          setError("");
        }
      } catch {
        if (!cancelled) setError("The request failed. Check your connection and try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, days, nonce]);

  function reload() {
    setLoading(true);
    setNonce((value) => value + 1);
  }

  async function copySnippet() {
    if (!summary) return;
    try {
      await navigator.clipboard.writeText(summary.snippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Your browser blocked the clipboard. Select the snippet and copy it by hand.");
    }
  }

  async function clearData() {
    if (!summary) return;
    const yes = window.confirm(
      `Delete every collected visit for this workspace? The tracking key stays. This cannot be undone.`,
    );
    if (!yes) return;
    setBusy(true);
    try {
      const response = await fetch("/api/site", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "site.clear", workspaceId }),
      });
      const reply = (await response.json().catch(() => ({ ok: false }))) as Reply;
      if (!reply.ok) {
        setError(reply.error ?? "Could not delete the visits.");
      } else {
        reload();
      }
    } catch {
      setError("The request failed. Nothing was deleted.");
    } finally {
      setBusy(false);
    }
  }

  const workspace = workspaces.find((item) => item.id === workspaceId);
  const totals = summary?.totals;
  const maxVisitors = Math.max(1, ...(summary?.daily.map((day) => day.visitors) ?? [1]));

  return (
    <div className="space-y-4">
      <SectionHead
        eyebrow="Visitors"
        title="Traffic"
        note="Your own site sends each visit to this app. No other tool, no cookie, no IP address kept."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={workspaceId}
              onChange={(event) => {
                setPicked(event.target.value);
                setLoading(true);
              }}
              className="hub-select rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-[#d7e8df] outline-none"
              aria-label="Site"
            >
              {workspaces.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <div className="flex rounded-full border border-white/10 bg-white/[0.03] p-0.5">
              {[7, 30, 90].map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setDays(value);
                    setLoading(true);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] transition ${
                    days === value ? "bg-emerald-400/15 text-emerald-200" : "text-[#8fa79c] hover:text-white"
                  }`}
                >
                  {value}d
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => reload()}
              className="grid h-8 w-8 place-items-center rounded-full border border-white/10 text-[#a9c2b5] transition hover:text-white"
              aria-label="Refresh visitors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        }
      />

      {error ? (
        <p className="rounded-xl border border-rose-400/25 bg-rose-400/[0.06] px-3 py-2 text-[11px] text-rose-200">
          {error}
        </p>
      ) : null}

      {!summary ? (
        <Panel className="p-4">
          <p className="text-[11px] text-[#7d968b]">
            {loading ? "Loading visitors…" : "No workspace selected."}
          </p>
        </Panel>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Panel className="p-3.5">
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">Live · 30 min</p>
              <p className="mt-1 flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold text-white">{summary.live.visitors}</span>
                <span className="text-[11px] text-[#7d968b]">
                  visitors · {summary.live.pageviews} view{summary.live.pageviews === 1 ? "" : "s"}
                </span>
              </p>
            </Panel>
            <Panel className="p-3.5">
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">Visitors</p>
              <p className="mt-1 flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold text-white">{totals?.visitors ?? 0}</span>
                <span className="text-[11px] text-[#7d968b]">{summary.days} days</span>
              </p>
            </Panel>
            <Panel className="p-3.5">
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">Page views</p>
              <p className="mt-1 flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold text-white">{totals?.pageviews ?? 0}</span>
                <span className="text-[11px] text-[#7d968b]">
                  {totals && totals.visitors ? (totals.pageviews / totals.visitors).toFixed(1) : "0"} per visitor
                </span>
              </p>
            </Panel>
            <Panel className="p-3.5">
              <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">Time on site</p>
              <p className="mt-1 flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold text-white">{seconds(totals?.avgSeconds ?? 0)}</span>
                <span className="text-[11px] text-[#7d968b]">average visit</span>
              </p>
            </Panel>
          </div>

          <Panel className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">Visitors each day</h2>
                <p className="mt-0.5 text-[11px] text-[#7d968b]">
                  {workspace?.name ?? "Workspace"}
                  {summary.domain ? ` · ${summary.domain}` : ""}
                  {summary.lastEventAt ? ` · last visit ${when(summary.lastEventAt)}` : ""}
                </p>
              </div>
              <span className="text-[11px] text-[#8fa79c]">
                {totals?.sessions ?? 0} sessions · {totals?.clicks ?? 0} clicks ·{" "}
                {totals?.returningVisitors ?? 0} came back
              </span>
            </div>
            <div className="mt-3 flex h-24 items-end gap-1 border-b border-white/[0.06]">
              {summary.daily.map((day) => (
                <span
                  key={day.date}
                  title={`${day.date} · ${day.visitors} visitors · ${day.pageviews} views`}
                  className={`flex-1 rounded-sm ${day.visitors ? "bg-emerald-400/60 hover:bg-emerald-300" : ""}`}
                  style={{ height: day.visitors ? `${Math.max(4, (day.visitors / maxVisitors) * 100)}%` : "0" }}
                />
              ))}
            </div>
            <div className="mt-1 flex justify-between font-mono text-[9px] text-[#5f7a6d]">
              <span>{summary.daily[0]?.date}</span>
              <span>{summary.daily[summary.daily.length - 1]?.date}</span>
            </div>

          </Panel>

          <div className="grid gap-3 lg:grid-cols-2">
            <Panel className="p-4">
              <h2 className="text-sm font-semibold text-white">Where people spend time</h2>
              {summary.pages.length === 0 ? (
                <p className="mt-3 text-[11px] leading-4 text-[#7d968b]">
                  No page views yet. The first visit appears here after the snippet is on the site.
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {summary.pages.map((page) => (
                    <li key={page.path} className="flex items-center gap-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11px] text-[#d7e8df]">
                          {page.title || page.path}
                        </span>
                        <span className="block truncate font-mono text-[9px] text-[#5f7a6d]">{page.path}</span>
                      </span>
                      <span className="w-10 text-right text-[11px] text-[#c7dbd1]">{page.views}</span>
                      <span className="w-16 text-right text-[10px] text-[#7d968b]">
                        {page.avgSeconds ? `${seconds(page.avgSeconds)} avg` : "—"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel className="p-4">
              <h2 className="text-sm font-semibold text-white">Where they came from</h2>
              {summary.sources.length === 0 ? (
                <p className="mt-3 text-[11px] leading-4 text-[#7d968b]">No visits yet.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {summary.sources.map((entry) => (
                    <li key={entry.source} className="flex items-center gap-2">
                      <span className="w-24 shrink-0 truncate text-[11px] text-[#d7e8df]">{entry.source}</span>
                      <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                        <span
                          className="absolute inset-y-0 left-0 rounded-full bg-emerald-400/70"
                          style={{
                            width: `${Math.max(
                              3,
                              (entry.visitors / Math.max(1, summary.sources[0]?.visitors ?? 1)) * 100,
                            )}%`,
                          }}
                        />
                      </span>
                      <span className="w-6 text-right text-[10px] text-[#8fa79c]">{entry.visitors}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <div className="grid gap-3 lg:grid-cols-3">
            <Panel className="p-4">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <Users className="h-3.5 w-3.5 text-emerald-300/80" /> Where they are
              </h2>
              {summary.places.length === 0 ? (
                <p className="mt-3 text-[11px] text-[#7d968b]">No visits yet.</p>
              ) : (
                <>
                  <ul className="mt-3 space-y-1.5">
                    {summary.places.map((entry) => (
                      <li key={`${entry.kind}-${entry.place}`} className="flex items-center justify-between text-[11px]">
                        <span className="truncate text-[#d7e8df]">{placeLabel(entry.place, entry.kind)}</span>
                        <span className="ml-2 text-[10px] text-[#8fa79c]">{entry.visitors}</span>
                      </li>
                    ))}
                  </ul>
                  {summary.places.some((entry) => entry.kind === "zone") ? (
                    <p className="mt-2 text-[10px] leading-4 text-[#5f7a6d]">
                      The place is estimated from the visitor&apos;s browser time zone. The country shows when the
                      host passes one.
                    </p>
                  ) : null}
                </>
              )}
            </Panel>

            <Panel className="p-4">
              <h2 className="text-sm font-semibold text-white">Device</h2>
              {summary.devices.length === 0 ? (
                <p className="mt-3 text-[11px] text-[#7d968b]">No visits yet.</p>
              ) : (
                <ul className="mt-3 space-y-1.5">
                  {summary.devices.map((entry) => (
                    <li key={entry.device} className="flex items-center justify-between text-[11px]">
                      <span className="text-[#d7e8df]">{entry.device}</span>
                      <span className="text-[10px] text-[#8fa79c]">{entry.visitors}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel className="p-4">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <MousePointerClick className="h-3.5 w-3.5 text-emerald-300/80" /> What they click
              </h2>
              {summary.clicks.length === 0 ? (
                <p className="mt-3 text-[11px] text-[#7d968b]">No clicks yet.</p>
              ) : (
                <ul className="mt-3 space-y-1.5">
                  {summary.clicks.map((entry) => (
                    <li key={entry.label} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate text-[#d7e8df]">{entry.label}</span>
                      <span className="text-[10px] text-[#8fa79c]">{entry.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          {summary.recent.length > 0 ? (
            <Panel className="p-4">
              <h2 className="text-sm font-semibold text-white">Latest visits</h2>
              <ul className="mt-2 divide-y divide-white/[0.05]">
                {summary.recent.map((visit, index) => (
                  <li key={`${visit.at}-${index}`} className="flex flex-wrap items-center gap-x-2 py-1.5 text-[11px]">
                    <span className="min-w-0 flex-1 truncate text-[#d7e8df]">{visit.title || visit.path}</span>
                    <span className="font-mono text-[9px] text-[#5f7a6d]">{visit.source}</span>
                    <span className="font-mono text-[9px] text-[#5f7a6d]">{visit.place}</span>
                    <span className="font-mono text-[9px] text-[#5f7a6d]">{visit.device}</span>
                    <span className="font-mono text-[9px] text-[#5f7a6d]">{when(visit.at)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <Panel className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">Best time to post</h2>
                <p className="mt-0.5 max-w-2xl text-[11px] leading-4 text-[#7d968b]">
                  Counted from your own visits. A time needs 10 page views on 3 different days.
                </p>
              </div>
            </div>
            {summary.bestTimes && summary.bestTimes.length > 0 ? (
              <ul className="mt-3 flex flex-wrap gap-2">
                {summary.bestTimes.map((slot) => (
                  <li
                    key={slot.label}
                    className="rounded-lg border border-emerald-300/25 bg-emerald-400/[0.08] px-2.5 py-1.5 text-[11px] text-emerald-100"
                  >
                    {slot.label} · {slot.pageviews} views on {slot.days} days
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-[#c7dbd1]">
                {summary.bestTimeNote ?? "No visits yet. Best time appears after real visits arrive."}
              </p>
            )}
            {summary.bestTimeNote && summary.bestTimes && summary.bestTimes.length > 0 ? (
              <p className="mt-2 text-[10px] text-[#5f7a6d]">{summary.bestTimeNote}</p>
            ) : null}
          </Panel>

          <Panel className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">YouTube results</h2>
                <p className="mt-0.5 max-w-2xl text-[11px] leading-4 text-[#7d968b]">
                  Views, likes and comments that YouTube reports for your connected channel.
                  Nothing is stored or estimated.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadYouTube()}
                disabled={ytBusy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[10px] font-semibold text-[#d7e8df] transition hover:border-emerald-300/30 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${ytBusy ? "animate-spin" : ""}`} />
                {ytBusy ? "Reading…" : "Read results"}
              </button>
            </div>
            {yt === null ? (
              <p className="mt-2 text-sm text-[#c7dbd1]">
                Not read yet. Press Read results to ask YouTube for the numbers.
              </p>
            ) : !yt.ok ? (
              <p className="mt-2 text-sm text-amber-100/90">{yt.error}</p>
            ) : (yt.videos ?? []).length === 0 ? (
              <p className="mt-2 text-sm text-[#c7dbd1]">{yt.note ?? "No uploads on this channel yet."}</p>
            ) : (
              <ul className="mt-3 space-y-1.5">
                {(yt.videos ?? []).map((video) => (
                  <li
                    key={video.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.07] px-2.5 py-2 text-[11px] text-[#c7dbd1]"
                  >
                    <a href={video.url} target="_blank" rel="noreferrer" className="truncate hover:text-white">
                      {video.title || video.id}
                    </a>
                    <span className="font-mono text-[10px] text-[#8fa79c]">
                      {video.views} views · {video.likes} likes · {video.comments} comments
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {yt?.ok && yt.fetchedAt ? (
              <p className="mt-2 text-[10px] text-[#5f7a6d]">
                {yt.channel ? `${yt.channel} · ` : ""}read {when(yt.fetchedAt)}
              </p>
            ) : null}
          </Panel>

          <Panel className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">Put this on your site</h2>
                <p className="mt-0.5 max-w-2xl text-[11px] leading-4 text-[#7d968b]">
                  Paste this line before <code className="font-mono text-[#c7dbd1]">&lt;/head&gt;</code> on{" "}
                  {summary.domain || "your site"}. In Lovable, open <code className="font-mono text-[#c7dbd1]">index.html</code>{" "}
                  and add it. The app starts to store visits as soon as the page loads once.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void copySnippet()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300/25 bg-emerald-400/[0.08] px-2.5 py-1.5 text-[10px] font-semibold text-emerald-200 transition hover:bg-emerald-400/15"
                >
                  {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied ? "Copied" : "Copy snippet"}
                </button>
                <a
                  href={`/api/site?workspace=${encodeURIComponent(workspaceId)}&format=csv`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[10px] text-[#d7e8df] transition hover:border-emerald-300/30"
                >
                  <Download className="h-3 w-3" /> CSV
                </a>
                <button
                  type="button"
                  onClick={() => void clearData()}
                  disabled={busy}
                  aria-label="Delete collected visits"
                  className="grid h-7 w-7 place-items-center rounded-lg border border-white/10 text-[#8fa79c] transition hover:border-rose-300/30 hover:text-rose-200 disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-xl border border-white/[0.07] bg-black/40 p-3 font-mono text-[10px] leading-5 text-[#c7dbd1]">
              {summary.snippet}
            </pre>
            <p className="mt-2 text-[10px] leading-4 text-[#5f7a6d]">
              {summary.receiving
                ? "This workspace is receiving visits."
                : "Waiting for the first visit. Nothing is stored until the snippet is live."}{" "}
              No cookie, no IP address, no personal data. The key identifies the site, not the visitor.
            </p>
          </Panel>
        </>
      )}
    </div>
  );
}
