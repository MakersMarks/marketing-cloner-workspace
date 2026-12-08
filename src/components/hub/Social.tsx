"use client";

import { useState } from "react";
import {
  AtSign,
  Clock,
  Film,
  Globe,
  Link2,
  Music2,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Unplug,
  Users,
} from "lucide-react";
import type { Bootstrap, Mutate, SocialPlatform, SocialPost } from "@/lib/types";
import { Panel, SectionHead } from "./ui";

type Props = {
  data: Bootstrap;
  appFilter: string;
  mutate: Mutate;
};

const ICONS = {
  x: AtSign,
  facebook: Users,
  tiktok: Music2,
} as const;

const STATUS_TONE: Record<SocialPost["status"], string> = {
  draft: "bg-white/[0.06] text-[#c7dbd1]",
  scheduled: "bg-sky-400/10 text-sky-200",
  posted: "bg-emerald-400/10 text-emerald-200",
  blocked: "bg-amber-400/10 text-amber-200",
  failed: "bg-rose-400/10 text-rose-200",
};

function defaultWhen() {
  const at = new Date(Date.now() + 60 * 60 * 1000);
  at.setSeconds(0, 0);
  const offset = at.getTimezoneOffset() * 60_000;
  return new Date(at.getTime() - offset).toISOString().slice(0, 16);
}

export function Social({ data, appFilter, mutate }: Props) {
  const target =
    appFilter !== "all"
      ? data.workspaces.find((workspace) => workspace.id === appFilter)
      : data.workspaces[0];
  const [busy, setBusy] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<SocialPlatform | null>(null);
  const [handle, setHandle] = useState("");
  const [pageId, setPageId] = useState("");
  const [token, setToken] = useState("");
  const [when, setWhen] = useState<Record<string, string>>({});
  const [website, setWebsite] = useState(data.brand?.website ?? "");

  const posts = data.social.posts.filter(
    (post) => appFilter === "all" || post.workspaceId === appFilter,
  );

  async function run(key: string, payload: Record<string, unknown>) {
    setBusy(key);
    try {
      return await mutate(payload);
    } finally {
      setBusy(null);
    }
  }

  async function connect(platform: SocialPlatform) {
    const key = `connect-${platform}`;
    setBusy(key);
    try {
      const result = await mutate({
        type: "social.connect",
        platform,
        handle,
        externalId: pageId,
        token,
      });
      if (result?.ok) {
        setConnecting(null);
        setHandle("");
        setPageId("");
        setToken("");
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5 px-4 pb-16 pt-6 sm:px-6">
      <SectionHead
        eyebrow="Social"
        title="Research, write and publish"
        note="Sweep public feeds for story ideas, turn one into platform-native posts, render a vertical video, then schedule or publish to a connected account."
        action={
          <button
            type="button"
            disabled={busy === "research"}
            onClick={() =>
              void run("research", { type: "social.research", workspaceId: target?.id })
            }
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-3.5 py-2 text-xs font-semibold text-[#04110b] transition hover:bg-emerald-300 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy === "research" ? "animate-spin" : ""}`} />
            Run research sweep
          </button>
        }
      />

      <Panel className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-[#c7dbd1]">
              <Globe className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-white">Brand</h2>
              <p className="mt-0.5 max-w-xl text-[11px] leading-4 text-[#7d968b]">
                {data.brand
                  ? `${data.brand.name} · analysed ${data.brand.analyzedAt} · ${data.brand.pages.length} page${
                      data.brand.pages.length === 1 ? "" : "s"
                    } read`
                  : "Analyse your website once and every post, draft and research score starts from your real positioning."}
              </p>
            </div>
          </div>
          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-[#8fa79c]">
            {data.brand ? data.brand.provider : "not set"}
          </span>
        </div>

        {data.brand ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/[0.07] bg-black/20 p-2.5">
              <p className="text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">Positioning</p>
              <p className="mt-1 text-[11px] leading-4 text-[#d7e8df]">{data.brand.oneLiner}</p>
              <p className="mt-2 text-[11px] leading-4 text-[#8fa79c]">{data.brand.audience}</p>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-black/20 p-2.5">
              <p className="text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">Pillars</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {(data.brand.pillars.length > 0 ? data.brand.pillars : data.brand.keywords).map(
                  (pillar) => (
                    <span
                      key={pillar}
                      className="rounded-full border border-emerald-300/20 bg-emerald-400/10 px-2 py-0.5 text-[10px] text-emerald-100"
                    >
                      {pillar}
                    </span>
                  ),
                )}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-black/20 p-2.5">
              <p className="text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">Voice</p>
              <p className="mt-1 text-[11px] leading-4 text-[#d7e8df]">
                {Object.keys(data.brand.tones).length === 0
                  ? "Not scored yet"
                  : Object.entries(data.brand.tones)
                      .sort((left, right) => right[1] - left[1])
                      .slice(0, 3)
                      .map(([name, value]) => `${name} ${value}`)
                      .join(" · ")}
              </p>
              <p className="mt-2 text-[11px] leading-4 text-[#8fa79c]">{data.brand.readingLevel}</p>
            </div>
          </div>
        ) : null}

        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (
              data.brand &&
              !window.confirm(
                `Replace the saved profile for ${data.brand.name}? Every draft, research score and voice setting uses it.`,
              )
            ) {
              return;
            }
            void (async () => {
              const result = await run("brand", { type: "brand.analyze", website });
              const saved = result?.bootstrap?.brand;
              if (result?.ok && saved) setWebsite(saved.website);
            })();
          }}
        >
          <input
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
            placeholder="yourbusiness.com"
            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#050806] px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-emerald-300/40"
          />
          <button
            type="submit"
            disabled={busy === "brand"}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400/15 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/25 disabled:opacity-60"
          >
            <Sparkles className="h-3 w-3" />
            {busy === "brand" ? "Reading site…" : data.brand ? "Re-analyse" : "Analyse site"}
          </button>
        </form>
        <p className="mt-2 text-[10px] leading-4 text-[#6f8579]">
          Reads up to 4 public pages on your domain and costs 5 credits, charged only when the analysis
          succeeds. Page text is sent to your configured AI provider. It updates the shared voice
          profile and replaces the Brand knowledge entries; your own entries are kept.
        </p>
      </Panel>

      <div className="grid gap-3 sm:grid-cols-3">
        {data.social.channels.map((channel) => {
          const Icon = ICONS[channel.platform];
          const open = connecting === channel.platform;
          return (
            <Panel key={channel.platform} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-[#c7dbd1]">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-white">{channel.label}</p>
                    <p className="text-[11px] text-[#7d968b]">
                      {channel.connected ? `@${channel.handle ?? "connected"}` : "Not connected"}
                    </p>
                  </div>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    channel.connected
                      ? "bg-emerald-400/10 text-emerald-200"
                      : "bg-white/[0.06] text-[#8fa79c]"
                  }`}
                >
                  {channel.connected ? "Live" : "Off"}
                </span>
              </div>
              <p className="mt-3 text-[11px] leading-4 text-[#7d968b]">{channel.note}</p>

              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConnecting(open ? null : channel.platform)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] font-medium text-[#c7dbd1] transition hover:bg-white/[0.05]"
                >
                  {channel.connected ? <Link2 className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />}
                  {channel.connected ? "Update token" : "Connect"}
                </button>
                {channel.connected ? (
                  <button
                    type="button"
                    disabled={busy === `disconnect-${channel.platform}`}
                    onClick={() =>
                      void run(`disconnect-${channel.platform}`, {
                        type: "social.disconnect",
                        platform: channel.platform,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] font-medium text-[#8fa79c] transition hover:bg-white/[0.05] hover:text-white"
                  >
                    <Unplug className="h-3 w-3" />
                    Disconnect
                  </button>
                ) : null}
              </div>

              {open ? (
                <div className="mt-3 space-y-2 rounded-xl border border-white/[0.07] bg-black/20 p-2.5">
                  <input
                    value={handle}
                    onChange={(event) => setHandle(event.target.value)}
                    placeholder={channel.platform === "facebook" ? "Page name" : "Handle"}
                    className="w-full rounded-lg border border-white/10 bg-[#050806] px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-emerald-300/40"
                  />
                  {channel.platform === "facebook" ? (
                    <input
                      value={pageId}
                      onChange={(event) => setPageId(event.target.value)}
                      placeholder="Numeric Page ID"
                      className="w-full rounded-lg border border-white/10 bg-[#050806] px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-emerald-300/40"
                    />
                  ) : null}
                  <input
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                    type="password"
                    placeholder="Access token"
                    className="w-full rounded-lg border border-white/10 bg-[#050806] px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-emerald-300/40"
                  />
                  <button
                    type="button"
                    disabled={busy === `connect-${channel.platform}`}
                    onClick={() => void connect(channel.platform)}
                    className="w-full rounded-lg bg-emerald-400/90 px-2.5 py-1.5 text-[11px] font-semibold text-[#04110b] transition hover:bg-emerald-300 disabled:opacity-60"
                  >
                    {busy === `connect-${channel.platform}` ? "Saving…" : "Save connection"}
                  </button>
                  <p className="text-[10px] leading-4 text-[#6f8579]">
                    Tokens are stored server-side and never sent back to the browser.
                  </p>
                </div>
              ) : null}
            </Panel>
          );
        })}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Panel className="p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Story ideas</h2>
            <span className="text-[11px] text-[#7d968b]">{data.social.research.length} found</span>
          </div>
          <div className="mt-3 space-y-2">
            {data.social.research.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 p-4 text-[11px] leading-5 text-[#7d968b]">
                No research yet. Run a sweep to pull headlines from{" "}
                {data.social.feeds.map((feed) => new URL(feed).hostname.replace("www.", "")).join(", ")}.
              </p>
            ) : (
              data.social.research.map((item) => (
                <article
                  key={item.id}
                  className="rounded-xl border border-white/[0.07] bg-black/20 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[12px] font-medium leading-5 text-white">{item.title}</p>
                      <p className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">
                        {item.source} · {item.createdAt}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                      {item.score}
                    </span>
                  </div>
                  {item.angle ? (
                    <p className="mt-2 text-[11px] leading-4 text-[#a8c0b5]">{item.angle}</p>
                  ) : null}
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy === `draft-${item.id}`}
                      onClick={() =>
                        void run(`draft-${item.id}`, {
                          type: "social.draft",
                          researchId: item.id,
                          workspaceId: target?.id,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/25 disabled:opacity-60"
                    >
                      <Sparkles className="h-3 w-3" />
                      {busy === `draft-${item.id}` ? "Writing…" : "Draft 3 posts"}
                    </button>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-[#7d968b] underline-offset-2 hover:text-white hover:underline"
                    >
                      Source
                    </a>
                  </div>
                </article>
              ))
            )}
          </div>
        </Panel>

        <Panel className="p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Queue</h2>
            <span className="text-[11px] text-[#7d968b]">{posts.length} posts</span>
          </div>

          <div className="mt-3 space-y-3">
            {posts.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 p-4 text-[11px] leading-5 text-[#7d968b]">
                Nothing drafted yet. Pick a story idea and draft the X, Facebook and TikTok versions
                in one pass.
              </p>
            ) : (
              posts.map((post) => {
                const Icon = ICONS[post.platform];
                const scheduleValue = when[post.id] ?? defaultWhen();
                return (
                  <article
                    key={post.id}
                    className="rounded-xl border border-white/[0.07] bg-black/20 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white">
                        <Icon className="h-3.5 w-3.5" />
                        {data.social.channels.find((c) => c.platform === post.platform)?.label ??
                          post.platform}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${STATUS_TONE[post.status]}`}
                      >
                        {post.status}
                      </span>
                    </div>

                    <p className="mt-2 whitespace-pre-wrap text-[11px] leading-4 text-[#c7dbd1]">
                      {post.body.length > 420 ? `${post.body.slice(0, 420)}…` : post.body}
                    </p>

                    {post.externalUrl ? (
                      <a
                        href={post.externalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-block text-[11px] text-emerald-300 underline-offset-2 hover:underline"
                      >
                        View live post
                      </a>
                    ) : null}

                    {post.error ? (
                      <p className="mt-2 rounded-lg bg-rose-400/10 px-2 py-1.5 text-[11px] leading-4 text-rose-200">
                        {post.error}
                      </p>
                    ) : null}

                    {post.mediaUrl ? (
                      <video
                        src={post.mediaUrl}
                        controls
                        playsInline
                        className="mt-2 max-h-56 w-auto rounded-lg border border-white/10"
                      />
                    ) : null}

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {post.platform === "tiktok" ? (
                        <button
                          type="button"
                          disabled={busy === `render-${post.id}`}
                          onClick={() =>
                            void run(`render-${post.id}`, {
                              type: "social.render",
                              postId: post.id,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] font-medium text-[#c7dbd1] transition hover:bg-white/[0.05] disabled:opacity-60"
                        >
                          {post.mediaUrl ? <Play className="h-3 w-3" /> : <Film className="h-3 w-3" />}
                          {busy === `render-${post.id}`
                            ? "Rendering…"
                            : post.mediaUrl
                              ? "Re-render video"
                              : "Render video"}
                        </button>
                      ) : null}

                      <input
                        type="datetime-local"
                        value={scheduleValue}
                        onChange={(event) =>
                          setWhen((current) => ({ ...current, [post.id]: event.target.value }))
                        }
                        className="rounded-lg border border-white/10 bg-[#050806] px-2 py-1 text-[11px] text-[#c7dbd1] outline-none focus:border-emerald-300/40"
                      />
                      <button
                        type="button"
                        disabled={busy === `schedule-${post.id}`}
                        onClick={() =>
                          void run(`schedule-${post.id}`, {
                            type: "social.schedule",
                            postId: post.id,
                            when: new Date(scheduleValue).toISOString(),
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] font-medium text-[#c7dbd1] transition hover:bg-white/[0.05] disabled:opacity-60"
                      >
                        <Clock className="h-3 w-3" />
                        Schedule
                      </button>
                      <button
                        type="button"
                        disabled={busy === `publish-${post.id}`}
                        onClick={() =>
                          void run(`publish-${post.id}`, {
                            type: "social.publish",
                            postId: post.id,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/25 disabled:opacity-60"
                      >
                        <Send className="h-3 w-3" />
                        {busy === `publish-${post.id}` ? "Publishing…" : "Publish now"}
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </Panel>
      </div>

      <p className="text-[11px] leading-5 text-[#6f8579]">
        Research uses public RSS feeds only and the sweep costs 2 credits. Drafting costs 4 credits.
        Video rendering runs locally with ffmpeg — no third-party render service.
        {data.social.videoEnabled ? "" : " Video rendering is unavailable on this server."}
      </p>
    </div>
  );
}
