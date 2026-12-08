import { readFile } from "node:fs/promises";
import path from "node:path";
import type { SocialPlatform } from "@/lib/types";
import { all, execute, one } from "./db";
import { newId } from "./crypto";
import { logAudit, spendCredits } from "./guard";
import { chatJson } from "./llm";
import { renderVideo, videoBinaryAvailable } from "./video";

export type ActionOutcome = { ok: true; message: string } | { ok: false; error: string };

export const SOCIAL_DRAFT_COST = 4;

export const PLATFORM_CHANNELS: {
  platform: SocialPlatform;
  label: string;
  limit: number;
  note: string;
}[] = [
  {
    platform: "x",
    label: "X",
    limit: 280,
    note: "Needs an X API key with post write access. X bills per post, so posting is not free.",
  },
  {
    platform: "facebook",
    label: "Facebook Page",
    limit: 63_206,
    note: "Needs a Page access token with pages_manage_posts for a Page you admin.",
  },
  {
    platform: "tiktok",
    label: "TikTok",
    limit: 2_200,
    note: "Needs a TikTok Content Posting app. Unaudited apps can only post private (self-only) videos.",
  },
];

type AccountRow = {
  id: string;
  workspace_id: string | null;
  platform: string;
  handle: string;
  external_id: string;
  access_token: string;
  status: string;
};

type PostRow = {
  id: string;
  account_id: string;
  workspace_id: string;
  platform: string;
  body: string;
  script_json: string;
  research_id: string | null;
  status: string;
  scheduled_at: string | null;
  media_path: string | null;
  error: string | null;
};

function isPlatform(value: string): value is SocialPlatform {
  return PLATFORM_CHANNELS.some((channel) => channel.platform === value);
}

function limitFor(platform: SocialPlatform): number {
  return PLATFORM_CHANNELS.find((channel) => channel.platform === platform)?.limit ?? 2_200;
}

function parseRecord(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

type ComposeReply = {
  x?: unknown;
  facebook?: unknown;
  tiktok?: unknown;
  hook?: unknown;
  beats?: unknown;
  cta?: unknown;
};

export type SocialScript = { hook: string; beats: string[]; cta: string };

function scriptFrom(reply: ComposeReply, fallback: string): SocialScript {
  const hook = typeof reply.hook === "string" && reply.hook.trim() ? reply.hook.trim() : fallback;
  const beats = Array.isArray(reply.beats)
    ? reply.beats
        .filter((beat): beat is string => typeof beat === "string" && beat.trim().length > 0)
        .slice(0, 5)
    : [];
  const cta = typeof reply.cta === "string" && reply.cta.trim() ? reply.cta.trim() : "Read the full story";
  return {
    hook: hook.slice(0, 160),
    beats: beats.length > 0 ? beats.map((beat) => beat.slice(0, 220)) : [fallback.slice(0, 220)],
    cta: cta.slice(0, 120),
  };
}

export async function composeSocialPosts(
  accountId: string,
  actor: string,
  researchId: string,
  workspaceId?: string,
): Promise<ActionOutcome> {
  const research = one<{
    id: string;
    workspace_id: string;
    title: string;
    url: string;
    source: string;
    summary: string;
    angle: string;
  }>(
    "SELECT id, workspace_id, title, url, source, summary, angle FROM research_items WHERE id = ? AND account_id = ?",
    [researchId, accountId],
  );
  if (!research) return { ok: false, error: "That research idea no longer exists." };

  const workspace = one<{ id: string; name: string }>(
    "SELECT id, name FROM workspaces WHERE id = ? AND account_id = ?",
    [workspaceId || research.workspace_id, accountId],
  );
  if (!workspace) return { ok: false, error: "Workspace not found." };

  const blocked = spendCredits(
    accountId,
    workspace.id,
    SOCIAL_DRAFT_COST,
    "social",
    "Social post draft",
  );
  if (blocked) return { ok: false, error: blocked };

  const voice = one<{ tones_json: string; banned_json: string }>(
    "SELECT tones_json, banned_json FROM voice_profiles WHERE account_id = ?",
    [accountId],
  );
  const tones = parseRecord(voice?.tones_json ?? "{}");
  const banned = (() => {
    try {
      const parsed = JSON.parse(voice?.banned_json ?? "[]") as unknown;
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
    } catch {
      return [];
    }
  })();
  const knowledge = all<{ title: string; content: string }>(
    "SELECT title, content FROM knowledge WHERE account_id = ? ORDER BY created_at ASC LIMIT 5",
    [accountId],
  );

  const system = [
    `You write social posts for ${workspace.name}.`,
    "Ground every claim in the supplied story and approved knowledge. Never invent numbers, quotes or customers.",
    "Return JSON only with keys: x (string, at most 280 characters), facebook (string, 2 short paragraphs), tiktok (string caption, at most 2200 characters), hook (string, at most 90 characters), beats (array of 3 to 5 short sentences), cta (string, at most 60 characters).",
    `Tone targets: ${Object.entries(tones)
      .map(([name, value]) => `${name} ${value}/100`)
      .join(", ") || "confident, warm"}.`,
    `Banned phrases: ${banned.length > 0 ? banned.join(", ") : "none"}.`,
    knowledge.length > 0
      ? `Approved knowledge:\n${knowledge.map((item) => `- ${item.title}: ${item.content}`).join("\n")}`
      : "",
    "Hooks must earn the first second. Beats must each stand alone on screen.",
  ]
    .filter(Boolean)
    .join("\n");

  const user = [
    `Story: ${research.title}`,
    `Source: ${research.source}`,
    research.summary ? `Summary: ${research.summary}` : "",
    research.angle ? `Angle: ${research.angle}` : "",
    "Write platform-native copy, not one caption copy-pasted three times.",
  ]
    .filter(Boolean)
    .join("\n");

  const reply = await chatJson<ComposeReply>(system, user);
  const data: ComposeReply = reply.ok ? reply.data : {};
  const provider = reply.ok ? reply.provider : "local";

  const fallbackHook = research.title.slice(0, 90);
  const fallbackBody = `${research.title}. ${research.angle || research.summary || ""} ${
    research.source ? `Source: ${research.source}.` : ""
  }`.trim();

  const bodies: Record<SocialPlatform, string> = {
    x: (typeof data.x === "string" && data.x.trim() ? data.x : fallbackBody).slice(0, 280),
    facebook: (typeof data.facebook === "string" && data.facebook.trim()
      ? data.facebook
      : `${fallbackBody}\n\nWhat do you think?`).slice(0, 63_206),
    tiktok: (typeof data.tiktok === "string" && data.tiktok.trim() ? data.tiktok : fallbackBody).slice(
      0,
      2_200,
    ),
  };
  const script = scriptFrom(data, fallbackHook);
  const now = new Date().toISOString();

  for (const channel of PLATFORM_CHANNELS) {
    execute(
      `INSERT INTO social_posts
        (id, account_id, workspace_id, platform, body, script_json, research_id, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`,
      [
        newId("soc"),
        accountId,
        workspace.id,
        channel.platform,
        bodies[channel.platform],
        JSON.stringify(script),
        research.id,
        now,
        now,
      ],
    );
  }

  logAudit(
    accountId,
    workspace.id,
    `Drafted 3 social posts from “${research.title.slice(0, 60)}”`,
    actor,
    "auto",
    research.id,
  );

  return { ok: true, message: `Drafted X, Facebook and TikTok posts · ${provider}` };
}

export async function renderSocialVideoAction(
  accountId: string,
  actor: string,
  postId: string,
): Promise<ActionOutcome> {
  const post = one<PostRow>(
    "SELECT id, account_id, workspace_id, platform, body, script_json, research_id, status, scheduled_at, media_path, error FROM social_posts WHERE id = ? AND account_id = ?",
    [postId, accountId],
  );
  if (!post) return { ok: false, error: "Post not found." };
  if (post.platform !== "tiktok") {
    return { ok: false, error: "Only the TikTok draft carries a video script." };
  }
  if (!videoBinaryAvailable()) {
    return { ok: false, error: "Video rendering is unavailable: no ffmpeg binary on this server." };
  }

  const workspace = one<{ accent: string }>(
    "SELECT accent FROM workspaces WHERE id = ?",
    [post.workspace_id],
  );
  const scriptRecord = parseRecord(post.script_json);
  const script: SocialScript = scriptFrom(scriptRecord, post.body.split(/[.\n]/)[0] || post.body);
  const rendered = await renderVideo(post.id, script, workspace?.accent ?? "#6bffb8");
  if (!rendered.ok) return { ok: false, error: rendered.error };

  execute("UPDATE social_posts SET media_path = ?, updated_at = ? WHERE id = ?", [
    rendered.file,
    new Date().toISOString(),
    post.id,
  ]);
  logAudit(accountId, post.workspace_id, `Rendered ${Math.round(rendered.duration)}s TikTok video`, actor, "auto", post.id);

  return {
    ok: true,
    message: `Rendered a ${Math.round(rendered.duration)}s vertical video (${Math.round(
      rendered.bytes / 1024,
    )} KB).`,
  };
}

export function scheduleSocialPost(
  accountId: string,
  actor: string,
  postId: string,
  when: string,
): ActionOutcome {
  const post = one<PostRow>(
    "SELECT id, account_id, workspace_id, platform, body, script_json, research_id, status, scheduled_at, media_path, error FROM social_posts WHERE id = ? AND account_id = ?",
    [postId, accountId],
  );
  if (!post) return { ok: false, error: "Post not found." };
  if (post.status === "posted") return { ok: false, error: "That post has already gone out." };
  const at = new Date(when);
  if (Number.isNaN(at.getTime())) return { ok: false, error: "Choose a valid date and time." };
  if (at.getTime() < Date.now() - 60_000) return { ok: false, error: "Pick a time in the future." };

  execute("UPDATE social_posts SET status = 'scheduled', scheduled_at = ?, error = NULL, updated_at = ? WHERE id = ?", [
    at.toISOString(),
    new Date().toISOString(),
    post.id,
  ]);
  logAudit(
    accountId,
    post.workspace_id,
    `Scheduled ${post.platform} post for ${at.toISOString().slice(0, 16).replace("T", " ")} UTC`,
    actor,
    "auto",
    post.id,
  );
  return { ok: true, message: `Scheduled for ${at.toISOString().slice(0, 16).replace("T", " ")} UTC.` };
}

function graphError(body: unknown): string {
  if (typeof body === "object" && body !== null && "error" in body) {
    const error = (body as { error?: { message?: string } }).error;
    if (error?.message) return error.message.slice(0, 220);
  }
  return "provider rejected the request";
}

type PublishResult =
  | { ok: true; message: string; externalId?: string; url?: string }
  | { ok: false; error: string };

async function postToX(token: string, body: string): Promise<PublishResult> {
  try {
    const response = await fetch("https://api.x.com/2/tweets", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: body }),
      signal: AbortSignal.timeout(15_000),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      data?: { id?: string };
      detail?: string;
      title?: string;
    };
    if (!response.ok || !payload.data?.id) {
      const reason = payload.detail ?? payload.title ?? `http_${response.status}`;
      return { ok: false, error: `X rejected the post: ${String(reason).slice(0, 200)}` };
    }
    return {
      ok: true,
      message: "Posted to X.",
      externalId: payload.data.id,
      url: `https://x.com/i/web/status/${payload.data.id}`,
    };
  } catch (error) {
    return {
      ok: false,
      error: `X request failed: ${error instanceof Error ? error.message : "network error"}`,
    };
  }
}

async function postToFacebook(
  token: string,
  pageId: string,
  body: string,
): Promise<PublishResult> {
  if (!pageId) return { ok: false, error: "This Facebook connection has no Page ID." };
  try {
    const response = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/feed`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ message: body, access_token: token }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };
    if (!response.ok || !payload.id) {
      return { ok: false, error: `Facebook rejected the post: ${graphError(payload)}` };
    }
    return {
      ok: true,
      message: "Posted to the Facebook Page.",
      externalId: payload.id,
      url: `https://www.facebook.com/${payload.id}`,
    };
  } catch (error) {
    return {
      ok: false,
      error: `Facebook request failed: ${error instanceof Error ? error.message : "network error"}`,
    };
  }
}

async function postToTikTok(
  token: string,
  mediaPath: string,
  caption: string,
): Promise<PublishResult> {
  if (!mediaPath) return { ok: false, error: "Render the TikTok video before publishing." };
  const file = path.join(process.cwd(), ".data", "social", path.basename(mediaPath));
  let bytes: Buffer;
  try {
    bytes = await readFile(file);
  } catch {
    return { ok: false, error: "The rendered video file is missing. Render it again." };
  }

  try {
    const initResponse = await fetch("https://open.tiktokapis.com/v2/post/publish/video/init/", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        post_info: {
          title: caption.slice(0, 2_200),
          privacy_level: "SELF_ONLY",
          disable_comment: false,
          disable_duet: false,
          disable_stitch: false,
        },
        source_info: {
          source: "FILE_UPLOAD",
          video_size: bytes.byteLength,
          chunk_size: bytes.byteLength,
          total_chunk_count: 1,
        },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const initPayload = (await initResponse.json().catch(() => ({}))) as {
      data?: { publish_id?: string; upload_url?: string };
      error?: { code?: string; message?: string };
    };
    if (!initResponse.ok || !initPayload.data?.upload_url) {
      const why = initPayload.error?.message ?? initPayload.error?.code ?? `http_${initResponse.status}`;
      return { ok: false, error: `TikTok rejected the upload: ${String(why).slice(0, 200)}` };
    }

    const upload = await fetch(initPayload.data.upload_url, {
      method: "PUT",
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(bytes.byteLength),
        "Content-Range": `bytes 0-${bytes.byteLength - 1}/${bytes.byteLength}`,
      },
      body: new Uint8Array(bytes),
      signal: AbortSignal.timeout(60_000),
    });
    if (!upload.ok) {
      return { ok: false, error: `TikTok upload failed with status ${upload.status}.` };
    }
    return {
      ok: true,
      message:
        "Uploaded to TikTok as a private (self-only) draft. Unaudited apps cannot post publicly.",
      externalId: initPayload.data.publish_id,
    };
  } catch (error) {
    return {
      ok: false,
      error: `TikTok request failed: ${error instanceof Error ? error.message : "network error"}`,
    };
  }
}

export async function publishSocialPost(
  accountId: string,
  actor: string,
  postId: string,
): Promise<ActionOutcome> {
  const post = one<PostRow>(
    "SELECT id, account_id, workspace_id, platform, body, script_json, research_id, status, scheduled_at, media_path, error FROM social_posts WHERE id = ? AND account_id = ?",
    [postId, accountId],
  );
  if (!post) return { ok: false, error: "Post not found." };
  if (post.status === "posted") return { ok: false, error: "That post already went out." };
  if (!isPlatform(post.platform)) return { ok: false, error: "Unknown platform on this post." };

  const channel = PLATFORM_CHANNELS.find((item) => item.platform === post.platform);
  const connection = one<AccountRow>(
    "SELECT id, workspace_id, platform, handle, external_id, access_token, status FROM social_accounts WHERE account_id = ? AND platform = ?",
    [accountId, post.platform],
  );
  if (!connection || !connection.access_token) {
    execute("UPDATE social_posts SET status = 'blocked', error = ?, updated_at = ? WHERE id = ?", [
      `Connect a ${channel?.label ?? post.platform} account first.`,
      new Date().toISOString(),
      post.id,
    ]);
    return {
      ok: false,
      error: `No ${channel?.label ?? post.platform} account is connected. Add one in Social → Connections.`,
    };
  }

  const body = post.body.slice(0, limitFor(post.platform));
  const result =
    post.platform === "x"
      ? await postToX(connection.access_token, body)
      : post.platform === "facebook"
        ? await postToFacebook(connection.access_token, connection.external_id, body)
        : await postToTikTok(connection.access_token, post.media_path ?? "", body);

  const now = new Date().toISOString();
  if (!result.ok) {
    execute("UPDATE social_posts SET status = 'failed', error = ?, updated_at = ? WHERE id = ?", [
      result.error.slice(0, 400),
      now,
      post.id,
    ]);
    logAudit(accountId, post.workspace_id, `Failed to publish ${post.platform} post`, actor, "failed", post.id);
    return { ok: false, error: result.error };
  }

  execute(
    "UPDATE social_posts SET status = 'posted', posted_at = ?, external_id = ?, external_url = ?, error = NULL, updated_at = ? WHERE id = ?",
    [now, result.externalId ?? null, result.url ?? null, now, post.id],
  );
  logAudit(accountId, post.workspace_id, `Published ${post.platform} post`, actor, "sent", post.id);

  return { ok: true, message: result.message };
}

export function connectSocialAccount(
  accountId: string,
  actor: string,
  input: { platform: string; handle: string; externalId: string; token: string },
): ActionOutcome {
  if (!isPlatform(input.platform)) return { ok: false, error: "Choose X, Facebook or TikTok." };
  if (!input.token.trim()) return { ok: false, error: "Paste an access token for this account." };
  if (!input.handle.trim()) return { ok: false, error: "Add the account handle." };
  if (input.platform === "facebook" && !input.externalId.trim()) {
    return { ok: false, error: "Facebook needs the numeric Page ID as well as the token." };
  }

  const now = new Date().toISOString();
  execute(
    `INSERT INTO social_accounts
      (id, account_id, workspace_id, platform, handle, external_id, access_token, status, created_at, updated_at)
     VALUES (?, ?, NULL, ?, ?, ?, ?, 'connected', ?, ?)
     ON CONFLICT(account_id, platform) DO UPDATE SET
       handle = excluded.handle,
       external_id = excluded.external_id,
       access_token = excluded.access_token,
       status = 'connected',
       updated_at = excluded.updated_at`,
    [
      newId("soca"),
      accountId,
      input.platform,
      input.handle.trim().slice(0, 80),
      input.externalId.trim().slice(0, 80),
      input.token.trim(),
      now,
      now,
    ],
  );

  const label = PLATFORM_CHANNELS.find((item) => item.platform === input.platform)?.label ?? input.platform;
  logAudit(accountId, null, `Connected ${label} account @${input.handle.trim().slice(0, 40)}`, actor, "updated", null);
  return { ok: true, message: `${label} connected as @${input.handle.trim()}.` };
}

export function disconnectSocialAccount(
  accountId: string,
  actor: string,
  platform: string,
): ActionOutcome {
  if (!isPlatform(platform)) return { ok: false, error: "Unknown platform." };
  execute("DELETE FROM social_accounts WHERE account_id = ? AND platform = ?", [accountId, platform]);
  logAudit(accountId, null, `Disconnected ${platform} account`, actor, "updated", null);
  return { ok: true, message: `${platform} disconnected.` };
}

export async function processDueSocialPosts(limit = 10): Promise<number> {
  const due = all<{ id: string; account_id: string }>(
    `SELECT id, account_id FROM social_posts
     WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?
     ORDER BY scheduled_at ASC LIMIT ?`,
    [new Date().toISOString(), limit],
  );

  let published = 0;
  for (const post of due) {
    const result = await publishSocialPost(post.account_id, "Scheduler", post.id);
    if (result.ok) published += 1;
  }
  return published;
}
