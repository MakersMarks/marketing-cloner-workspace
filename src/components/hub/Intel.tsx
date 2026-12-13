"use client";

import { useEffect, useState } from "react";
import {
  Brain,
  CalendarRange,
  ExternalLink,
  RefreshCw,
  Sparkles,
  Swords,
  TrendingUp,
} from "lucide-react";
import { Panel, SectionHead } from "./ui";

type IntelItem = {
  id: string;
  topic: string;
  source: string;
  title: string;
  url: string;
  publishedAt: string;
  summary: string;
  createdAt: string;
};

type CompetitorFact = {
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

type PositioningRow = {
  name: string;
  audience: string;
  offer: string;
  claims: string;
  tone: string;
  stronger: string;
  win: string;
  action: string;
};

type Positioning = {
  difference: string;
  competitors: PositioningRow[];
  provider: string;
  createdAt: string;
};

type PlanPost = { platform: string; hook: string; angle: string; why: string };
type PlanTarget = { topic: string; why: string };

type Plan = {
  pillars: string[];
  posts: PlanPost[];
  targets: PlanTarget[];
  stop: string;
  provider: string;
  createdAt: string;
};

type IntelState = {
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

type Reply = { ok: boolean; error?: string; message?: string; state?: IntelState };

function when(value: string | null | undefined): string {
  if (!value) return "time not reported";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "time not reported";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function age(value: string | null | undefined): string {
  if (!value) return "";
  const stamp = Date.parse(value);
  if (Number.isNaN(stamp)) return "";
  const days = Math.floor((Date.now() - stamp) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "1 day old";
  return `${days} days old`;
}

export function Intel() {
  const [state, setState] = useState<IntelState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/intel", { cache: "no-store" });
        const reply = (await response.json().catch(() => ({ ok: false, error: "Bad response." }))) as Reply;
        if (cancelled) return;
        if (!reply.ok || !reply.state) {
          setError(reply.error ?? "Could not read the market data.");
        } else {
          setState(reply.state);
          setError("");
        }
      } catch {
        if (!cancelled) setError("Could not reach the server.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function act(type: "refresh" | "analyse" | "plan") {
    setBusy(type);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/intel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type }),
      });
      const reply = (await response.json().catch(() => ({ ok: false, error: "Bad response." }))) as Reply;
      if (!response.ok || !reply.ok) {
        setError(reply.error ?? "That did not work. Nothing changed.");
        if (reply.state) setState(reply.state);
        return;
      }
      if (reply.state) setState(reply.state);
      setNotice(reply.message ?? "Saved.");
    } catch {
      setError("Network error. Nothing changed.");
    } finally {
      setBusy(null);
    }
  }

  const brand = state?.brand ?? null;
  const items = state?.items ?? [];
  const competitors = state?.competitors ?? [];
  const positioning = state?.positioning ?? null;
  const plan = state?.plan ?? null;

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="Market layer"
        title="What the market says, and what to do next."
        note="Reads public sector headlines, compares your business with the rivals you added, then writes a plan for the week. Facts come from the web or your own database. A missing key or rival shows as a reason, not a guess."
        action={
          <span
            className={`rounded-full border px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wider ${
              state?.aiReady
                ? "border-emerald-300/25 bg-emerald-400/10 text-emerald-200"
                : "border-amber-300/25 bg-amber-400/10 text-amber-200"
            }`}
          >
            {state?.aiReady ? "AI ready" : "No AI key"}
          </span>
        }
      />

      {error ? (
        <Panel className="p-4">
          <p className="text-[11px] leading-5 text-rose-200">{error}</p>
        </Panel>
      ) : null}
      {notice ? (
        <Panel className="p-4">
          <p className="text-[11px] leading-5 text-emerald-200">{notice}</p>
        </Panel>
      ) : null}

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <TrendingUp className="h-4 w-4 text-emerald-300" />
              What the sector talks about
            </h2>
            <p className="mt-0.5 text-[11px] text-[#7d968b]">
              {brand
                ? `Google News searches built from ${brand.keywords.slice(0, 3).join(", ") || brand.name}.`
                : "Add a brand to aim the search."}
              {state?.refreshedAt ? ` Last read ${when(state.refreshedAt)}.` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void act("refresh")}
            disabled={busy !== null || !brand}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy === "refresh" ? "animate-spin" : ""}`} />
            {busy === "refresh" ? "Reading" : "Refresh headlines"}
          </button>
        </div>

        {loading ? (
          <p className="px-4 py-6 text-xs text-[#8fa79c]">Reading stored headlines…</p>
        ) : !brand ? (
          <div className="px-4 py-6">
            <p className="text-xs text-[#8fa79c]">
              No brand yet. Analyse your own site in Studio → Brand. The sector search needs your
              keywords.
            </p>
          </div>
        ) : items.length === 0 ? (
          <div className="px-4 py-6">
            <p className="text-xs text-[#8fa79c]">
              No sector headlines stored yet. Press “Refresh headlines” to read Google News now.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {items.slice(0, 12).map((item) => (
              <li key={item.id} className="px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-w-0 items-start gap-2 text-[12px] font-medium leading-5 text-[#e5f1ea] transition hover:text-emerald-200"
                  >
                    <span className="line-clamp-2">{item.title}</span>
                    <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-[#5f7a6d]" />
                  </a>
                  <span className="shrink-0 font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                    {item.publishedAt ? age(item.publishedAt) : "undated"}
                  </span>
                </div>
                <p className="mt-1 text-[10px] text-[#7d968b]">
                  {item.source}
                  {item.topic ? ` · searched “${item.topic}”` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Swords className="h-4 w-4 text-emerald-300" />
              You against the competition
            </h2>
            <p className="mt-0.5 text-[11px] text-[#7d968b]">
              Facts below come from each rival&apos;s own public site. The comparison needs the model.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void act("analyse")}
            disabled={busy !== null || competitors.length === 0}
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-50"
          >
            <Brain className={`h-3.5 w-3.5 ${busy === "analyse" ? "animate-pulse" : ""}`} />
            {busy === "analyse" ? "Comparing" : "Compare now"}
          </button>
        </div>

        {competitors.length === 0 ? (
          <div className="px-4 py-6">
            <p className="text-xs text-[#8fa79c]">
              No competitors yet. Add a rival in Social → Competitors. Nothing is assumed here.
            </p>
          </div>
        ) : (
          <div className="border-b border-white/[0.06] px-4 py-3">
            <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
              {competitors.length} rival{competitors.length === 1 ? "" : "s"} on record
            </p>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {competitors.map((competitor) => (
                <li
                  key={competitor.id}
                  className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5"
                >
                  <a
                    href={competitor.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[12px] font-medium text-white transition hover:text-emerald-200"
                  >
                    {competitor.name}
                  </a>
                  <p className="mt-1 text-[10px] leading-4 text-[#7d968b]">
                    {competitor.pageCount === null
                      ? "Page count not read"
                      : `${competitor.pageCount} pages in its sitemap`}
                    {competitor.newestPageAt ? ` · newest dated page ${competitor.newestPageAt.slice(0, 10)}` : ""}
                  </p>
                  {competitor.topWords.length > 0 ? (
                    <p className="mt-1 text-[10px] leading-4 text-[#5f7a6d]">
                      Headline words: {competitor.topWords.join(", ")}
                    </p>
                  ) : null}
                  {competitor.error ? (
                    <p className="mt-1 text-[10px] leading-4 text-amber-200/80">{competitor.error}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="px-4 py-4">
          {positioning ? (
            <div className="space-y-4">
              {positioning.difference ? (
                <p className="rounded-xl border border-emerald-300/20 bg-emerald-400/[0.06] px-3 py-2.5 text-[12px] leading-5 text-emerald-100">
                  {positioning.difference}
                </p>
              ) : null}
              <div className="grid gap-3 xl:grid-cols-2">
                {positioning.competitors.map((row) => (
                  <div
                    key={row.name}
                    className="rounded-xl border border-white/[0.07] bg-[#070b09] px-3.5 py-3"
                  >
                    <p className="text-[12px] font-semibold text-white">{row.name}</p>
                    <dl className="mt-2 space-y-1.5 text-[10px] leading-4">
                      {[
                        ["Audience", row.audience],
                        ["Offer", row.offer],
                        ["Claims", row.claims],
                        ["Stronger at", row.stronger],
                        ["Your opening", row.win],
                        ["Do this week", row.action],
                      ].map(([label, value]) =>
                        value ? (
                          <div key={label} className="flex gap-2">
                            <dt className="w-24 shrink-0 font-mono uppercase tracking-wider text-[#5f7a6d]">
                              {label}
                            </dt>
                            <dd className="min-w-0 flex-1 text-[#c7dbd1]">{value}</dd>
                          </div>
                        ) : null,
                      )}
                    </dl>
                  </div>
                ))}
              </div>
              <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                {positioning.provider} · {when(positioning.createdAt)}
              </p>
            </div>
          ) : competitors.length === 0 ? (
            <p className="text-xs text-[#8fa79c]">Add a rival first. The comparison has nothing to read.</p>
          ) : (
            <p className="text-xs text-[#8fa79c]">
              No comparison yet. {state?.aiReady ? "Press “Compare now”." : "Add GROQ_API_KEY to use the model."}
            </p>
          )}
        </div>
      </Panel>

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <CalendarRange className="h-4 w-4 text-emerald-300" />
              Next week&apos;s plan
            </h2>
            <p className="mt-0.5 text-[11px] text-[#7d968b]">
              Built from your brand, the newest headlines and the competitor comparison.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void act("plan")}
            disabled={busy !== null}
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-50"
          >
            <Sparkles className={`h-3.5 w-3.5 ${busy === "plan" ? "animate-pulse" : ""}`} />
            {busy === "plan" ? "Writing" : plan ? "Write a new plan" : "Make the plan"}
          </button>
        </div>

        <div className="px-4 py-4">
          {!plan ? (
            <p className="text-xs text-[#8fa79c]">
              No plan yet.{" "}
              {state?.aiReady
                ? "Press “Make the plan”."
                : "Add GROQ_API_KEY, then press “Make the plan”."}
            </p>
          ) : (
            <div className="space-y-4">
              {plan.pillars.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {plan.pillars.map((pillar) => (
                    <span
                      key={pillar}
                      className="rounded-full border border-emerald-300/20 bg-emerald-400/[0.07] px-2.5 py-1 text-[11px] text-emerald-100"
                    >
                      {pillar}
                    </span>
                  ))}
                </div>
              ) : null}

              <div className="grid gap-2 xl:grid-cols-2">
                {plan.posts.map((post, index) => (
                  <div
                    key={`${post.platform}-${index}`}
                    className="rounded-xl border border-white/[0.07] bg-[#070b09] px-3.5 py-3"
                  >
                    <p className="font-mono text-[9px] uppercase tracking-wider text-emerald-300/80">
                      {post.platform || "Channel"}
                    </p>
                    <p className="mt-1 text-[12px] font-medium leading-5 text-white">{post.hook}</p>
                    <p className="mt-1 text-[10px] leading-4 text-[#8fa79c]">{post.angle}</p>
                    {post.why ? (
                      <p className="mt-1.5 text-[10px] leading-4 text-[#5f7a6d]">Why: {post.why}</p>
                    ) : null}
                  </div>
                ))}
              </div>

              {plan.targets.length > 0 ? (
                <div>
                  <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
                    Conversations to join
                  </p>
                  <ul className="mt-1.5 space-y-1.5">
                    {plan.targets.map((target) => (
                      <li key={target.topic} className="text-[11px] leading-5 text-[#c7dbd1]">
                        {target.topic}
                        {target.why ? <span className="text-[#7d968b]"> — {target.why}</span> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {plan.stop ? (
                <p className="rounded-xl border border-amber-300/20 bg-amber-400/[0.05] px-3 py-2.5 text-[11px] leading-5 text-amber-100">
                  Stop: {plan.stop}
                </p>
              ) : null}

              <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                {plan.provider} · {when(plan.createdAt)}
              </p>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}
