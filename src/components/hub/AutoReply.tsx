"use client";

import { useCallback, useEffect, useState } from "react";
import { MessageCircle, RefreshCw, Send, ShieldAlert, SkipForward } from "lucide-react";
import { Panel } from "./ui";

type Row = {
  id: string;
  platform: string;
  itemId: string;
  author: string;
  text: string;
  draft: string;
  status: "pending" | "sent" | "skipped" | "failed";
  reason: string;
  error: string;
  createdAt: string;
  sentAt: string | null;
};

type Settings = {
  enabled: boolean;
  maxPerDay: number;
  requireApproval: boolean;
  lastRunAt: string | null;
};

type State = {
  settings: Settings;
  queue: Row[];
  aiReady: boolean;
  sentToday: number;
};

type Reply = {
  ok: boolean;
  message?: string;
  error?: string;
  state?: State;
};

const PLATFORM_LABEL: Record<string, string> = {
  x: "X",
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
};

const STATUS_TONE: Record<Row["status"], string> = {
  pending: "bg-amber-400/10 text-amber-200",
  sent: "bg-emerald-400/10 text-emerald-200",
  skipped: "bg-white/[0.06] text-[#a9c2b5]",
  failed: "bg-rose-400/10 text-rose-200",
};

function when(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function AutoReply() {
  const [state, setState] = useState<State | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [maxDraft, setMaxDraft] = useState("3");
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const apply = useCallback((reply: Reply) => {
    if (reply.state) {
      setState(reply.state);
      setMaxDraft(String(reply.state.settings.maxPerDay));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/autoreply", { cache: "no-store" });
        const reply = (await response.json().catch(() => ({ ok: false }))) as Reply;
        if (cancelled) return;
        if (!response.ok || !reply.ok) {
          setError(reply.error ?? "Could not read the auto-reply settings.");
          return;
        }
        apply(reply);
      } catch {
        if (!cancelled) setError("Could not reach the server.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apply]);

  async function run(key: string, payload: Record<string, unknown>): Promise<Reply | null> {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/autoreply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const reply = (await response.json().catch(() => ({ ok: false }))) as Reply;
      if (!response.ok || !reply.ok) {
        setError(reply.error ?? "That did not work. Nothing was sent.");
        return null;
      }
      apply(reply);
      if (reply.message) setNotice(reply.message);
      return reply;
    } catch {
      setError("Network error. Nothing was sent.");
      return null;
    } finally {
      setBusy(null);
    }
  }

  function saveSettings(next: Partial<Settings>) {
    if (!state) return;
    void run("settings", {
      type: "settings",
      enabled: next.enabled ?? state.settings.enabled,
      maxPerDay: next.maxPerDay ?? state.settings.maxPerDay,
      requireApproval: next.requireApproval ?? state.settings.requireApproval,
    });
  }

  const settings = state?.settings;
  const rows = state?.queue ?? [];
  const pending = rows.filter((row) => row.status === "pending");

  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <MessageCircle className="h-4 w-4 text-emerald-300" />
            Reply to comments automatically
          </h2>
          <p className="mt-1 max-w-2xl text-[11px] leading-5 text-[#7d968b]">
            It drafts a reply to comments on your own posts only. Billing, legal, safety and
            complaint comments always wait for a person. You choose whether each reply needs your
            approval.
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-1 font-mono text-[9px] uppercase tracking-wider ${
            settings?.enabled
              ? "bg-emerald-400/10 text-emerald-200"
              : "bg-white/[0.06] text-[#a9c2b5]"
          }`}
        >
          {settings?.enabled ? "on" : "off"}
        </span>
      </div>

      {!state?.aiReady ? (
        <div className="flex items-start gap-2 border-b border-white/[0.06] bg-amber-400/[0.05] px-4 py-2.5">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-200" />
          <p className="text-[11px] leading-5 text-amber-100/90">
            Add <code className="font-mono text-amber-200">GROQ_API_KEY</code> on the server to
            write replies. Until then this stays off, so nothing can post an empty or made-up
            answer.
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 border-b border-white/[0.06] px-4 py-3">
        <button
          type="button"
          role="switch"
          aria-checked={settings?.enabled ?? false}
          aria-label="Auto-reply"
          disabled={!state?.aiReady || busy === "settings"}
          onClick={() => saveSettings({ enabled: !settings?.enabled })}
          className={`relative h-5 w-9 shrink-0 rounded-full transition ${
            settings?.enabled ? "bg-emerald-300" : "bg-white/15"
          } ${!state?.aiReady ? "cursor-not-allowed opacity-50" : ""}`}
        >
          <span
            className={`absolute top-0.5 h-4 w-4 rounded-full bg-[#04110b] transition ${
              settings?.enabled ? "left-[18px]" : "left-0.5"
            }`}
          />
        </button>

        <label className="flex items-center gap-1.5 text-[11px] text-[#a9c2b5]">
          Replies a day
          <input
            type="number"
            min={1}
            max={10}
            value={maxDraft}
            onChange={(event) => setMaxDraft(event.target.value)}
            onBlur={() => {
              const value = Math.max(1, Math.min(10, Number(maxDraft) || 3));
              setMaxDraft(String(value));
              if (value !== state?.settings.maxPerDay) saveSettings({ maxPerDay: value });
            }}
            className="w-12 rounded border border-white/10 bg-white/[0.04] px-1.5 py-1 text-center font-mono text-[11px] text-white outline-none"
          />
        </label>

        <label className="flex items-center gap-1.5 text-[11px] text-[#a9c2b5]">
          <input
            type="checkbox"
            checked={settings?.requireApproval ?? true}
            disabled={!state?.aiReady || busy === "settings"}
            onChange={(event) => saveSettings({ requireApproval: event.target.checked })}
            className="h-3.5 w-3.5 accent-emerald-300"
          />
          Ask me before sending
        </label>

        <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
          {state?.sentToday ?? 0} sent in 24h
        </span>

        <button
          type="button"
          disabled={busy === "sweep"}
          onClick={() => void run("sweep", { type: "sweep" })}
          className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${busy === "sweep" ? "animate-spin" : ""}`} />
          {busy === "sweep" ? "Checking…" : "Check comments now"}
        </button>
      </div>

      {error ? (
        <p className="border-b border-white/[0.06] px-4 py-2 text-[11px] text-rose-200">{error}</p>
      ) : null}
      {notice ? (
        <p className="border-b border-white/[0.06] px-4 py-2 text-[11px] text-emerald-200">
          {notice}
        </p>
      ) : null}

      {loading ? (
        <p className="px-4 py-6 text-xs text-[#8fa79c]">Reading the queue…</p>
      ) : rows.length === 0 ? (
        <div className="px-4 py-8 text-center">
          <MessageCircle className="mx-auto h-5 w-5 text-[#4f675c]" />
          <p className="mt-2 text-xs text-[#8fa79c]">No comments are waiting for a reply.</p>
          <p className="mt-1 text-[10px] text-[#5f7a6d]">
            {pending.length} pending · a check reads the comments on your own posts.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-white/[0.05]">
          {rows.map((row) => {
            const value = drafts[row.id] ?? row.draft;
            const canSend =
              row.status === "pending" && value.trim().length > 0 && busy !== `send-${row.id}`;
            return (
              <li key={row.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#c7dbd1]">
                    {PLATFORM_LABEL[row.platform] ?? row.platform}
                  </span>
                  <span className="text-[11px] font-medium text-white">{row.author}</span>
                  <span className="font-mono text-[9px] text-[#5f7a6d]">{when(row.createdAt)}</span>
                  <span
                    className={`ml-auto rounded-full px-2 py-0.5 text-[9px] font-medium ${STATUS_TONE[row.status]}`}
                  >
                    {row.status}
                  </span>
                </div>

                <p className="mt-1.5 text-[11px] leading-5 text-[#c7dbd1]">{row.text}</p>

                {row.status === "pending" ? (
                  <>
                    <textarea
                      value={value}
                      onChange={(event) =>
                        setDrafts((current) => ({ ...current, [row.id]: event.target.value }))
                      }
                      rows={2}
                      placeholder={
                        row.draft
                          ? "Edit the drafted reply."
                          : "A person must answer this one. Write the reply here."
                      }
                      className="mt-2 w-full resize-y rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-2 text-[11px] leading-5 text-white outline-none placeholder:text-[#5f7a6d] focus:border-emerald-300/30"
                    />
                    {row.reason ? (
                      <p className="mt-1 text-[10px] leading-4 text-amber-200/80">{row.reason}</p>
                    ) : null}
                    <div className="mt-1.5 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!canSend}
                        onClick={() =>
                          void run(`send-${row.id}`, {
                            type: "approve",
                            id: row.id,
                            text: value,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-300 px-2.5 py-1 text-[10px] font-semibold text-[#04110b] transition hover:bg-emerald-200 disabled:opacity-40"
                      >
                        <Send className="h-3 w-3" />
                        Send
                      </button>
                      <button
                        type="button"
                        disabled={busy === `skip-${row.id}`}
                        onClick={() => void run(`skip-${row.id}`, { type: "skip", id: row.id })}
                        className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[10px] text-[#a9c2b5] transition hover:text-white disabled:opacity-40"
                      >
                        <SkipForward className="h-3 w-3" />
                        Skip
                      </button>
                    </div>
                  </>
                ) : null}

                {row.status === "sent" ? (
                  <p className="mt-1.5 rounded-lg border border-emerald-300/15 bg-emerald-400/[0.05] px-2.5 py-2 text-[11px] leading-5 text-emerald-100/90">
                    {row.draft}
                  </p>
                ) : null}
                {row.error ? (
                  <p className="mt-1 text-[10px] leading-4 text-rose-200">{row.error}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
