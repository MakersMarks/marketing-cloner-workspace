"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { Panel, SectionHead } from "./ui";

type Source = {
  key: "x" | "reddit" | "bluesky" | "ai";
  label: string;
  ready: boolean;
  reason: string;
};

type Candidate = {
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

type Settings = {
  enabled: boolean;
  dailyLimit: number;
  minScore: number;
  subreddits: string;
  autoSend: boolean;
};

type State = {
  settings: Settings;
  candidates: Candidate[];
  sources: Source[];
  sentToday: number;
  fetchedAt: string;
};

type Reply = { ok: boolean; message?: string; error?: string; state?: State };

async function request(payload?: Record<string, unknown>): Promise<Reply> {
  try {
    const response = await fetch("/api/engage", {
      method: payload ? "POST" : "GET",
      headers: payload ? { "content-type": "application/json" } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
      cache: "no-store",
    });
    return (await response.json().catch(() => ({ ok: false, error: "Bad response." }))) as Reply;
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
}

const STATUS_TONE: Record<Candidate["status"], string> = {
  suggested: "bg-white/[0.06] text-[#c7dbd1]",
  drafted: "bg-sky-400/10 text-sky-200",
  sent: "bg-emerald-400/10 text-emerald-200",
  skipped: "bg-white/[0.04] text-[#7d968b]",
  failed: "bg-rose-400/10 text-rose-200",
};

const SOURCE_LABEL: Record<Candidate["source"], string> = {
  x: "X",
  reddit: "Reddit",
  bluesky: "Bluesky",
};

function when(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function Engage() {
  const [state, setState] = useState<State | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const apply = useCallback((reply: Reply) => {
    if (reply.state) setState(reply.state);
    if (reply.ok) {
      setError("");
      if (reply.message) setNotice(reply.message);
    } else {
      setNotice("");
      setError(reply.error ?? "That did not work. Nothing was sent.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const reply = await request();
      if (cancelled) return;
      apply(reply);
      if (!reply.ok) setLoading(false);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [apply]);

  async function run(key: string, payload: Record<string, unknown>) {
    setBusy(key);
    setError("");
    setNotice("");
    const reply = await request(payload);
    apply(reply);
    setBusy(null);
    return reply;
  }

  async function saveSettings(patch: Partial<Settings>) {
    if (!state) return;
    const next = { ...state.settings, ...patch };
    setState({ ...state, settings: next });
    await run("settings", { type: "settings", ...next });
  }

  const candidates = state?.candidates ?? [];
  const settings = state?.settings;
  const visible = candidates.filter((item) => item.status !== "skipped");
  const ready = (state?.sources ?? []).filter((source) => source.ready).length;

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="Outreach layer"
        title="Join the right conversations."
        note="The app searches public threads in your field, scores each one for fit, and drafts one helpful reply. It sends at most one a day, and only after you approve. It skips ads, job posts and competitor promotions."
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void request().then(apply).then(() => setLoading(false));
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
            <button
              type="button"
              disabled={busy === "find"}
              onClick={() => void run("find", { type: "find" })}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              {busy === "find" ? "Searching…" : "Find conversations now"}
            </button>
          </div>
        }
      />

      {error ? (
        <Panel className="border-rose-400/20 p-4">
          <p className="text-[11px] leading-5 text-rose-100">{error}</p>
        </Panel>
      ) : null}
      {notice ? (
        <Panel className="border-emerald-400/20 p-4">
          <p className="text-[11px] leading-5 text-emerald-100">{notice}</p>
        </Panel>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#5f7a6d]">
        <span className="text-[#a9c2b5]">
          {state?.sentToday ?? 0} sent in 24h · limit {settings?.dailyLimit ?? 1}
        </span>
        <span>{ready} of {(state?.sources ?? []).length} sources ready</span>
        <span>minimum score {settings?.minScore ?? 75}</span>
        <span>{settings?.enabled ? "outreach on" : "outreach off"}</span>
        {settings?.autoSend ? <span className="text-amber-200/90">sends without review</span> : null}
      </div>

      <Panel className="overflow-hidden">
        <div className="grid grid-cols-1 divide-y divide-white/[0.05] sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
          {(state?.sources ?? []).map((source) => (
            <div key={source.key} className="p-4">
              <div className="flex items-center gap-2">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${source.ready ? "bg-emerald-300" : "bg-amber-300"}`}
                />
                <p className="text-[12px] font-medium text-white">{source.label}</p>
                <span className="ml-auto font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                  {source.ready ? "ready" : "not ready"}
                </span>
              </div>
              <p className="mt-1.5 text-[10px] leading-4 text-[#7d968b]">{source.reason}</p>
            </div>
          ))}
        </div>
      </Panel>

      {settings ? (
        <Panel className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Daily outreach</h2>
              <p className="mt-0.5 text-[11px] text-[#7d968b]">
                Off by default. One helpful reply a day is the maximum, even when this is on.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.enabled}
              aria-label={`Daily outreach ${settings.enabled ? "on" : "off"}`}
              disabled={busy === "settings"}
              onClick={() => void saveSettings({ enabled: !settings.enabled })}
              className={`relative h-6 w-11 rounded-full transition disabled:opacity-50 ${
                settings.enabled ? "bg-emerald-400" : "bg-white/15"
              }`}
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${
                  settings.enabled ? "left-[22px]" : "left-0.5"
                }`}
              />
            </button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                Replies per day
              </span>
              <select
                value={settings.dailyLimit}
                disabled={busy === "settings"}
                onChange={(event) => void saveSettings({ dailyLimit: Number(event.target.value) })}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#070b09] px-2.5 py-2 text-xs text-white outline-none"
              >
                <option value={1}>1 (recommended)</option>
                <option value={2}>2</option>
                <option value={3}>3</option>
              </select>
            </label>

            <label className="block">
              <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                Minimum score
              </span>
              <input
                type="number"
                min={60}
                max={95}
                value={settings.minScore}
                disabled={busy === "settings"}
                onChange={(event) =>
                  setState((current) =>
                    current
                      ? { ...current, settings: { ...current.settings, minScore: Number(event.target.value) } }
                      : current,
                  )
                }
                onBlur={() => void saveSettings({ minScore: settings.minScore })}
                className="mt-1 w-full rounded-lg border border-white/10 bg-[#070b09] px-2.5 py-2 text-xs text-white outline-none"
              />
            </label>

            <label className="block">
              <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                Send without review
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoSend}
                disabled={busy === "settings" || !settings.enabled}
                onClick={() => void saveSettings({ autoSend: !settings.autoSend })}
                className={`mt-1 flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-xs transition disabled:opacity-40 ${
                  settings.autoSend
                    ? "border-amber-300/30 bg-amber-400/10 text-amber-100"
                    : "border-white/10 bg-[#070b09] text-[#c7dbd1]"
                }`}
              >
                {settings.autoSend ? "On · a person should still read the first ones" : "Off · you approve each reply"}
                <span
                  className={`ml-2 h-4 w-7 shrink-0 rounded-full ${settings.autoSend ? "bg-amber-300" : "bg-white/20"}`}
                />
              </button>
            </label>
          </div>

          <label className="mt-3 block">
            <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
              Subreddits to watch
            </span>
            <input
              value={settings.subreddits}
              disabled={busy === "settings"}
              onChange={(event) =>
                setState((current) =>
                  current
                    ? { ...current, settings: { ...current.settings, subreddits: event.target.value } }
                    : current,
                )
              }
              onBlur={() => void saveSettings({ subreddits: settings.subreddits })}
              className="mt-1 w-full rounded-lg border border-white/10 bg-[#070b09] px-2.5 py-2 text-xs text-white outline-none"
            />
            <span className="mt-1 block text-[10px] text-[#5f7a6d]">
              Separate names with a comma. Only these communities are read.
            </span>
          </label>
        </Panel>
      ) : null}

      {loading ? (
        <Panel className="p-6">
          <p className="text-xs text-[#8fa79c]">Reading your outreach settings…</p>
        </Panel>
      ) : visible.length === 0 ? (
        <Panel className="p-8 text-center">
          <MessageSquare className="mx-auto h-5 w-5 text-[#4f675c]" />
          <p className="mt-2 text-sm text-[#c7dbd1]">No conversations found yet.</p>
          <p className="mt-1 text-[11px] text-[#7d968b]">
            Press Find conversations now. Every thread is read from X, Reddit or Bluesky and scored
            against your brand.
          </p>
        </Panel>
      ) : (
        <div className="space-y-3">
          {visible.map((candidate) => {
            const draft = drafts[candidate.id] ?? candidate.draft;
            const sent = candidate.status === "sent";
            return (
              <Panel key={candidate.id} className="overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-4 py-3">
                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#c7dbd1]">
                    {SOURCE_LABEL[candidate.source]}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${
                      candidate.score >= 75
                        ? "bg-emerald-400/10 text-emerald-200"
                        : "bg-amber-400/10 text-amber-200"
                    }`}
                  >
                    fit {candidate.score}
                  </span>
                  <span className="text-[12px] font-medium text-white">{candidate.author}</span>
                  <span className="font-mono text-[9px] text-[#5f7a6d]">{when(candidate.createdAt)}</span>
                  <span
                    className={`ml-auto rounded-full px-2 py-0.5 text-[9px] font-medium uppercase tracking-wider ${STATUS_TONE[candidate.status]}`}
                  >
                    {candidate.status}
                  </span>
                </div>

                <div className="space-y-3 p-4">
                  {candidate.title ? (
                    <p className="text-[12px] font-medium text-white">{candidate.title}</p>
                  ) : null}
                  <p className="whitespace-pre-line text-[11px] leading-5 text-[#a9c2b5]">
                    {candidate.text.slice(0, 700)}
                    {candidate.text.length > 700 ? "…" : ""}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#5f7a6d]">
                    <span className="inline-flex items-center gap-1 text-emerald-200/90">
                      <Sparkles className="h-3 w-3" /> {candidate.reason || "Scored by the relevance judge."}
                    </span>
                    {candidate.url ? (
                      <a
                        href={candidate.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[#8fa79c] underline-offset-2 hover:text-white hover:underline"
                      >
                        Open thread <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                    {sent && candidate.sentAt ? (
                      <span className="inline-flex items-center gap-1 text-emerald-200">
                        <Check className="h-3 w-3" /> sent {when(candidate.sentAt)}
                      </span>
                    ) : null}
                  </div>

                  {candidate.error ? (
                    <p className="rounded-lg border border-rose-400/20 bg-rose-400/[0.05] px-3 py-2 text-[10px] leading-4 text-rose-100">
                      {candidate.error}
                    </p>
                  ) : null}

                  {!sent ? (
                    <>
                      <textarea
                        value={draft}
                        onChange={(event) =>
                          setDrafts((current) => ({ ...current, [candidate.id]: event.target.value }))
                        }
                        rows={4}
                        placeholder="Draft the reply first, then read it here."
                        className="w-full resize-y rounded-lg border border-white/10 bg-[#070b09] px-3 py-2 text-xs leading-5 text-white outline-none placeholder:text-[#4f675c]"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy === `draft-${candidate.id}`}
                          onClick={() =>
                            void run(`draft-${candidate.id}`, { type: "draft", id: candidate.id })
                          }
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white disabled:opacity-50"
                        >
                          <Sparkles className="h-3 w-3" />
                          {candidate.draft ? "Rewrite draft" : "Draft a reply"}
                        </button>
                        <button
                          type="button"
                          disabled={busy === `send-${candidate.id}` || !draft.trim()}
                          onClick={() =>
                            void run(`send-${candidate.id}`, {
                              type: "send",
                              id: candidate.id,
                              text: draft,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-40"
                        >
                          <Send className="h-3 w-3" />
                          {busy === `send-${candidate.id}` ? "Sending…" : "Send reply"}
                        </button>
                        <button
                          type="button"
                          disabled={busy === `skip-${candidate.id}`}
                          onClick={() => void run(`skip-${candidate.id}`, { type: "skip", id: candidate.id })}
                          className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-[11px] text-[#8fa79c] transition hover:text-white disabled:opacity-40"
                        >
                          <X className="h-3 w-3" /> Skip
                        </button>
                      </div>
                      {settings && !settings.enabled ? (
                        <p className="flex items-center gap-1.5 text-[10px] text-amber-200/80">
                          <ShieldCheck className="h-3 w-3" /> Daily outreach is off. Switch it on to send.
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <div className="rounded-lg border border-emerald-400/20 bg-emerald-400/[0.05] px-3 py-2">
                      <p className="text-[11px] leading-5 text-emerald-100">{candidate.draft}</p>
                    </div>
                  )}
                </div>
              </Panel>
            );
          })}
        </div>
      )}
    </div>
  );
}
