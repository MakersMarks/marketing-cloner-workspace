"use client";

import { useState } from "react";
import { Competitors } from "./Competitors";
import {
  AtSign,
  Bookmark,
  BriefcaseBusiness,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  Globe,
  Link2,
  Music2,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Send,
  Sparkles,
  SquarePlay,
  Store,
  Trash2,
  Unplug,
  Users,
  Zap,
} from "lucide-react";
import type { Bootstrap, Mutate, SocialChannel, SocialPlatform, SocialPost } from "@/lib/types";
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
  instagram: Camera,
  youtube: SquarePlay,
  linkedin: BriefcaseBusiness,
  pinterest: Bookmark,
  google_business: Store,
} as const;

const SHORT: Record<SocialPlatform, string> = {
  x: "X",
  facebook: "FB",
  tiktok: "TT",
  instagram: "IG",
  youtube: "YT",
  linkedin: "LI",
  pinterest: "PT",
  google_business: "GB",
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Kept in step with VIDEO_TECHNIQUES in src/lib/server/video.ts, which is the renderer's own list.
const VIDEO_TECHNIQUES = [
  "Whip cut",
  "Zoom punch",
  "Flash cut",
  "Soft cut",
  "Pixel slice",
  "Smash cut",
  "Cross dissolve",
  "Wipe",
  "Slow push-in",
  "False pan",
  "Digital tilt",
  "Punch-in",
  "Camera shake",
  "Freeze frame",
  "Duotone grade",
  "Light leak",
  "Film grain",
  "Frame injection",
  "Strobe accent",
  "Kinetic captions",
  "Safe-zone layout",
  "Scene counter",
  "Progress bar",
  "Address end card",
];

// Kept in step with CARD_TEMPLATES in src/lib/server/graphics.ts. The server module reads files,
// so the client cannot import it directly.
const CARD_LAYOUTS = [
  { id: "classic", label: "Editorial" },
  { id: "headline", label: "Bold headline" },
  { id: "quote", label: "Quote card" },
  { id: "list", label: "List card" },
  { id: "stat", label: "Stat card" },
] as const;

// Kept in step with POST_LANGUAGES in src/lib/server/brand.ts. The server module reads the
// database, so the client keeps its own copy of the list.
const POST_LANGUAGES = [
  "English",
  "Spanish",
  "French",
  "German",
  "Portuguese",
  "Italian",
  "Dutch",
  "Hindi",
  "Arabic",
  "Japanese",
  "Korean",
  "Chinese (Simplified)",
  "Indonesian",
  "Turkish",
  "Polish",
  "Swedish",
] as const;

const STATUS_TONE: Record<SocialPost["status"], string> = {
  draft: "bg-white/[0.06] text-[#c7dbd1]",
  pending_review: "bg-amber-400/10 text-amber-200",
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
  const [connectionFields, setConnectionFields] = useState<Record<string, string>>({});
  const [when, setWhen] = useState<Record<string, string>>({});
  const [website, setWebsite] = useState(data.brand?.website ?? "");
  // Autopilot fields show the saved settings until the owner types. The edits stay local
  // until the save call, so the server value is always the source of truth.
  const [autopilotDraft, setAutopilotDraft] = useState<{
    postsPerWeek?: string;
    requireApproval?: boolean;
    workspaceId?: string;
  }>({});
  const postsPerWeek =
    autopilotDraft.postsPerWeek ?? String(data.autopilot.settings.postsPerWeek);
  const requireApproval =
    autopilotDraft.requireApproval ?? data.autopilot.settings.requireApproval;
  const [slotPlatform, setSlotPlatform] = useState<SocialPlatform>("x");
  const [slotWeekday, setSlotWeekday] = useState("1");
  const [slotHour, setSlotHour] = useState("9");
  const autopilotWorkspace =
    autopilotDraft.workspaceId ?? data.autopilot.settings.workspaceId ?? data.workspaces[0]?.id ?? "";
  const [watchTerm, setWatchTerm] = useState("");
  const [watchKind, setWatchKind] = useState("brand");
  const [webhook, setWebhook] = useState(data.social.webhookUrl ?? "");
  const [colorHex, setColorHex] = useState(data.brand?.colors?.primary ?? "");
  const [languageDraft, setLanguageDraft] = useState<string | null>(null);
  const postLanguage = languageDraft ?? data.brand?.language ?? "";
  const [monthOffset, setMonthOffset] = useState(0);
  const [selectedPost, setSelectedPost] = useState<string | null>(null);
  const [cardTemplate, setCardTemplate] = useState<string>("classic");

  const posts = data.social.posts.filter(
    (post) => appFilter === "all" || post.workspaceId === appFilter,
  );
  const pending = data.autopilot.queued.filter((post) => post.status === "pending_review");
  const upcoming = data.autopilot.queued
    .filter((post) => post.scheduledAt)
    .sort((a, b) => (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? ""));
  const today = new Date();
  const monthAnchor = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + monthOffset, 1),
  );
  const monthLabel = monthAnchor.toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const daysInMonth = new Date(
    Date.UTC(monthAnchor.getUTCFullYear(), monthAnchor.getUTCMonth() + 1, 0),
  ).getUTCDate();
  // Monday first, like the weekday header row.
  const leading = (monthAnchor.getUTCDay() + 6) % 7;
  const monthCells: (string | null)[] = [];
  for (let pad = 0; pad < leading; pad += 1) monthCells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    monthCells.push(
      new Date(Date.UTC(monthAnchor.getUTCFullYear(), monthAnchor.getUTCMonth(), day))
        .toISOString()
        .slice(0, 10),
    );
  }
  while (monthCells.length % 7 !== 0) monthCells.push(null);
  const byDay = new Map<string, SocialPost[]>();
  for (const post of upcoming) {
    const day = (post.scheduledAt ?? "").slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), post]);
  }

  async function run(key: string, payload: Record<string, unknown>) {
    setBusy(key);
    try {
      return await mutate(payload);
    } finally {
      setBusy(null);
    }
  }

  function fieldValue(platform: SocialPlatform, key: string): string {
    return connectionFields[`${platform}.${key}`] ?? "";
  }

  function setFieldValue(platform: SocialPlatform, key: string, value: string): void {
    setConnectionFields((current) => ({ ...current, [`${platform}.${key}`]: value }));
  }

  async function connect(channel: SocialChannel) {
    const key = `connect-${channel.platform}`;
    setBusy(key);
    try {
      const payload: Record<string, unknown> = { type: "social.connect", platform: channel.platform };
      for (const field of channel.fields) {
        payload[field.key] = fieldValue(channel.platform, field.key);
      }
      const result = await mutate(payload);
      if (result?.ok) {
        setConnecting(null);
        setConnectionFields((current) => {
          const next = { ...current };
          for (const field of channel.fields) delete next[`${channel.platform}.${field.key}`];
          return next;
        });
      }
    } finally {
      setBusy(null);
    }
  }

  // A moved post keeps its time of day. The date is the UTC date the calendar grid shows.
  async function movePost(post: SocialPost, dayKey: string) {
    const current = post.scheduledAt;
    if (!current) return;
    const next = `${dayKey}T${current.slice(11, 19)}.000Z`;
    if (next === current) return;
    setSelectedPost(null);
    await run(`move-${post.id}`, { type: "social.schedule", postId: post.id, when: next });
  }

  async function shiftPost(post: SocialPost, days: number) {
    const current = post.scheduledAt;
    if (!current) return;
    const at = new Date(current);
    at.setUTCDate(at.getUTCDate() + days);
    await movePost(post, at.toISOString().slice(0, 10));
  }

  // The newest rendered clip, so the video side of the app always has a face.
  const latestVideo = data.social.posts.find((post) => Boolean(post.mediaUrl));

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
              <Film className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-white">Video studio</h2>
              <p className="mt-0.5 max-w-md text-[11px] leading-4 text-[#7d968b]">
                {latestVideo
                  ? `Newest clip · ${SHORT[latestVideo.platform]} · ${latestVideo.status.replace("_", " ")}`
                  : "No video yet. Press make a video and the newest story becomes a 9:16 clip right here."}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy === "video-make"}
              onClick={() => void run("video-make", { type: "social.video" })}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-3.5 py-2 text-xs font-semibold text-[#04110b] transition hover:bg-emerald-300 disabled:opacity-60"
            >
              <Film className="h-3.5 w-3.5" />
              {busy === "video-make" ? "Making the video…" : "Make a video"}
            </button>
            <label className="flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-[11px] text-[#c7dbd1]">
              <input
                type="checkbox"
                checked={data.autopilot.settings.autoVideo}
                disabled={busy === "video-auto"}
                onChange={(event) =>
                  void run("video-auto", {
                    type: "autopilot.save",
                    autoVideo: event.target.checked,
                  })
                }
                className="h-3.5 w-3.5 accent-emerald-400"
              />
              Make videos automatically
            </label>
          </div>
        </div>

        {latestVideo?.mediaUrl ? (
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <div className="w-[203px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black">
              <video
                src={`${latestVideo.mediaUrl}#t=0.8`}
                controls
                playsInline
                preload="auto"
                className="h-[360px] w-full object-contain"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">
                Words on screen
              </p>
              <p className="mt-1 whitespace-pre-wrap text-[11px] leading-4 text-[#c7dbd1]">
                {latestVideo.body.slice(0, 420)}
              </p>
              <a
                href={latestVideo.mediaUrl}
                download
                className="mt-2 inline-block text-[11px] text-emerald-300 underline-offset-2 hover:underline"
              >
                Download the MP4
              </a>
            </div>
          </div>
        ) : null}

        {latestVideo?.mediaUrl ? (
          <div className="mt-3 border-t border-white/[0.06] pt-3">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">
              Techniques this renderer can use
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {VIDEO_TECHNIQUES.map((technique) => (
                <span
                  key={technique}
                  className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px] text-[#a9c2b5]"
                >
                  {technique}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <p className="mt-3 rounded-xl border border-dashed border-white/10 px-3 py-6 text-center text-[11px] text-[#6f8579]">
            No clip yet. A video needs a story, so run a research sweep first, then press make a video.
          </p>
        )}
      </Panel>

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
              {data.brand.colors ? (
                <div className="mt-2 flex items-center gap-1.5">
                  <span
                    className="h-4 w-4 rounded border border-white/20"
                    style={{ background: data.brand.colors.primary }}
                  />
                  <span className="font-mono text-[10px] text-[#a8c0b5]">
                    {data.brand.colors.primary}
                  </span>
                  <span className="text-[10px] text-[#6f8579]">card + video</span>
                </div>
              ) : (
                <p className="mt-2 text-[10px] leading-4 text-[#6f8579]">
                  No brand colour found on the site yet. Re-analyse to pick one up.
                </p>
              )}
              <form
                className="mt-2 flex flex-wrap items-center gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run("color", { type: "brand.color", color: colorHex });
                }}
              >
                <input
                  value={colorHex}
                  onChange={(event) => setColorHex(event.target.value)}
                  placeholder="#1f6feb"
                  aria-label="Brand colour"
                  className="w-24 rounded border border-white/10 bg-[#050806] px-2 py-1 font-mono text-[10px] text-white outline-none focus:border-emerald-300/40"
                />
                <button
                  type="submit"
                  disabled={busy === "color"}
                  className="rounded border border-white/10 px-2 py-1 text-[10px] font-medium text-[#c7dbd1] transition hover:bg-white/[0.05] disabled:opacity-60"
                >
                  {busy === "color" ? "Saving…" : "Set colour"}
                </button>
                {data.brand.colors ? (
                  <button
                    type="button"
                    onClick={() =>
                      void (async () => {
                        const result = await run("color-clear", { type: "brand.color", color: "" });
                        if (result?.ok) setColorHex("");
                      })()
                    }
                    className="text-[10px] text-[#7d968b] underline-offset-2 hover:text-white hover:underline"
                  >
                    Clear
                  </button>
                ) : null}
              </form>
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
        {data.brand ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label
              htmlFor="post-language"
              className="text-[10px] uppercase tracking-[0.14em] text-[#6f8579]"
            >
              Post language
            </label>
            <select
              id="post-language"
              value={postLanguage}
              disabled={busy === "language"}
              onChange={(event) => {
                const next = event.target.value;
                void (async () => {
                  const result = await run("language", {
                    type: "brand.language",
                    language: next,
                  });
                  if (result?.ok) setLanguageDraft(next);
                })();
              }}
              className="rounded border border-white/10 bg-[#050806] px-2 py-1 text-[11px] text-white outline-none focus:border-emerald-300/40 disabled:opacity-60"
            >
              {POST_LANGUAGES.map((name) => (
                <option key={name} value={name === "English" ? "" : name}>
                  {name}
                </option>
              ))}
            </select>
            <span className="text-[10px] leading-4 text-[#6f8579]">
              Every new post is written in this language. The brand brief carries it into each draft.
            </span>
          </div>
        ) : null}
        <p className="mt-2 text-[10px] leading-4 text-[#6f8579]">
          Reads up to 4 public pages on your domain. Page text is sent to your configured AI
          provider. It updates the shared voice profile and replaces the Brand knowledge entries;
          your own entries are kept.
        </p>
      </Panel>

      <Panel className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-[#c7dbd1]">
              <Radar className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-white">Live radar</h2>
              <p className="mt-0.5 max-w-xl text-[11px] leading-4 text-[#7d968b]">
                Watch your brand, competitors and topics. Each scan reads Bluesky, Reddit, Hacker
                News, Mastodon and Google News. No API key.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy === "radar"}
            onClick={() => void run("radar", { type: "radar.scan" })}
            className="inline-flex items-center gap-2 rounded-xl bg-white/[0.06] px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/[0.12] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy === "radar" ? "animate-spin" : ""}`} />
            {busy === "radar" ? "Scanning…" : "Scan now"}
          </button>
        </div>

        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!watchTerm.trim()) return;
            void (async () => {
              const result = await run("watch", {
                type: "radar.watch",
                term: watchTerm,
                kind: watchKind,
                workspaceId: target?.id,
              });
              if (result?.ok) setWatchTerm("");
            })();
          }}
        >
          <input
            value={watchTerm}
            onChange={(event) => setWatchTerm(event.target.value)}
            placeholder="brand name, competitor or topic"
            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#050806] px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-emerald-300/40"
          />
          <select
            value={watchKind}
            onChange={(event) => setWatchKind(event.target.value)}
            className="rounded-lg border border-white/10 bg-[#050806] px-2 py-1.5 text-[11px] text-[#d7e8df] outline-none"
          >
            <option value="brand">Brand</option>
            <option value="competitor">Competitor</option>
            <option value="topic">Topic</option>
          </select>
          <button
            type="submit"
            disabled={busy === "watch"}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400/15 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/25 disabled:opacity-60"
          >
            <Plus className="h-3 w-3" />
            Watch
          </button>
        </form>

        {data.social.radar.terms.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {data.social.radar.terms.map((term) => (
              <span
                key={term.id}
                className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-[#c7dbd1]"
              >
                <span className="text-[#6f8579]">{term.kind}</span>
                {term.term}
                <button
                  type="button"
                  aria-label={`Stop watching ${term.term}`}
                  onClick={() => void run(`unwatch-${term.id}`, { type: "radar.unwatch", termId: term.id })}
                  className="text-[#6f8579] transition hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-2 rounded-xl border border-dashed border-white/10 p-3 text-[11px] leading-5 text-[#7d968b]">
            Add your brand name first. The radar then shows live posts and headlines you can turn into
            a draft in one click.
          </p>
        )}

        <div className="mt-3 space-y-2">
          {data.social.radar.hits.slice(0, 8).map((hit) => (
            <article key={hit.id} className="rounded-xl border border-white/[0.07] bg-black/20 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[12px] font-medium leading-5 text-white">{hit.title}</p>
                  <p className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">
                    {hit.source} · {hit.term}
                    {hit.author ? ` · ${hit.author}` : ""} · {hit.publishedAt ?? hit.createdAt}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-sky-400/10 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
                  {hit.score}
                </span>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy === `hit-${hit.id}`}
                  onClick={() =>
                    void run(`hit-${hit.id}`, {
                      type: "radar.draft",
                      hitId: hit.id,
                      workspaceId: target?.id,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/25 disabled:opacity-60"
                >
                  <Sparkles className="h-3 w-3" />
                  {busy === `hit-${hit.id}` ? "Writing…" : "Draft 5 posts"}
                </button>
                <a
                  href={hit.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-[#7d968b] underline-offset-2 hover:text-white hover:underline"
                >
                  Open
                </a>
              </div>
            </article>
          ))}
        </div>
      </Panel>

      <Competitors workspaceId={target?.id} />

      <Panel className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Autopilot</h2>
            <p className="mt-0.5 max-w-2xl text-[11px] leading-4 text-[#7d968b]">
              Fills the next 7 days from your research and time slots.{" "}
              {data.autopilot.settings.lastResult
                ? `Last run ${data.autopilot.settings.lastRunAt ?? ""}: ${data.autopilot.settings.lastResult}`
                : "Not run yet."}
            </p>
          </div>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
              data.autopilot.settings.enabled
                ? "bg-emerald-400/10 text-emerald-200"
                : "bg-white/[0.06] text-[#8fa79c]"
            }`}
          >
            {data.autopilot.settings.enabled ? "On" : "Off"}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">
            Workspace
            <select
              value={autopilotWorkspace}
              onChange={(event) =>
                setAutopilotDraft((draft) => ({ ...draft, workspaceId: event.target.value }))
              }
              className="mt-1 block rounded-lg border border-white/10 bg-[#050806] px-2 py-1 text-[11px] text-[#c7dbd1] outline-none focus:border-emerald-300/40"
            >
              {data.workspaces.map((workspace) => (
                <option key={workspace.id} value={workspace.id}>
                  {workspace.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">
            Posts / week
            <input
              type="number"
              min={1}
              max={21}
              value={postsPerWeek}
              onChange={(event) =>
                setAutopilotDraft((draft) => ({ ...draft, postsPerWeek: event.target.value }))
              }
              className="mt-1 block w-20 rounded-lg border border-white/10 bg-[#050806] px-2 py-1 text-[11px] text-white outline-none focus:border-emerald-300/40"
            />
          </label>
          <label className="flex items-center gap-1.5 pb-1.5 text-[11px] text-[#c7dbd1]">
            <input
              type="checkbox"
              checked={requireApproval}
              onChange={(event) =>
                setAutopilotDraft((draft) => ({ ...draft, requireApproval: event.target.checked }))
              }
              className="h-3.5 w-3.5 accent-emerald-400"
            />
            Require my approval
          </label>
          <button
            type="button"
            disabled={busy === "autopilot-save"}
            onClick={() =>
              void run("autopilot-save", {
                type: "autopilot.save",
                enabled: !data.autopilot.settings.enabled,
                postsPerWeek: Number(postsPerWeek),
                requireApproval,
                workspaceId: autopilotWorkspace || undefined,
              })
            }
            className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition disabled:opacity-60 ${
              data.autopilot.settings.enabled
                ? "border border-white/10 text-[#c7dbd1] hover:bg-white/[0.05]"
                : "bg-emerald-400 text-[#04110b] hover:bg-emerald-300"
            }`}
          >
            {busy === "autopilot-save"
              ? "Saving…"
              : data.autopilot.settings.enabled
                ? "Pause autopilot"
                : "Enable autopilot"}
          </button>
          <button
            type="button"
            disabled={busy === "autopilot-run"}
            onClick={() => void run("autopilot-run", { type: "autopilot.run" })}
            className="rounded-lg border border-white/10 px-3 py-1.5 text-[11px] font-medium text-[#c7dbd1] transition hover:bg-white/[0.05] disabled:opacity-60"
          >
            {busy === "autopilot-run" ? "Filling the week…" : "Run now"}
          </button>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">
              Time slots · UTC
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {data.autopilot.slots.length === 0 ? (
                <span className="text-[11px] text-[#7d968b]">
                  No slots yet. Enable autopilot or add one below.
                </span>
              ) : (
                data.autopilot.slots.map((slot) => (
                  <span
                    key={slot.id}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] ${
                      slot.enabled
                        ? "border-white/10 bg-white/[0.05] text-[#d7e8df]"
                        : "border-white/5 text-[#6f8579]"
                    }`}
                  >
                    {SHORT[slot.platform] ?? slot.platform}
                    {" · "}
                    {WEEKDAYS[slot.weekday - 1] ?? "?"}{" "}
                    {String(slot.hour).padStart(2, "0")}:00
                    <button
                      type="button"
                      aria-label="Remove slot"
                      disabled={busy === `slot-${slot.id}`}
                      onClick={() => void run(`slot-${slot.id}`, { type: "slot.remove", slotId: slot.id })}
                      className="text-[#7d968b] transition hover:text-rose-300"
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <select
                value={slotPlatform}
                onChange={(event) => setSlotPlatform(event.target.value as SocialPlatform)}
                className="rounded-lg border border-white/10 bg-[#050806] px-2 py-1 text-[11px] text-[#c7dbd1] outline-none"
              >
                {data.social.channels.map((channel) => (
                  <option key={channel.platform} value={channel.platform}>
                    {channel.label}
                  </option>
                ))}
              </select>
              <select
                value={slotWeekday}
                onChange={(event) => setSlotWeekday(event.target.value)}
                className="rounded-lg border border-white/10 bg-[#050806] px-2 py-1 text-[11px] text-[#c7dbd1] outline-none"
              >
                {WEEKDAYS.map((day, index) => (
                  <option key={day} value={index + 1}>
                    {day}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                max={23}
                value={slotHour}
                onChange={(event) => setSlotHour(event.target.value)}
                aria-label="Hour UTC"
                className="w-16 rounded-lg border border-white/10 bg-[#050806] px-2 py-1 text-[11px] text-[#c7dbd1] outline-none"
              />
              <span className="text-[10px] text-[#6f8579]">:00 UTC</span>
              <button
                type="button"
                disabled={busy === "slot-add"}
                onClick={() =>
                  void run("slot-add", {
                    type: "slot.add",
                    platform: slotPlatform,
                    weekday: Number(slotWeekday),
                    hour: Number(slotHour),
                  })
                }
                className="rounded-lg bg-emerald-400/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/25 disabled:opacity-60"
              >
                Add slot
              </button>
            </div>
          </div>

          <div>
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">
              Waiting for approval · {pending.length}
            </p>
            <div className="mt-1.5 space-y-2">
              {pending.length === 0 ? (
                <span className="text-[11px] text-[#7d968b]">Nothing waiting.</span>
              ) : (
                pending.map((post) => (
                  <div
                    key={post.id}
                    className="rounded-xl border border-white/[0.07] bg-black/20 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] uppercase tracking-[0.14em] text-[#8fa79c]">
                        {post.platform} ·{" "}
                        {post.scheduledAt
                          ? new Date(post.scheduledAt).toISOString().slice(5, 16).replace("T", " ")
                          : "no slot"}{" "}
                        UTC
                      </span>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={busy === `approve-${post.id}`}
                          onClick={() =>
                            void run(`approve-${post.id}`, {
                              type: "social.approve",
                              postId: post.id,
                            })
                          }
                          className="rounded-lg bg-emerald-400/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 transition hover:bg-emerald-400/25 disabled:opacity-60"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busy === `discard-${post.id}`}
                          onClick={() =>
                            void run(`discard-${post.id}`, {
                              type: "social.discard",
                              postId: post.id,
                            })
                          }
                          className="rounded-lg border border-white/10 px-2 py-0.5 text-[10px] text-[#8fa79c] transition hover:text-rose-200 disabled:opacity-60"
                        >
                          Discard
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-[#c7dbd1]">
                      {post.body}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 border-t border-white/[0.06] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setMonthOffset((value) => value - 1)}
                className="grid h-6 w-6 place-items-center rounded-md border border-white/10 text-[#c7dbd1] transition hover:bg-white/[0.06]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <p className="min-w-[9rem] text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">
                {monthLabel} · {upcoming.length} scheduled
              </p>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => setMonthOffset((value) => value + 1)}
                className="grid h-6 w-6 place-items-center rounded-md border border-white/10 text-[#c7dbd1] transition hover:bg-white/[0.06]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              {monthOffset !== 0 ? (
                <button
                  type="button"
                  onClick={() => setMonthOffset(0)}
                  className="text-[10px] text-emerald-300 underline-offset-2 hover:underline"
                >
                  This month
                </button>
              ) : null}
            </div>
            {pending.length > 0 && (
              <button
                type="button"
                disabled={busy === "approve-all"}
                onClick={() => void run("approve-all", { type: "autopilot.approveAll" })}
                className="rounded-lg bg-emerald-400/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-200 transition hover:bg-emerald-400/25 disabled:opacity-60"
              >
                {busy === "approve-all" ? "Approving…" : `Approve all ${pending.length}`}
              </button>
            )}
          </div>
          <div className="mt-2 grid grid-cols-7 gap-1">
            {WEEKDAYS.map((day) => (
              <span
                key={day}
                className="px-1 text-[9px] uppercase tracking-[0.14em] text-[#6f8579]"
              >
                {day}
              </span>
            ))}
            {monthCells.map((cell, cellIndex) => (
              <div
                key={cell ?? `empty-${cellIndex}`}
                onDragOver={(event) => {
                  if (cell) event.preventDefault();
                }}
                onDrop={(event) => {
                  if (!cell) return;
                  event.preventDefault();
                  const id = event.dataTransfer.getData("text/plain");
                  const post = upcoming.find((item) => item.id === id);
                  if (post) void movePost(post, cell);
                }}
                className={`min-h-[76px] rounded-lg border p-1 ${
                  cell ? "border-white/[0.07] bg-black/20" : "border-transparent"
                }`}
              >
                {cell ? (
                  <>
                    <span className="block text-[9px] text-[#6f8579]">
                      {Number(cell.slice(8, 10))}
                    </span>
                    <div className="mt-0.5 space-y-0.5">
                      {(byDay.get(cell) ?? []).map((post) => {
                        const Icon = ICONS[post.platform];
                        return (
                          <div key={post.id}>
                            <button
                              type="button"
                              draggable
                              onDragStart={(event) => {
                                event.dataTransfer.setData("text/plain", post.id);
                                event.dataTransfer.effectAllowed = "move";
                              }}
                              onClick={() =>
                                setSelectedPost(selectedPost === post.id ? null : post.id)
                              }
                              title={`${post.status} · ${SHORT[post.platform]} at ${(
                                post.scheduledAt ?? ""
                              ).slice(11, 16)} UTC`}
                              className={`flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[9px] ${
                                post.status === "pending_review"
                                  ? "bg-amber-400/10 text-amber-100"
                                  : "bg-white/[0.06] text-[#d7e8df]"
                              }`}
                            >
                              <Icon className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate">
                                {(post.scheduledAt ?? "").slice(11, 16)} {SHORT[post.platform]}
                              </span>
                            </button>
                            {selectedPost === post.id ? (
                              <div className="mt-0.5 flex gap-0.5">
                                <button
                                  type="button"
                                  aria-label={`Move the ${SHORT[post.platform]} post one day earlier`}
                                  onClick={() => void shiftPost(post, -1)}
                                  className="flex-1 rounded bg-white/[0.08] px-1 text-[9px] text-[#d7e8df] transition hover:bg-white/[0.14]"
                                >
                                  ←
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Move the ${SHORT[post.platform]} post one day later`}
                                  onClick={() => void shiftPost(post, 1)}
                                  className="flex-1 rounded bg-white/[0.08] px-1 text-[9px] text-[#d7e8df] transition hover:bg-white/[0.14]"
                                >
                                  →
                                </button>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : null}
              </div>
            ))}
          </div>
          {upcoming.length === 0 ? (
            <span className="mt-2 block text-[11px] text-[#7d968b]">
              Nothing is scheduled yet. Approve a draft or pick a time on a post to fill the
              calendar.
            </span>
          ) : null}
        </div>
      </Panel>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {data.social.channels.map((channel) => {
          const Icon = ICONS[channel.platform];
          const open = connecting === channel.platform;
          const expired =
            channel.connected && channel.expiresIn !== undefined && channel.expiresIn <= 0;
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
                      {channel.connected
                        ? channel.handle
                          ? `@${channel.handle}`
                          : "Connected"
                        : "Not connected"}
                    </p>
                    {channel.connected && channel.expiresIn !== undefined ? (
                      <p
                        className={`text-[10px] ${
                          channel.expiresIn <= 7 ? "text-amber-200" : "text-[#6f8579]"
                        }`}
                      >
                        {channel.expiresIn <= 0
                          ? "Token expired · connect again"
                          : `Token valid ${channel.expiresIn} more days`}
                      </p>
                    ) : null}
                  </div>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    expired
                      ? "bg-amber-400/10 text-amber-200"
                      : channel.connected
                        ? "bg-emerald-400/10 text-emerald-200"
                        : "bg-white/[0.06] text-[#8fa79c]"
                  }`}
                >
                  {expired ? "Token expired" : channel.connected ? "Live" : "Off"}
                </span>
              </div>
              <p className="mt-3 text-[11px] leading-4 text-[#7d968b]">{channel.note}</p>

              <ol className="mt-2 space-y-1">
                {channel.setup.map((step, index) => (
                  <li key={step} className="text-[10px] leading-4 text-[#7d968b]">
                    <span className="text-emerald-300">{index + 1}.</span> {step}
                  </li>
                ))}
              </ol>
              <a
                href={channel.docs}
                target="_blank"
                rel="noreferrer"
                className="mt-1.5 inline-block text-[10px] text-[#8fa79c] underline-offset-2 hover:text-white hover:underline"
              >
                Official setup guide
              </a>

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
                  {channel.fields.map((field) => (
                    <label key={field.key} className="block">
                      <span className="mb-0.5 block text-[10px] uppercase tracking-[0.14em] text-[#6f8579]">
                        {field.label}
                        {field.optional ? " · optional" : ""}
                      </span>
                      <input
                        value={fieldValue(channel.platform, field.key)}
                        onChange={(event) =>
                          setFieldValue(channel.platform, field.key, event.target.value)
                        }
                        type={field.secret ? "password" : "text"}
                        placeholder={field.placeholder}
                        className="w-full rounded-lg border border-white/10 bg-[#050806] px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-emerald-300/40"
                      />
                      {field.hint ? (
                        <span className="mt-0.5 block text-[10px] leading-4 text-[#6f8579]">
                          {field.hint}
                        </span>
                      ) : null}
                    </label>
                  ))}
                  <button
                    type="button"
                    disabled={busy === `connect-${channel.platform}`}
                    onClick={() => void connect(channel)}
                    className="w-full rounded-lg bg-emerald-400/90 px-2.5 py-1.5 text-[11px] font-semibold text-[#04110b] transition hover:bg-emerald-300 disabled:opacity-60"
                  >
                    {busy === `connect-${channel.platform}` ? "Saving…" : "Save connection"}
                  </button>
                  <p className="text-[10px] leading-4 text-[#6f8579]">
                    Keys are stored server-side and never sent back to the browser.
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
                  <div className="mt-2 flex flex-wrap items-center gap-2">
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
                      {busy === `draft-${item.id}` ? "Writing…" : "Draft 5 posts"}
                    </button>
                    <button
                      type="button"
                      disabled={busy === `hooks-${item.id}`}
                      onClick={() =>
                        void run(`hooks-${item.id}`, { type: "social.hooks", researchId: item.id })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-white/[0.12] disabled:opacity-60"
                    >
                      <Zap className="h-3 w-3" />
                      {busy === `hooks-${item.id}` ? "Testing…" : "Test 5 hooks"}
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
                  {data.social.hooks.filter((hook) => hook.researchId === item.id).length > 0 ? (
                    <ol className="mt-2 space-y-1 border-t border-white/[0.06] pt-2">
                      {data.social.hooks
                        .filter((hook) => hook.researchId === item.id)
                        .map((hook) => (
                          <li key={hook.id} className="flex items-start justify-between gap-2">
                            <span className="text-[11px] leading-4 text-[#d7e8df]">{hook.hook}</span>
                            <span className="shrink-0 rounded-full bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#a8c0b5]">
                              {hook.score}
                            </span>
                          </li>
                        ))}
                    </ol>
                  ) : null}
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
                Nothing drafted yet. Pick a story idea and draft the X, Facebook, TikTok, Instagram
                and YouTube versions in one pass.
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

                    {post.cardUrls && post.cardUrls.length > 0 ? (
                      <div className="mt-2 space-y-1.5">
                        <div className="flex gap-1.5 overflow-x-auto pb-1">
                          {post.cardUrls.map((url, index) => (
                            <a
                              key={url}
                              href={`${url}&download=1`}
                              download
                              title={`Download card ${index + 1} (PNG)`}
                              className="shrink-0"
                            >
                              <img
                                src={url}
                                alt={`Carousel card ${index + 1} for the ${post.platform} post`}
                                className="h-24 w-auto rounded-md border border-white/10"
                              />
                            </a>
                          ))}
                        </div>
                        <span className="block text-[10px] text-emerald-300">
                          {post.cardUrls.length} PNG cards · 1080×1350 · tap to download
                        </span>
                      </div>
                    ) : null}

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
                      {data.social.channels.find((channel) => channel.platform === post.platform)
                        ?.video ? (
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

                      <select
                        value={cardTemplate}
                        onChange={(event) => setCardTemplate(event.target.value)}
                        aria-label="Card layout"
                        className="rounded-lg border border-white/10 bg-[#050806] px-2 py-1 text-[11px] text-[#c7dbd1] outline-none focus:border-emerald-300/40"
                      >
                        {CARD_LAYOUTS.map((layout) => (
                          <option key={layout.id} value={layout.id}>
                            {layout.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy === `card-${post.id}`}
                        onClick={() =>
                          void run(`card-${post.id}`, {
                            type: "social.card",
                            postId: post.id,
                            template: cardTemplate,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] font-medium text-[#c7dbd1] transition hover:bg-white/[0.05] disabled:opacity-60"
                      >
                        <Sparkles className="h-3 w-3" />
                        {busy === `card-${post.id}`
                          ? "Drawing…"
                          : post.cardUrls && post.cardUrls.length > 0
                            ? "Re-make 5 cards"
                            : "Make 5 cards"}
                      </button>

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

                    {post.platform === "instagram" ? (
                      <p className="mt-2 text-[10px] leading-4 text-[#6f8579]">
                        Instagram posts the Reel when a video is rendered, otherwise the 5 cards. A
                        Reel can take up to 30 seconds to process before it publishes.
                      </p>
                    ) : null}
                  </article>
                );
              })
            )}
          </div>
        </Panel>
      </div>

      <Panel className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-[#c7dbd1]">
              <Link2 className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-white">Outbound webhook</h2>
              <p className="mt-0.5 max-w-xl text-[11px] leading-4 text-[#7d968b]">
                Send every published post to Zapier, Make, n8n or your own endpoint. No paid
                connector. A failed call never blocks a publish.
              </p>
            </div>
          </div>
          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-[#8fa79c]">
            {data.social.webhookUrl ? "on" : "off"}
          </span>
        </div>
        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run("webhook", { type: "integration.save", url: webhook });
          }}
        >
          <input
            value={webhook}
            onChange={(event) => setWebhook(event.target.value)}
            placeholder="https://hooks.example.com/marketing"
            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#050806] px-2.5 py-1.5 text-[11px] text-white outline-none focus:border-emerald-300/40"
          />
          <button
            type="submit"
            disabled={busy === "webhook"}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400/15 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/25 disabled:opacity-60"
          >
            <Zap className="h-3 w-3" />
            Save
          </button>
          {data.social.webhookUrl ? (
            <button
              type="button"
              onClick={() =>
                void (async () => {
                  const result = await run("webhook-off", { type: "integration.remove" });
                  if (result?.ok) setWebhook("");
                })()
              }
              className="rounded-lg border border-white/10 px-3 py-1.5 text-[11px] font-medium text-[#c7dbd1] transition hover:bg-white/[0.05]"
            >
              Remove
            </button>
          ) : null}
        </form>
        <p className="mt-2 text-[10px] leading-4 text-[#6f8579]">
          The request carries event <span className="font-mono">post.published</span> with the
          platform, post id, public URL and body. Public http(s) URLs only. Private and local
          addresses are rejected.
        </p>
      </Panel>

      <p className="text-[11px] leading-5 text-[#6f8579]">
        Research uses public RSS feeds only. Drafts are written from those feeds. Hook variants
        are generated from a stored post. The radar scan needs no API key. Video rendering runs
        locally with ffmpeg — no third-party render service.
        {data.social.videoEnabled ? "" : " Video rendering is unavailable on this server."}
      </p>
    </div>
  );
}
