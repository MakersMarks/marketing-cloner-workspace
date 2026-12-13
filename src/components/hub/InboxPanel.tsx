"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  AtSign,
  BriefcaseBusiness,
  Camera,
  Check,
  ExternalLink,
  Inbox,
  MessageSquare,
  RefreshCw,
  Send,
  Users,
} from "lucide-react";
import { Panel, SectionHead } from "./ui";
import { AutoReply } from "./AutoReply";

/** Kept in step with the types in src/lib/server/inbox.ts. The server module reads the
 * database, so the client keeps its own copy of the shape. */
type Platform = "x" | "facebook" | "instagram" | "linkedin";
type ItemKind = "comment" | "dm";
type State = "ok" | "not_connected" | "needs_permission" | "error";

type Item = {
  id: string;
  kind: ItemKind;
  author: string;
  text: string;
  createdAt: string;
  url?: string;
  replyTo?: string;
  recipientId?: string;
};

type Source = {
  platform: Platform;
  label: string;
  state: State;
  reason?: string;
  items: Item[];
  messages: Item[];
  messageState: State;
  messageReason?: string;
};

type Payload = {
  ok?: boolean;
  error?: string;
  sources?: Source[];
  fetchedAt?: string;
};

type Filter = "all" | Platform | "messages";

type Thread = {
  key: string;
  platform: Platform;
  label: string;
  item: Item;
};

const PLATFORM_ICONS = {
  x: AtSign,
  facebook: Users,
  instagram: Camera,
  linkedin: BriefcaseBusiness,
} as const;

const PLATFORM_TONE: Record<Platform, string> = {
  x: "bg-white/[0.06] text-white",
  facebook: "bg-sky-400/10 text-sky-200",
  instagram: "bg-pink-400/10 text-pink-200",
  linkedin: "bg-cyan-400/10 text-cyan-200",
};

const STATE_DOT: Record<State, string> = {
  ok: "bg-emerald-300",
  not_connected: "bg-[#5f7a6d]",
  needs_permission: "bg-amber-300",
  error: "bg-rose-400",
};

const SEARCH_HELP = "All, X, Facebook, Instagram, LinkedIn or Messages.";

function when(value: string): string {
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

function clock(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

type LoadResult = { sources: Source[]; fetchedAt: string; error: string };

async function requestInbox(): Promise<LoadResult> {
  try {
    const response = await fetch("/api/inbox", { cache: "no-store" });
    const payload = (await response.json().catch(() => ({}))) as Payload;
    if (!response.ok || !payload.ok || !payload.sources) {
      return { sources: [], fetchedAt: "", error: payload.error ?? "Could not read the inbox." };
    }
    return { sources: payload.sources, fetchedAt: payload.fetchedAt ?? "", error: "" };
  } catch {
    return {
      sources: [],
      fetchedAt: "",
      error: "Could not reach this server. Check your connection and try again.",
    };
  }
}

function stateText(source: Source): string {
  if (source.state === "not_connected") return "Not connected";
  if (source.state === "needs_permission") return "Needs a permission";
  if (source.state === "error") return "Could not be read";
  const comments = `${source.items.length} comment${source.items.length === 1 ? "" : "s"}`;
  if (source.messageState === "ok") {
    return `${comments} · ${source.messages.length} message${
      source.messages.length === 1 ? "" : "s"
    }`;
  }
  return comments;
}

export function InboxPanel() {
  const [sources, setSources] = useState<Source[]>([]);
  const [fetchedAt, setFetchedAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const apply = useCallback((result: LoadResult) => {
    setSources(result.sources);
    setFetchedAt(result.fetchedAt);
    setError(result.error);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    apply(await requestInbox());
    setLoading(false);
  }, [apply]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await requestInbox();
      if (cancelled) return;
      apply(result);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [apply]);

  const threads = useMemo<Thread[]>(() => {
    const list: Thread[] = [];
    for (const source of sources) {
      for (const item of [...source.items, ...source.messages]) {
        list.push({
          key: `${source.platform}:${item.kind}:${item.id}`,
          platform: source.platform,
          label: source.label,
          item,
        });
      }
    }
    return list.sort((left, right) => (right.item.createdAt || "").localeCompare(left.item.createdAt || ""));
  }, [sources]);

  const visible = useMemo(
    () =>
      threads.filter((thread) => {
        if (filter === "all") return true;
        if (filter === "messages") return thread.item.kind === "dm";
        return thread.platform === filter;
      }),
    [threads, filter],
  );

  const selected = visible.find((thread) => thread.key === selectedKey) ?? visible[0] ?? null;
  const selectedSource = selected ? sources.find((source) => source.platform === selected.platform) : null;
  const limit = selected?.platform === "x" ? 280 : 2_000;
  const messagingBlocked =
    selected?.item.kind === "dm" && selected.platform !== "facebook" && selected.platform !== "instagram";

  async function send() {
    if (!selected || sending) return;
    const text = reply.trim();
    if (!text) return;
    setSending(true);
    setNotice(null);
    try {
      const response = await fetch("/api/inbox", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: selected.item.kind === "dm" ? "dm.reply" : "reply",
          platform: selected.platform,
          itemId: selected.item.id,
          kind: selected.item.kind,
          conversationId: selected.item.kind === "dm" ? selected.item.id : undefined,
          recipientId: selected.item.recipientId,
          text,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (!response.ok || !payload.ok) {
        setNotice({ tone: "bad", text: payload.error ?? "The reply did not send." });
        return;
      }
      setNotice({ tone: "ok", text: payload.message ?? "Reply sent." });
      setReply("");
      await load();
    } catch {
      setNotice({ tone: "bad", text: "Network error. The reply did not send." });
    } finally {
      setSending(false);
    }
  }

  const filterOptions: { value: Filter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "facebook", label: "Facebook" },
    { value: "instagram", label: "Instagram" },
    { value: "x", label: "X" },
    { value: "linkedin", label: "LinkedIn" },
    { value: "messages", label: "Messages" },
  ];

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="Conversation layer"
        title="Comments and messages, one inbox."
        note="Read live from each connected platform when this page opens. Replies go out through the same platform API. Nothing is copied or stored here."
        action={
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Reading" : "Refresh"}
          </button>
        }
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#5f7a6d]">
        <span className="text-[#a9c2b5]">{threads.length} open items</span>
        <span>{sources.filter((source) => source.state === "ok").length} platforms readable</span>
        {fetchedAt ? <span>read at {clock(fetchedAt)}</span> : null}
        <span className="normal-case tracking-normal text-[#4f675c]">{SEARCH_HELP}</span>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <Panel className="overflow-hidden">
            <div className="flex flex-wrap gap-1 border-b border-white/[0.06] p-2.5">
              {filterOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setFilter(option.value)}
                  className={`rounded-full px-2.5 py-1.5 text-[11px] font-medium transition ${
                    filter === option.value
                      ? "bg-emerald-400/12 text-emerald-200 ring-1 ring-emerald-400/25"
                      : "text-[#8fa79c] hover:bg-white/[0.05] hover:text-white"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="hub-scroll max-h-[560px] overflow-y-auto">
              {loading && threads.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-[#7d968b]">
                  Reading comments and messages from each platform…
                </p>
              ) : error ? (
                <p className="px-4 py-8 text-center text-xs text-rose-200">{error}</p>
              ) : visible.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <Inbox className="mx-auto h-5 w-5 text-[#4f675c]" />
                  <p className="mt-2 text-xs text-[#8fa79c]">
                    {filter === "all"
                      ? sources.length > 0 &&
                        sources.every((source) => source.state === "not_connected")
                        ? "No platform is connected yet. Connect one in Social → Channels."
                        : "No comments or messages came back from the connected platforms."
                      : "Nothing in this filter right now."}
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-white/[0.05]">
                  {visible.map((thread) => {
                    const Icon = PLATFORM_ICONS[thread.platform];
                    const active = selected?.key === thread.key;
                    return (
                      <li key={thread.key}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedKey(thread.key);
                            setNotice(null);
                          }}
                          aria-current={active ? "true" : undefined}
                          className={`w-full px-3.5 py-3 text-left transition ${
                            active ? "bg-emerald-400/[0.06]" : "hover:bg-white/[0.03]"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${PLATFORM_TONE[thread.platform]}`}
                            >
                              <Icon className="h-2.5 w-2.5" />
                              {thread.label}
                            </span>
                            {thread.item.kind === "dm" ? (
                              <span className="rounded bg-sky-400/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-sky-200">
                                Message
                              </span>
                            ) : null}
                            <span className="ml-auto font-mono text-[9px] text-[#5f7a6d]">
                              {when(thread.item.createdAt)}
                            </span>
                          </div>
                          <p className="mt-1.5 truncate text-[12px] font-medium text-white">
                            {thread.item.author}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-[#8fa79c]">
                            {thread.item.text}
                          </p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Panel>

          <Panel className="overflow-hidden">
            <div className="border-b border-white/[0.06] px-3.5 py-2.5">
              <h2 className="text-xs font-semibold text-white">Source status</h2>
              <p className="text-[10px] text-[#7d968b]">
                A platform with no connection or no permission says so here. It never shows an
                empty list as if it were read.
              </p>
            </div>
            <ul className="divide-y divide-white/[0.05]">
              {sources.length === 0 && !loading ? (
                <li className="px-3.5 py-4 text-[11px] text-[#7d968b]">No platform was read.</li>
              ) : (
                sources.map((source) => (
                  <li key={source.platform} className="px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATE_DOT[source.state]}`} />
                      <span className="text-[11px] font-medium text-[#d7e8df]">{source.label}</span>
                      <span className="ml-auto font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                        {stateText(source)}
                      </span>
                    </div>
                    {source.reason ? (
                      <p className="mt-1 pl-3.5 text-[10px] leading-4 text-[#a08a6a]">{source.reason}</p>
                    ) : null}
                    {source.messageState !== "ok" && source.messageReason ? (
                      <p className="mt-0.5 pl-3.5 text-[10px] leading-4 text-[#5f7a6d]">
                        Messages: {source.messageReason}
                      </p>
                    ) : null}
                  </li>
                ))
              )}
            </ul>
          </Panel>
        </div>

        <Panel className="flex min-h-[520px] min-w-0 flex-col overflow-hidden">
          {selected ? (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-4 py-3">
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${PLATFORM_TONE[selected.platform]}`}
                >
                  {selected.label}
                </span>
                <span className="text-[11px] text-[#8fa79c]">
                  {selected.item.kind === "dm" ? "Direct message" : "Comment"}
                </span>
                <span className="ml-auto font-mono text-[9px] text-[#5f7a6d]">
                  {when(selected.item.createdAt)}
                </span>
                {selected.item.url ? (
                  <a
                    href={selected.item.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px] text-[#c7dbd1] transition hover:border-emerald-300/30 hover:text-white"
                  >
                    <ExternalLink className="h-2.5 w-2.5" />
                    Open on {selected.label}
                  </a>
                ) : null}
              </div>

              <div className="hub-scroll flex-1 overflow-y-auto px-4 py-4">
                <div className="flex gap-3">
                  <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/[0.06] text-[10px] font-semibold text-[#c7dbd1]">
                    {selected.item.author
                      .split(" ")
                      .map((part) => part[0])
                      .slice(0, 2)
                      .join("")}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">{selected.item.author}</p>
                    {selected.item.replyTo ? (
                      <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                        Reply in a thread
                      </p>
                    ) : null}
                    <p className="mt-2 whitespace-pre-wrap text-[13px] leading-6 text-[#d7e8df]">
                      {selected.item.text}
                    </p>
                  </div>
                </div>

                {selectedSource && selectedSource.state !== "ok" ? (
                  <p className="mt-4 rounded-lg border border-amber-300/20 bg-amber-400/[0.06] px-3 py-2 text-[11px] leading-5 text-amber-100">
                    This list may be incomplete. {selectedSource.reason}
                  </p>
                ) : null}
              </div>

              <div className="border-t border-white/[0.06] p-4">
                {messagingBlocked ? (
                  <p className="rounded-lg border border-white/[0.08] bg-white/[0.02] px-3 py-2.5 text-[11px] leading-5 text-[#8fa79c]">
                    {selected.label} messages cannot be sent from this app. Reply to comments on
                    this platform, or answer the message in the inbox on the platform.
                  </p>
                ) : (
                  <>
                    <label className="block">
                      <span className="sr-only">
                        Reply to {selected.item.author} on {selected.label}
                      </span>
                      <textarea
                        value={reply}
                        onChange={(event) => setReply(event.target.value.slice(0, limit))}
                        rows={4}
                        placeholder={
                          selected.item.kind === "dm"
                            ? "Write a message…"
                            : "Write a public reply…"
                        }
                        className="w-full resize-y rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2.5 text-[13px] leading-6 text-white outline-none transition placeholder:text-[#5f7a6d] focus:border-emerald-300/30"
                      />
                    </label>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[10px] text-[#5f7a6d]">
                        {reply.length} / {limit}
                      </span>
                      {notice ? (
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] ${
                            notice.tone === "ok" ? "text-emerald-200" : "text-rose-200"
                          }`}
                        >
                          {notice.tone === "ok" ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <AlertTriangle className="h-3 w-3" />
                          )}
                          {notice.text}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void send()}
                        disabled={sending || reply.trim().length === 0}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-emerald-300 px-3.5 py-2 text-xs font-semibold text-[#04110b] transition hover:bg-emerald-200 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {sending ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        {sending ? "Sending" : "Send reply"}
                      </button>
                    </div>
                    <p className="mt-2 text-[10px] leading-4 text-[#5f7a6d]">
                      {selected.item.kind === "dm"
                        ? "Sends a direct message from the connected account."
                        : "Posts a public reply on the platform. It cannot be undone here."}
                    </p>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="grid flex-1 place-items-center px-6 py-16 text-center">
              <div>
                <MessageSquare className="mx-auto h-6 w-6 text-[#4f675c]" />
                <p className="mt-3 text-sm font-medium text-white">No comment or message selected.</p>
                <p className="mt-1 max-w-sm text-xs leading-5 text-[#8fa79c]">
                  {loading
                    ? "Reading each connected platform now."
                    : "Pick a thread on the left. If every platform is empty or disconnected, the source status below the list says why."}
                </p>
              </div>
            </div>
          )}
        </Panel>
      </div>

      <AutoReply />
    </div>
  );
}
