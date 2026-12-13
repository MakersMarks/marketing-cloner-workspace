"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AtSign,
  BriefcaseBusiness,
  Camera,
  RefreshCw,
  SquarePlay,
  Users,
} from "lucide-react";
import { Panel, SectionHead } from "./ui";

type PlatformKey = "facebook" | "instagram" | "linkedin" | "x" | "youtube";

type ResultMetric = { label: string; value: number };

type ResultPost = {
  id: string;
  text: string;
  createdAt: string;
  url: string;
  likes: number;
  comments: number;
  shares?: number;
  views?: number;
};

type PlatformResult = {
  platform: PlatformKey;
  label: string;
  ok: boolean;
  account?: string;
  error?: string;
  metrics?: ResultMetric[];
  posts?: ResultPost[];
  note?: string;
};

type Payload = { results: PlatformResult[]; fetchedAt: string };

const ICONS: Record<PlatformKey, typeof Users> = {
  facebook: Users,
  instagram: Camera,
  linkedin: BriefcaseBusiness,
  x: AtSign,
  youtube: SquarePlay,
};

function count(value: number): string {
  return value.toLocaleString("en-US");
}

function day(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function when(value: string): string {
  if (!value) return "Not reported";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not reported";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function ResultCard({ result }: { result: PlatformResult }) {
  const Icon = ICONS[result.platform];
  const posts = result.posts ?? [];
  const metrics = result.metrics ?? [];
  const showShares = posts.some((post) => post.shares !== undefined);
  const showViews = posts.some((post) => post.views !== undefined);

  return (
    <Panel className="overflow-hidden">
      <div className="flex items-start gap-3 border-b border-white/[0.06] px-4 py-3.5">
        <span
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl border ${
            result.ok
              ? "border-emerald-300/25 bg-emerald-400/[0.08] text-emerald-300"
              : "border-white/10 bg-white/[0.03] text-[#7d968b]"
          }`}
        >
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-white">{result.label}</h2>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-wider ${
                result.ok
                  ? "bg-emerald-400/10 text-emerald-200"
                  : "bg-amber-400/10 text-amber-200"
              }`}
            >
              {result.ok ? "live" : "no read"}
            </span>
          </div>
          <p className="truncate text-[11px] text-[#7d968b]">
            {result.account
              ? `Connected as ${result.account}`
              : !result.ok && /not connected/i.test(result.error ?? "")
                ? "No connected account"
                : result.ok
                  ? "Connected account"
                  : "Connected, but the read failed"}
          </p>
        </div>
      </div>

      {result.ok ? (
        <div className="space-y-4 p-4">
          {metrics.length > 0 ? (
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {metrics.map((metric) => (
                <div
                  key={metric.label}
                  className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2"
                >
                  <dd className="font-mono text-base font-semibold text-white">
                    {count(metric.value)}
                  </dd>
                  <dt className="mt-0.5 text-[10px] leading-4 text-[#7d968b]">{metric.label}</dt>
                </div>
              ))}
            </dl>
          ) : null}

          {posts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-xs text-[#8fa79c]">
              This platform reports no posts for the account yet.
            </p>
          ) : (
            <div className="hub-scroll overflow-x-auto">
              <table className="hub-table w-full min-w-[520px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] font-mono text-[9px] uppercase tracking-[0.14em] text-[#5f7a6d]">
                    <th className="px-2 py-2 font-medium">Post</th>
                    <th className="px-2 py-2 font-medium">When</th>
                    <th className="px-2 py-2 text-right font-medium">Likes</th>
                    <th className="px-2 py-2 text-right font-medium">Comments</th>
                    {showShares ? (
                      <th className="px-2 py-2 text-right font-medium">Shares</th>
                    ) : null}
                    {showViews ? (
                      <th className="px-2 py-2 text-right font-medium">Views</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {posts.map((post) => (
                    <tr key={`${result.platform}-${post.id}`}>
                      <td className="max-w-[280px] px-2 py-2.5">
                        {post.url ? (
                          <a
                            href={post.url}
                            target="_blank"
                            rel="noreferrer"
                            className="line-clamp-2 text-[12px] leading-4 text-[#d7e8df] underline decoration-white/20 underline-offset-2 transition hover:text-white hover:decoration-emerald-300/60"
                          >
                            {post.text}
                          </a>
                        ) : (
                          <span className="line-clamp-2 text-[12px] leading-4 text-[#d7e8df]">
                            {post.text}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-[11px] text-[#8fa79c]">
                        {day(post.createdAt) || "Not reported"}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono text-[11px] text-white">
                        {count(post.likes)}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono text-[11px] text-white">
                        {count(post.comments)}
                      </td>
                      {showShares ? (
                        <td className="px-2 py-2.5 text-right font-mono text-[11px] text-white">
                          {post.shares === undefined ? "—" : count(post.shares)}
                        </td>
                      ) : null}
                      {showViews ? (
                        <td className="px-2 py-2.5 text-right font-mono text-[11px] text-white">
                          {post.views === undefined ? "—" : count(post.views)}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {result.note ? (
            <p className="text-[10px] leading-4 text-[#5f7a6d]">{result.note}</p>
          ) : null}
        </div>
      ) : (
        <div className="p-4">
          <p className="rounded-xl border border-amber-300/20 bg-amber-400/[0.06] px-3 py-2.5 text-[11px] leading-5 text-amber-100/90">
            {result.error ?? "These numbers could not be read."}
          </p>
        </div>
      )}
    </Panel>
  );
}

export function Results() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/social/insights", { cache: "no-store" });
      const reply = (await response.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        error?: string;
        results?: PlatformResult[];
        fetchedAt?: string;
      };
      if (!response.ok || !reply.ok || !reply.results) {
        setError(reply.error ?? "Could not read the platforms just now.");
      } else {
        setPayload({ results: reply.results, fetchedAt: reply.fetchedAt ?? "" });
        setError("");
      }
    } catch {
      setError("The request failed. Check your connection and try again.");
    } finally {
      setBusy(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Start after the first paint so the effect never sets state during render.
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const results = payload?.results ?? [];
  const live = results.filter((result) => result.ok).length;
  const posts = results.reduce((sum, result) => sum + (result.posts?.length ?? 0), 0);

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="Results layer"
        title="What the platforms report."
        note="Read live from each connected account just now. Nothing is stored and nothing is estimated. A platform that refuses the read shows the reason instead of a number."
        action={
          <button
            type="button"
            onClick={() => void load()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
            {busy ? "Reading…" : "Refresh"}
          </button>
        }
      />

      {payload ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#5f7a6d]">
          <span className="text-[#a9c2b5]">
            {live} of {results.length} platforms read
          </span>
          <span>{posts} posts shown</span>
          <span>Read {when(payload.fetchedAt)}</span>
        </div>
      ) : null}

      {error ? (
        <Panel className="p-4">
          <p className="text-[11px] leading-5 text-amber-100/90">{error}</p>
        </Panel>
      ) : null}

      {loading ? (
        <Panel className="p-6">
          <p className="text-xs text-[#8fa79c]">Reading each connected platform…</p>
        </Panel>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {results.map((result) => (
            <ResultCard key={result.platform} result={result} />
          ))}
        </div>
      )}

      {!loading && results.length === 0 && !error ? (
        <Panel className="p-6">
          <p className="text-xs text-[#8fa79c]">
            No platform returned a read. Connect a channel in Social, then refresh this page.
          </p>
        </Panel>
      ) : null}
    </div>
  );
}
