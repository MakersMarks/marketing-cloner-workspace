import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ChannelField, SocialPlatform } from "@/lib/types";
import { all, execute, one, transaction } from "./db";
import { newId, newToken } from "./crypto";
import { logAudit, spendCredits } from "./guard";
import { chatJson } from "./llm";
import { brandBrief, getBrand } from "./brand";
import { ANGLES, HOOK_TYPES, angleMenu, hookMenu, playbookBrief } from "./playbook";
import { renderVideo, videoBinaryAvailable } from "./video";
import { CAROUSEL_SIZE, jpegCard } from "./graphics";
import { fireWebhook } from "./integrations";
import { appendHashtags, buildHashtags, stripHashtags } from "./hashtags";

export type ActionOutcome = { ok: true; message: string } | { ok: false; error: string };

export const SOCIAL_DRAFT_COST = 4;
export const HOOK_COST = 1;

export type { ChannelField };

export type PlatformChannel = {
  platform: SocialPlatform;
  label: string;
  short: string;
  limit: number;
  note: string;
  /** True when this channel publishes a rendered vertical video. */
  video: boolean;
  docs: string;
  setup: string[];
  fields: ChannelField[];
};

const HANDLE: ChannelField = { key: "handle", label: "Handle", placeholder: "@yourhandle", optional: true };

/**
 * Five channels. The setup steps are the real one-time requirements of each platform API.
 * Several platforms must fetch the media themselves, so they need a public https address.
 */
export const PLATFORM_CHANNELS: PlatformChannel[] = [
  {
    platform: "x",
    label: "X",
    short: "X",
    limit: 280,
    note: "Needs an X API key with post write access. X bills per post, so posting is not free.",
    video: false,
    docs: "https://docs.x.com/x-api/posts/create-post",
    setup: [
      "Open a developer account, create an app and give it read and write permission.",
      "Copy the user access token and secret for the account that posts.",
      "X charges for write access above a small free tier.",
    ],
    fields: [HANDLE, { key: "token", label: "Access token", placeholder: "Access token", secret: true }],
  },
  {
    platform: "facebook",
    label: "Facebook Page",
    short: "FB",
    limit: 63_206,
    note: "Needs a Page access token with pages_manage_posts for a Page you admin.",
    video: false,
    docs: "https://developers.facebook.com/docs/pages-api/posts",
    setup: [
      "Create a Meta app and add the Facebook Login for Business product.",
      "Sign in once with pages_manage_posts, pages_read_engagement and pages_show_list.",
      "Copy the Page ID and the Page access token. The token lasts about 60 days.",
    ],
    fields: [
      HANDLE,
      { key: "externalId", label: "Page ID", placeholder: "Numeric Page ID" },
      { key: "token", label: "Page access token", placeholder: "Page access token", secret: true },
    ],
  },
  {
    platform: "tiktok",
    label: "TikTok",
    short: "TT",
    limit: 2_200,
    note: "Needs a TikTok Content Posting app. Unaudited apps can only post private (self-only) videos.",
    video: true,
    docs: "https://developers.tiktok.com/doc/content-posting-api-get-started",
    setup: [
      "Create a developer app at developers.tiktok.com and add the Content Posting API.",
      "Ask for the video.publish scope and sign in once with the TikTok account.",
      "Copy the access token. Until TikTok audits the app, every upload stays private.",
    ],
    fields: [HANDLE, { key: "token", label: "Access token", placeholder: "Access token", secret: true }],
  },
  {
    platform: "instagram",
    label: "Instagram",
    short: "IG",
    limit: 2_200,
    note: "Needs a professional Instagram account, a Meta app with instagram_content_publish, and a public https address for the files.",
    video: true,
    docs: "https://developers.facebook.com/docs/instagram-platform/content-publishing/",
    setup: [
      "Switch the Instagram account to a professional (Business or Creator) account and link it to a Facebook Page.",
      "Create a Meta app, add the Instagram product and the instagram_basic, instagram_content_publish and pages_show_list permissions. Keep the app in Development with your own account as a tester, or switch it Live and pass App Review for Advanced Access before other accounts can post.",
      "Sign in once with that Instagram account and copy the long-lived access token and the Instagram user ID. Instagram accepts only 100 API posts in a rolling 24 hours, and each carousel counts as one.",
      "Set PUBLIC_BASE_URL in Settings → Project settings → Secrets to the public https address of this app. Instagram fetches the card images and the Reel from that address.",
    ],
    fields: [
      HANDLE,
      {
        key: "externalId",
        label: "Instagram user ID",
        placeholder: "17841400000000000",
        hint: "Numeric ID, not the username.",
      },
      {
        key: "token",
        label: "Long-lived access token",
        placeholder: "Long-lived access token",
        secret: true,
        hint: "Lasts 60 days. Connect again to replace it.",
      },
    ],
  },
  {
    platform: "youtube",
    label: "YouTube Shorts",
    short: "YT",
    limit: 5_000,
    note: "Needs a Google Cloud project with the YouTube Data API and an OAuth refresh token for the channel. Uploads from an unaudited project stay private.",
    video: true,
    docs: "https://developers.google.com/youtube/v3/guides/uploading_a_video",
    setup: [
      "Create a Google Cloud project, enable the YouTube Data API v3, and make an OAuth consent screen of type External with yourself as a test user.",
      "Create an OAuth client (Desktop or Web), authorise it once with the scope youtube.upload for the channel that posts.",
      "Copy the client ID, the client secret and the refresh token here. The app trades the refresh token for a fresh access token on every upload.",
      "A consent screen in Testing mode gives a refresh token that expires in 7 days, so publish the app to Production to keep it. Until the project is audited by Google, every upload stays private and you publish it by hand in YouTube Studio.",
    ],
    fields: [
      HANDLE,
      { key: "clientId", label: "Client ID", placeholder: "xxxxxxxx.apps.googleusercontent.com", secret: true },
      { key: "clientSecret", label: "Client secret", placeholder: "GOCSPX-...", secret: true },
      { key: "refreshToken", label: "Refresh token", placeholder: "1//0g...", secret: true },
    ],
  },
  {
    platform: "linkedin",
    label: "LinkedIn Page",
    short: "LI",
    limit: 3_000,
    note: "Needs a LinkedIn app with the Community Management API and a company Page you admin. LinkedIn approves the app before it can post.",
    video: false,
    docs: "https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api",
    setup: [
      "Create an app at developer.linkedin.com and add it to the company Page you post as.",
      "Ask for the Community Management API and the w_organization_social scope, then wait for LinkedIn to approve the app.",
      "Sign in once as a Page admin and copy the access token. It lasts about 60 days.",
      "Copy the organization ID: the number in the Page admin URL, not the Page handle.",
    ],
    fields: [
      HANDLE,
      {
        key: "externalId",
        label: "Organization ID",
        placeholder: "12345678",
        hint: "Digits only, from the company Page admin URL.",
      },
      {
        key: "token",
        label: "Access token",
        placeholder: "Access token",
        secret: true,
        hint: "Lasts about 60 days. Connect again to replace it.",
      },
    ],
  },
  {
    platform: "pinterest",
    label: "Pinterest",
    short: "PIN",
    limit: 500,
    note: "Needs a Pinterest app with the pins:write scope and a board you own. Pinterest fetches the pin image from a public https address.",
    video: false,
    docs: "https://developers.pinterest.com/docs/api/v5/pins-create/",
    setup: [
      "Create an app at developers.pinterest.com and ask for the pins:write scope.",
      "Copy the access token for the account that owns the board.",
      "Copy the board ID: the digits at the end of the board URL.",
      "Set PUBLIC_BASE_URL to the public https address of this app. Pinterest fetches the pin image from there.",
    ],
    fields: [
      HANDLE,
      {
        key: "externalId",
        label: "Board ID",
        placeholder: "123456789012345678",
        hint: "The digits at the end of the board URL.",
      },
      {
        key: "token",
        label: "Access token",
        placeholder: "Access token",
        secret: true,
      },
    ],
  },
  {
    platform: "google_business",
    label: "Google Business Profile",
    short: "GBP",
    limit: 1_500,
    note: "Needs a Google Cloud project with the Business Profile API and an OAuth token for the account that manages the location.",
    video: false,
    docs: "https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts",
    setup: [
      "Create a Google Cloud project, enable the Business Profile Performance and Account Management APIs, and ask Google to allow the Business Profile API.",
      "Authorise once with the scope https://www.googleapis.com/auth/business.manage for the Google account that manages the location.",
      "Copy the access token, the account ID and the location ID. Google shows both IDs in the Business Profile API explorer.",
    ],
    fields: [
      HANDLE,
      {
        key: "externalId",
        label: "Account ID and location ID",
        placeholder: "1234567890:9876543210",
        hint: "The account ID, a colon, then the location ID.",
      },
      {
        key: "token",
        label: "Access token",
        placeholder: "ya29....",
        secret: true,
        hint: "Lasts one hour unless the app refreshes it. Connect again to replace it.",
      },
    ],
  },
];

type AccountRow = {
  id: string;
  workspace_id: string | null;
  platform: string;
  handle: string;
  external_id: string;
  access_token: string;
  refresh_token?: string;
  client_id?: string;
  client_secret?: string;
  /** ISO time when the stored token stops working, when the platform reports it. */
  expires_at?: string | null;
  status: string;
};

/** A connection is usable only when the fields that platform really needs are present. */
export function connectionReady(
  connection:
    | {
        platform: string;
        external_id?: string | null;
        access_token?: string | null;
        refresh_token?: string | null;
        client_id?: string | null;
        client_secret?: string | null;
      }
    | undefined,
): boolean {
  if (!connection) return false;
  if (connection.platform === "youtube") {
    return Boolean(connection.client_id && connection.client_secret && connection.refresh_token);
  }
  if (connection.platform === "instagram") {
    return Boolean(connection.access_token && connection.external_id);
  }
  if (connection.platform === "facebook") {
    return Boolean(connection.access_token && connection.external_id);
  }
  if (connection.platform === "linkedin" || connection.platform === "pinterest") {
    return Boolean(connection.access_token && connection.external_id);
  }
  if (connection.platform === "google_business") {
    return Boolean(connection.access_token && connection.external_id?.includes(":"));
  }
  return Boolean(connection.access_token);
}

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
  cards_json?: string | null;
  public_key?: string | null;
  error: string | null;
};

/** Card file names stored by the carousel renderer. */
function cardNames(post: PostRow): string[] {
  try {
    const parsed = JSON.parse(post.cards_json ?? "[]") as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((name): name is string => typeof name === "string").slice(0, CAROUSEL_SIZE)
      : [];
  } catch {
    return [];
  }
}

function isPlatform(value: string): value is SocialPlatform {
  return PLATFORM_CHANNELS.some((channel) => channel.platform === value);
}

function limitFor(platform: SocialPlatform): number {
  return PLATFORM_CHANNELS.find((channel) => channel.platform === platform)?.limit ?? 2_200;
}

/** The site address saved from the owner's own brand profile. Empty when there is none. */
function siteAddress(brand: { website?: string } | null): string {
  const raw = (brand?.website ?? "").trim();
  if (!raw) return "";
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).origin;
  } catch {
    return "";
  }
}

/** Removes links the model wrote, so the app adds exactly one real address. */
function stripLinks(value: string): string {
  return value
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\bwww\.\S+/gi, " ")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * Puts the site address on a post, once, in its own line. The address is the owner's real
 * website from the brand profile, so a reader can always go straight to it.
 */
function withSiteLink(body: string, site: string, limit: number): string {
  if (!site) return body.slice(0, limit);
  const host = site.replace(/^https?:\/\//i, "").toLowerCase();
  if (body.toLowerCase().includes(host)) return body.slice(0, limit);
  const clean = stripLinks(body);
  // Tags stay at the end, so the address goes just before them.
  const paragraphs = clean.split(/\n{2,}/);
  const last = paragraphs[paragraphs.length - 1]?.trim() ?? "";
  const tagsOnly = last.length > 0 && last.split(/\s+/).every((word) => word.startsWith("#"));
  const head = tagsOnly ? paragraphs.slice(0, -1).join("\n\n") : clean;
  const tail = tagsOnly ? last : "";
  const room = limit - site.length - 2 - (tail ? tail.length + 2 : 0);
  if (room < 20) return clean.slice(0, limit);
  const linked = `${head.slice(0, room).trimEnd()}\n\n${site}`;
  return (tail ? `${linked}\n\n${tail}` : linked).slice(0, limit);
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
  instagram?: unknown;
  youtube?: unknown;
  linkedin?: unknown;
  pinterest?: unknown;
  google_business?: unknown;
  hook?: unknown;
  beats?: unknown;
  cta?: unknown;
  angle?: unknown;
  hookType?: unknown;
  claims?: unknown;
};

/** Keeps only an angle id the playbook really lists, so a made-up label cannot be stored. */
function knownAngle(value: unknown): string {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  return ANGLES.some((angle) => angle.id === raw) ? raw : "";
}

function knownHookType(value: unknown): string {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  return HOOK_TYPES.some((hook) => hook.id === raw) ? raw : "";
}

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Strips escaped or raw HTML that can survive a feed description. */
function plainText(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Verifies the model's own claim citations against the gathered sources.
 * Deterministic: no second model call, so it cannot be rate-limited away.
 * Each claim must quote a phrase (3+ meaningful words) that really appears in the
 * story, brand profile or approved knowledge.
 */
export function unsupportedClaims(claims: unknown, grounding: string): string[] {
  if (!Array.isArray(claims)) return [];
  const haystack = normalizeForMatch(grounding);
  const rawHaystack = grounding.toLowerCase();
  const problems: string[] = [];

  for (const entry of claims.slice(0, 20)) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    const claim = typeof record.text === "string" ? record.text.trim().slice(0, 220) : "";
    const source = typeof record.source === "string" ? record.source : "";
    if (!claim) continue;

    const words = normalizeForMatch(source)
      .split(" ")
      .filter((word) => word.length > 3);
    if (words.length < 3) {
      problems.push(claim);
      continue;
    }
    const matched = words.filter((word) => haystack.includes(word)).length;
    const sourceMatches = matched / words.length >= 0.6 && matched >= 2;

    // A model often cites a good claim with a clumsy quote. When the sentence itself is built
    // from words the sources use, the claim is supported even if the quote was poor.
    const claimWords = normalizeForMatch(claim)
      .split(" ")
      .filter((word) => word.length > 3);
    const claimMatched = claimWords.filter((word) => haystack.includes(word)).length;
    const claimGrounded = claimWords.length >= 3 && claimMatched / claimWords.length >= 0.8;

    // Numbers are the riskiest claim type: every number must really appear in the sources.
    const numbers = claim.match(/\d+(?:[.,]\d+)*/g) ?? [];
    const numbersMatch = numbers.every(
      (number) =>
        rawHaystack.includes(number.toLowerCase()) ||
        rawHaystack.includes(number.replace(/,/g, "").toLowerCase()),
    );

    if ((!sourceMatches && !claimGrounded) || !numbersMatch) problems.push(claim);
  }

  return problems.slice(0, 6);
}

/**
 * Drops only the sentences that carry a refused claim, so one weak line cannot replace a whole
 * post with generic copy. A sentence that shares most of its content words with a refused claim
 * is the sentence that made the claim.
 */
export function withoutRefusedSentences(text: string, refused: string[]): string {
  if (refused.length === 0) return text;
  const sets = refused.map((claim) => new Set(contentTokens(claim))).filter((set) => set.size >= 2);
  if (sets.length === 0) return text;
  const kept = text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => {
      const tokens = contentTokens(sentence);
      if (tokens.length === 0) return true;
      return !sets.some((set) => {
        const hits = tokens.filter((token) => set.has(token)).length;
        return hits >= 2 && hits / set.size >= 0.5;
      });
    })
    .join(" ")
    .trim();
  return kept;
}

const MIX_STOP = new Set(
  "the and for with your our this that from about into over under after before more most other some such only also just very can will would could should may might must does did doing been being they their them then than have has had not but what when who whom whose you are was were will".split(
    /\s+/,
  ),
);

function contentTokens(value: string): string[] {
  return normalizeForMatch(value)
    .split(" ")
    .filter((word) => word.length >= 4 && !MIX_STOP.has(word));
}

/** Words that turn a sentence into a sales line about the brand. */
const SALES = /\b(we (?:offer|sell|charge|built|make|help)|our (?:plans?|pricing|product|customers?|team|users?|tool)|sign up|start (?:a )?free|free trial|book a demo|get started|try it free|schedule a call)\b/i;

/**
 * Finds sentences that join a story fact to a brand fact, for example
 * "Acme raised prices — Basecamp starts at $299 a month."
 *
 * Story-only words and brand-only words are computed from the real sources, so a
 * sentence that only quotes the story, or only sells the brand, is left alone.
 * Two story words plus a real brand signal in the same sentence is the mix we block.
 * One shared word such as "drafting" or "security" is topic overlap, not a brand
 * claim, so a brand signal needs the name, a sales phrase or two brand-only words.
 */
export function mixedStoryBrandSentences(
  body: string,
  storyText: string,
  brandText: string,
  brandName: string,
): string[] {
  const story = new Set(contentTokens(storyText));
  const brand = new Set(contentTokens(brandText));
  const storyOnly = new Set([...story].filter((word) => !brand.has(word)));
  const brandLower = brandName.trim().toLowerCase();
  const storyAboutBrand = brandLower.length > 2 && storyText.toLowerCase().includes(brandLower);
  const found: string[] = [];

  for (const raw of body.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/)) {
    const sentence = raw.trim();
    if (sentence.length < 12) continue;
    const tokens = contentTokens(sentence);
    const storyHits = tokens.filter((word) => storyOnly.has(word)).length;
    const namesBrand = brandLower.length > 2 && sentence.toLowerCase().includes(brandLower);
    const sales = SALES.test(sentence);
    // A brand fact has to identify the brand: its name, or a first-person sales line.
    // Shared industry words ("drafting", "matching", "secure data") are topic, not a claim,
    // and a sentence built from them makes no promise about the brand.
    // When the story is about the brand, only a first-person sales line counts as the brand fact.
    const brandFact = storyAboutBrand ? sales : namesBrand || sales;

    if (storyHits >= 2 && brandFact) found.push(sentence.slice(0, 220));
  }

  return found.slice(0, 4);
}

const ANNOUNCEMENT =
  /\b(now (?:integrates|supports|offers|works with|has|available)|is now available|launch(?:es|ed|ing)?|announc(?:es|ed|ing)|unveil(?:s|ed|ing)?|debut(?:s|ed|ing)?|release(?:s|d|ing)?|ships?|roll(?:s|ed|ing)? out|introduc(?:es|ed|ing)|add(?:s|ed|ing)? (?:a |an |the )?(?:new |native )?(?:integration|feature|support)|brings? .{0,40} to|partner(?:s|ed|ship)? with|integrat(?:es|ed|ing|ion) with|teams? up with)\b/i;

/**
 * Catches the model turning an external news story into a fake brand announcement,
 * for example "Basecamp now integrates <some other product>".
 */
export function ungroundedAnnouncement(body: string, brandName: string, grounding: string): boolean {
  if (!ANNOUNCEMENT.test(body)) return false;
  const brand = brandName.trim().toLowerCase();
  if (brand.length > 2 && !body.toLowerCase().includes(brand)) return false;
  return !ANNOUNCEMENT.test(grounding);
}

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

/** Removes the punctuation faults a model sometimes writes, such as "?." or "word ,". */
function tidyCopy(value: string): string {
  return value
    .replace(/([.!?])\s*\.(?=\s|$)/g, "$1")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([!?])\1{2,}/g, "$1$1")
    .replace(/[ \t]+$/gm, "");
}

/** Adds a full stop only when the line does not already end with punctuation. */
function endSentence(value: string): string {
  const clean = value.trim();
  if (!clean) return "";
  return /[.!?…:]$/.test(clean) ? clean : `${clean}.`;
}

export async function composeSocialPosts(
  accountId: string,
  actor: string,
  researchId: string,
  workspaceId?: string,
  options: { platforms?: SocialPlatform[] } = {},
): Promise<ActionOutcome> {
  const targets = PLATFORM_CHANNELS.filter(
    (channel) => !options.platforms || options.platforms.includes(channel.platform),
  );
  if (targets.length === 0) return { ok: false, error: "No platform was selected for this draft." };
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
  // The brand rows are read from the owner's own site. When they exist they are the only
  // knowledge the writer may use, so seeded example notes cannot leak into real copy.
  const brandKnowledge = all<{ title: string; content: string }>(
    "SELECT title, content FROM knowledge WHERE account_id = ? AND title LIKE 'Brand · %' ORDER BY created_at DESC LIMIT 6",
    [accountId],
  );
  const knowledge =
    brandKnowledge.length > 0
      ? brandKnowledge
      : all<{ title: string; content: string }>(
          `SELECT title, content FROM knowledge WHERE account_id = ? ORDER BY created_at DESC LIMIT 6`,
          [accountId],
        );

  const brand = getBrand(accountId);
  const brief = brandBrief(brand);
  const today = new Date().toISOString().slice(0, 10);
  // Real history, so the writer can avoid repeating the last few angles on this account.
  const recentAngles = all<{ script_json: string }>(
    "SELECT script_json FROM social_posts WHERE account_id = ? ORDER BY created_at DESC LIMIT 8",
    [accountId],
  )
    .map((row) => parseRecord(row.script_json).angle)
    .filter((angle): angle is string => typeof angle === "string" && angle.length > 0);
  const system = [
    `You write social posts for ${workspace.name}. Today is ${today}; write for a reader today, not for last year.`,
    brief,
    brief ? "Stay inside the stated pillars and audience; do not drift into unrelated topics." : "",
    playbookBrief(),
    angleMenu(),
    hookMenu(),
    recentAngles.length > 0
      ? `Do not reuse any of these angles, used on the last posts of this account: ${[...new Set(recentAngles)].join(", ")}.`
      : "No angle has been used on this account yet.",
    "Ground every claim in the supplied story and approved knowledge. Never invent numbers, quotes or customers.",
    "The story is third-party news. Never state or imply that the brand offers, launches, integrates, partners with or is mentioned in the story. Do not join a brand fact and a story fact into one sentence that reads like an announcement.",
    "The suggested angle is a framing hint, not a fact: it can shape the takeaway but must never be presented as something the brand did.",
    "Return JSON only with keys: x (string, at most 280 characters), facebook (string, 2 short paragraphs), tiktok (string caption, at most 2200 characters), instagram (string caption: one strong first line, then 2 to 4 short lines, at most 2200 characters), youtube (string: a title of at most 90 characters, then a blank line, then a description of 2 to 3 sentences, at most 5000 characters), linkedin (string: one short paragraph, at most 1300 characters), pinterest (string: one line, then a short sentence, at most 480 characters), google_business (string: 2 short sentences, at most 1400 characters), hook (string, at most 90 characters), beats (array of 3 to 5 short sentences), cta (string, at most 60 characters), angle (string: one id from the angle menu), hookType (string: one id from the hook menu).",
    `Tone targets: ${Object.entries(tones)
      .map(([name, value]) => `${name} ${value}/100`)
      .join(", ") || "confident, warm"}.`,
    `Banned phrases: ${banned.length > 0 ? banned.join(", ") : "none"}.`,
    knowledge.length > 0
      ? `Approved knowledge:\n${knowledge.map((item) => `- ${item.title}: ${item.content}`).join("\n")}`
      : "",
    "Never put a brand fact (price, offer, feature, customer, plan) and a story fact in the same sentence or paragraph. Story copy and brand copy stay in separate paragraphs.",
    "Write only about the story. Do not name the brand and do not describe its offers in your copy: the app adds one factual brand line from the brand profile after your text.",
    "Write in a candid, direct tone: short sentences, active voice, no hype words (never use unlock, leverage, game-changer, revolutionise, elevate, supercharge).",
    "Be specific, never generic. The first line is the hook and must land in one to two seconds: a number, a deadline, a place or a named organisation from the story.",
    "State the fact. Do not tease it, do not promise it later, and do not ask a question the reader cannot answer.",
    "Use an odd, checkable number when the story has one. Name the third party (the company, fund, agency or study), never 'a client of mine'.",
    "Every post must say what the story changes for the reader, in plain words. Never restate the headline and stop.",
    "Use this shape: concrete fact, then what it means for the reader, then one real question or one next step.",
    "Write for a busy owner who has never heard of the source. No inside terms, no abbreviations without the full words.",
    "X: one claim and one reason. LinkedIn: hook line, then two to four short lines. Instagram: hook line, three short lines, then a question. TikTok: hook, then three quick beats. YouTube: the title is a claim, not a topic label.",
    "Beats are spoken one at a time on screen: three to five sentences, each at most twelve words, each understandable alone.",
    "The angle and the hook type must both be ones the story can carry. Do not invent a number, a client or a date to fit an angle.",
    "Never open with Exciting news, In today's world, Big news, Don't miss, Here is what you need to know, or a general line about the industry.",
    "Never write a link or a URL: the app adds the reader's site address after your text.",
    "Never invent a deadline, a closing date or urgency. If the story gives no date, do not name one.",
    "Hooks must earn the first second. Beats must each stand alone on screen.",
    'Also return claims: an array of every factual claim you made, each as {"text":"the claim","source":"an exact phrase of 6+ words copied from the story or approved knowledge that supports it"}. Every number, price, capability or customer fact must appear in claims. Do not invent a source phrase.',
  ]
    .filter(Boolean)
    .join("\n");

  const user = [
    `Story: ${research.title}`,
    `Source: ${research.source}`,
    research.summary ? `Summary: ${research.summary}` : "",
    research.angle ? `Suggested angle (framing only, not a fact): ${research.angle}` : "",
    "Write platform-native copy, not one caption copy-pasted three times.",
  ]
    .filter(Boolean)
    .join("\n");

  let reply = await chatJson<ComposeReply>(system, user, { maxTokens: 2_800 });
  if (!reply.ok) {
    // A truncated or malformed JSON reply is worth exactly one stricter retry.
    reply = await chatJson<ComposeReply>(
      `${system}\nReturn one JSON object with the keys x, facebook, tiktok, instagram, youtube, hook, beats, cta. No prose, no markdown fences, no nested objects.`,
      user,
      { maxTokens: 2_800, temperature: 0.3 },
    );
  }
  const data: ComposeReply = reply.ok ? reply.data : {};
  if (!reply.ok) {
    console.warn(`Social draft fell back to local copy: ${reply.reason} (${reply.provider})`);
  }
  const provider = reply.ok ? reply.provider : `local-fallback · ${reply.reason}`;

  const brandName = brand?.name?.trim() || workspace.name;

  /**
   * One factual line taken from the owner's own site. It is used whenever the model copy is
   * refused, so a fallback post still says who it is for instead of being a bare topic card.
   */
  const brandLine = (() => {
    const name = (brand?.name ?? "").trim();
    if (!name) return "";
    const offer = (brand?.offers[0] ?? "").trim();
    if (offer) return `${name}: ${endSentence(offer)}`;
    return brand?.oneLiner ? `${name}: ${endSentence(brand.oneLiner)}` : name;
  })();

  /** The end line of the video. An offer from the owner's own site, not an invented call to action. */
  const shortCallToAction = (() => {
    const offer = (brand?.offers[0] ?? "").trim();
    return offer ? endSentence(offer).slice(0, 120) : "Read the full story";
  })();
  const grounding = `${plainText(research.title)} ${plainText(research.summary)} ${brief} ${knowledge
    .map((item) => `${item.title} ${item.content}`)
    .join(" ")}`;

  // Claim checks compare against the sources; the mix check compares story copy with brand copy.
  const storyText = `${plainText(research.title)} ${plainText(research.summary)}`;
  const brandText = `${brief} ${knowledge.map((item) => `${item.title} ${item.content}`).join(" ")}`;

  const storyTitle = plainText(research.title);
  // A feed headline often ends with " - Publisher". Say the publisher once, in the credit.
  const publisherSuffix = (() => {
    const parts = storyTitle.split(/\s+[-–—|]\s+/);
    const tail = parts.length > 1 ? parts[parts.length - 1].trim() : "";
    return tail.length >= 3 && tail.length <= 50 ? tail : "";
  })();
  const headline = publisherSuffix
    ? storyTitle.slice(0, storyTitle.length - publisherSuffix.length).replace(/[\s\-–—|]+$/, "").trim() ||
      storyTitle
    : storyTitle;
  /** Cuts at a word, so a short field never ends mid-word. */
  const cutWords = (value: string, max: number): string => {
    const clean = value.trim();
    if (clean.length <= max) return clean;
    const slice = clean.slice(0, max);
    const space = slice.lastIndexOf(" ");
    return (space > max * 0.5 ? slice.slice(0, space) : slice).replace(/[\s,;:\-–—]+$/, "");
  };
  const storySummary = plainText(research.summary);
  const storyAngle = plainText(research.angle);
  const fallbackHook = cutWords(headline, 90);
  const mentionsBrand = (value: string): boolean =>
    Boolean(brandName) && value.toLowerCase().includes(brandName.toLowerCase());
  // A framing hint that names the brand is a brand claim, so it is not used as story text.
  const safeAngle =
    storyAngle && !ANNOUNCEMENT.test(storyAngle) && !mentionsBrand(storyAngle) ? storyAngle : "";
  /** A news summary usually repeats its own headline. Keep only a sentence that adds something. */
  const uniqueSummary = (() => {
    const headlineWords = new Set(contentTokens(headline));
    const sentences = storySummary
      .split(/(?<=[.!?])\s+/)
      .map((line) => line.trim())
      .filter((line) => line.length > 20);
    const fresh = sentences.filter((sentence) => {
      const words = contentTokens(sentence).slice(0, 14);
      if (words.length < 4) return false;
      return words.filter((word) => headlineWords.has(word)).length / words.length < 0.6;
    });
    return fresh.slice(0, 2).join(" ");
  })();
  const storyLine = safeAngle || uniqueSummary;
  const sourceName = (() => {
    const raw = plainText(research.source);
    if (raw && !/^(news\.google|google news)/i.test(raw)) return raw;
    return publisherSuffix;
  })();
  const credit = sourceName ? `Source: ${sourceName}.` : "";
  /** The saved audience, in its own paragraph. A brand fact, never a story fact. */
  const audienceLine = (() => {
    const audience = (brand?.audience ?? "").trim();
    return audience ? `Who this helps: ${endSentence(audience)}` : "";
  })();
  const storyBlock = [endSentence(headline), storyLine, credit].filter(Boolean).join(" ");
  const storyBlockLong = [storyLine, credit].filter(Boolean).join(" ");
  const fallbackBody = storyBlock.trim();
  const fallbackLong = storyBlockLong.trim();

  const trimTo = (text: string, limit: number): string => {
    if (text.length <= limit) return text;
    const cut = text.slice(0, limit - 1);
    const space = cut.lastIndexOf(" ");
    return `${(space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
  };

  /** Cuts at a full stop when one fits, so a short field never stops mid-sentence. */
  const trimToSentence = (text: string, limit: number): string => {
    if (text.length <= limit) return text;
    const cut = text.slice(0, limit);
    const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    return stop > limit * 0.55 ? cut.slice(0, stop + 1).trim() : trimTo(text, limit);
  };

  /** One body per channel, trimmed to that channel's own limit. */
  const bodyFrom = (
    source: Record<string, unknown>,
    fallback: Record<SocialPlatform, string>,
  ): Record<SocialPlatform, string> => {
    const result = {} as Record<SocialPlatform, string>;
    for (const channel of PLATFORM_CHANNELS) {
      const value = source[channel.platform];
      result[channel.platform] = trimTo(
        typeof value === "string" && value.trim() ? value : fallback[channel.platform],
        channel.limit,
      );
    }
    return result;
  };

  const longBody = [fallbackLong, audienceLine].filter(Boolean).join("\n\n");
  const fallbackBodies: Record<SocialPlatform, string> = {
    x: fallbackBody,
    facebook: `${
      endSentence(headline)
    }\n\n${[storyLine, audienceLine].filter(Boolean).join("\n\n")}\n\nWhat is your team seeing?`,
    tiktok: fallbackBody,
    instagram: fallbackBody,
    youtube: `${fallbackHook}\n\n${longBody}`,
    linkedin: `${fallbackHook}\n\n${longBody}`,
    pinterest: trimTo(`${endSentence(headline)} ${storyLine}`, 480),
    google_business: trimTo(`${endSentence(headline)} ${longBody}`, 1_400),
  };

  let bodies = bodyFrom(data as Record<string, unknown>, fallbackBodies);

  const deterministicFlags = (candidate: Record<SocialPlatform, string>) =>
    (Object.keys(candidate) as SocialPlatform[]).filter((platform) =>
      ungroundedAnnouncement(candidate[platform], brandName, grounding),
    );

  const safeBeats = (storySummary || storyTitle)
    .split(/(?<=[.!?])\s+(?=[A-Z"“(])/)
    .map((line) => line.trim())
    .filter((line) => line.length > 20)
    .slice(0, 3);
  const safeScript: SocialScript = {
    hook: fallbackHook,
    beats: safeBeats.length > 0 ? safeBeats : [fallbackHook],
    cta: shortCallToAction,
  };

  const conservativeCopyBase = (): Record<SocialPlatform, string> => ({
    x: trimTo(`${endSentence(headline)} ${credit}`, 280),
    facebook: trimTo(
      `${
        endSentence(headline)
      }\n\n${[storyLine, audienceLine].filter(Boolean).join("\n\n")}\n\nWhat is your team seeing?`,
      63_206,
    ),
    tiktok: trimTo(fallbackBody, 2_200),
    instagram: trimTo(`${fallbackHook}\n\n${[storyLine, audienceLine].filter(Boolean).join("\n\n")}`, 2_200),
    youtube: trimTo(`${fallbackHook}\n\n${longBody}`, 5_000),
    linkedin: trimTo(`${fallbackHook}\n\n${longBody}`, 3_000),
    pinterest: trimTo(`${endSentence(headline)} ${storyLine}`, 480),
    google_business: trimTo(`${endSentence(headline)} ${longBody}`, 1_400),
  });

  /** Kept as a name: the brand line is added once, at save time, for every path. */
  const conservativeCopy = (): Record<SocialPlatform, string> => conservativeCopyBase();

  let usedFallbackCopy = false;
  let unverified = false;
  // Why the model copy was refused, so the reason can be shown instead of a silent rewrite.
  let refusedClaims: string[] = [];
  let refusedMixed: string[] = [];
  let script = scriptFrom(data, fallbackHook);

  const applyCorrection = (candidate: ComposeReply): void => {
    bodies = bodyFrom(candidate as Record<string, unknown>, bodies);
    const beats = Array.isArray(candidate.beats)
      ? candidate.beats
          .filter((beat): beat is string => typeof beat === "string" && beat.trim().length > 0)
          .slice(0, 5)
      : [];
    script = {
      hook:
        typeof candidate.hook === "string" && candidate.hook.trim()
          ? candidate.hook.trim().slice(0, 160)
          : script.hook,
      beats: beats.length > 0 ? beats.map((beat) => beat.slice(0, 220)) : script.beats,
      cta:
        typeof candidate.cta === "string" && candidate.cta.trim()
          ? candidate.cta.trim().slice(0, 120)
          : script.cta,
    };
  };

  const scriptText = () => `${script.hook} ${script.beats.join(" ")} ${script.cta}`;

  if (reply.ok) {
    let claims: unknown = data.claims;
    let problems = unsupportedClaims(claims, grounding);
    const findMixed = (): string[] => [
      ...(Object.keys(bodies) as SocialPlatform[]).flatMap((platform) =>
        mixedStoryBrandSentences(bodies[platform], storyText, brandText, brandName),
      ),
      ...mixedStoryBrandSentences(scriptText(), storyText, brandText, brandName),
    ].slice(0, 4);
    const deterministicProblem = () =>
      deterministicFlags(bodies).length > 0 ||
      ungroundedAnnouncement(scriptText(), brandName, grounding);
    let mixed = findMixed();

    if (deterministicProblem() || mixed.length > 0 || problems.length > 0) {
      const correction = await chatJson<ComposeReply>(
        [
          system,
          "CORRECTION: these claims were not supported by the sources:",
          problems.length > 0
            ? problems.map((claim) => `- ${claim}`).join("\n")
            : "- the copy implies the brand did something the sources never state.",
          mixed.length > 0
            ? `These sentences join a story fact to a brand fact. Remove the brand fact or move it to its own paragraph:\n${mixed
                .map((line) => `- ${line}`)
                .join("\n")}`
            : "",
          "Rewrite the posts and the video script without them, and cite a real source phrase for every remaining claim. Never claim the brand offers, launches, integrates or partners with anything in the story.",
        ]
          .filter(Boolean)
          .join("\n"),
        user,
        { maxTokens: 2_800, temperature: 0.2 },
      );
      if (correction.ok) {
        applyCorrection(correction.data);
        claims = correction.data.claims ?? claims;
        problems = unsupportedClaims(claims, grounding);
        mixed = findMixed();
      }
    }

    const missingClaims = !Array.isArray(claims) || claims.length === 0;

    if (deterministicProblem() || mixed.length > 0 || problems.length > 0) {
      // Cut the refused sentences and keep the specific copy. A channel that loses too much falls
      // back on its own, so one weak line does not make every post generic.
      const refused = [...problems, ...mixed];
      const fallback = conservativeCopy();
      const rebuilt = {} as Record<SocialPlatform, string>;
      let keptChannels = 0;
      for (const channel of PLATFORM_CHANNELS) {
        const cut = withoutRefusedSentences(bodies[channel.platform], refused);
        const sentences = cut.split(/(?<=[.!?])\s+/).filter((line) => line.trim().length > 12);
        if (cut.trim().length >= 90 && sentences.length >= 1) {
          rebuilt[channel.platform] = cut;
          keptChannels += 1;
        } else {
          rebuilt[channel.platform] = fallback[channel.platform];
        }
      }
      bodies = rebuilt;
      const keptHook = withoutRefusedSentences(script.hook, refused);
      const keptBeats = script.beats
        .map((beat) => withoutRefusedSentences(beat, refused))
        .filter((beat) => beat.trim().length > 10);
      script = {
        hook: keptHook.trim().length >= 8 ? keptHook : fallbackHook,
        beats: keptBeats.length > 0 ? keptBeats : safeScript.beats,
        cta: script.cta,
      };
      usedFallbackCopy = keptChannels === 0;
      refusedClaims = problems.slice(0, 2);
      refusedMixed = mixed.slice(0, 2);
      console.warn(
        `Social draft had refused lines removed (unsupported claims=${problems.length}, mixed=${mixed.length}, channels kept=${keptChannels})`,
        refused.slice(0, 3),
      );
    } else if (missingClaims) {
      // No citations means we cannot mechanically verify the copy. Keep it and say so.
      unverified = true;
      console.warn("Social draft returned no claim citations: kept but flagged as unverified");
    }
  }
  const now = new Date().toISOString();
  // The owner's own address, on every post, so a reader can go straight to the site.
  const site = siteAddress(brand);
  const angle = knownAngle(data.angle);
  const hookType = knownHookType(data.hookType);

  // A draft with no citations cannot be checked, so it waits for a human instead of publishing.
  const status = unverified ? "pending_review" : "draft";
  transaction(() => {
    for (const channel of targets) {
      const hashtags = buildHashtags({
        platform: channel.platform,
        keywords: brand?.keywords ?? [],
        pillars: brand?.pillars ?? [],
        title: research.title,
        brandName,
      });
      // One factual line from the owner's own site, always its own paragraph, never mixed
      // into a story sentence. It is added here so every path gets it exactly once.
      const rawBody = stripLinks(bodies[channel.platform]).trim();
      const namesBrand = rawBody.toLowerCase().includes(brandName.toLowerCase());
      // The brand line and the address are never cut. The story text gives up the room.
      const reserve = (brandLine && !namesBrand ? brandLine.length + 2 : 0) + (site ? site.length + 2 : 0);
      const cleanBody = trimToSentence(rawBody, Math.max(40, channel.limit - reserve));
      const withBrand = brandLine && !namesBrand ? `${cleanBody}\n\n${brandLine}` : cleanBody;
      const linked = withSiteLink(withBrand, site, channel.limit);
      const body = tidyCopy(appendHashtags(linked, hashtags, limitFor(channel.platform)));
      execute(
        `INSERT INTO social_posts
          (id, account_id, workspace_id, platform, body, script_json, research_id, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId("soc"),
          accountId,
          workspace.id,
          channel.platform,
          body,
          JSON.stringify({ ...script, angle, hookType, hashtags, unverified }),
          research.id,
          status,
          now,
          now,
        ],
      );
    }
  });

  const platformNames = targets.map((channel) => channel.label).join(", ");
  const providerLabel = [provider, angle, hookType].filter(Boolean).join(" · ");

  logAudit(
    accountId,
    workspace.id,
    `Drafted ${targets.length} social post${targets.length === 1 ? "" : "s"} (${platformNames}) from “${research.title.slice(0, 60)}”`,
    actor,
    "auto",
    research.id,
  );

  return {
    ok: true,
    message: usedFallbackCopy
      ? `Drafted ${platformNames}. The model copy made claims the sources did not support, so every post uses the checked fallback.${
          refusedClaims[0] ? ` Refused: “${refusedClaims[0].slice(0, 120)}”` : ""
        }`
      : refusedClaims.length > 0 || refusedMixed.length > 0
        ? `Drafted ${platformNames} · ${provider}. Removed ${refusedClaims.length + refusedMixed.length} line(s) the sources did not support.${
            refusedMixed[0]
              ? ` Example: “${refusedMixed[0].slice(0, 110)}”`
              : refusedClaims[0]
                ? ` Example: “${refusedClaims[0].slice(0, 110)}”`
                : ""
          }`
      : !reply.ok
        ? `Drafted ${platformNames} with the local fallback (${reply.reason})`
                  : unverified
            ? `Drafted ${platformNames} · ${providerLabel}. No citations came back, so the posts wait for your approval.`
            : `Drafted ${platformNames} · ${providerLabel}`,
  };
}

export type HookRow = { id: string; research_id: string; hook: string; score: number; created_at: string };

export function latestHooks(accountId: string, limit = 15): HookRow[] {
  return all<HookRow>(
    `SELECT id, research_id, hook, score, created_at FROM hook_variants
     WHERE account_id = ? ORDER BY created_at DESC LIMIT ?`,
    [accountId, limit],
  );
}

/** Deterministic hook quality score: short, concrete, no hype. */
function scoreHook(hook: string): number {
  const text = hook.trim();
  if (!text) return 1;
  let score = 45;
  if (text.length >= 28 && text.length <= 90) score += 14;
  else if (text.length > 90) score -= 10;
  if (/\?$/.test(text)) score += 7;
  if (/\d/.test(text)) score += 6;
  if (/^(why|how|what|nobody|stop|most|your|the)\b/i.test(text)) score += 5;
  if (/\b(unlock|leverage|elevate|supercharge|game-chang|revolutioni|dive into)\b/i.test(text)) score -= 14;
  if (text.split(/\s+/).length <= 16) score += 5;
  return Math.max(1, Math.min(99, score));
}

function fallbackHooks(title: string, brand: string | null): string[] {
  const story = title.replace(/[.]+$/, "").trim();
  const short = story.length > 80 ? `${story.slice(0, 77).trimEnd()}…` : story;
  const hooks = [
    short,
    `What ${short.toLowerCase().startsWith("the ") ? short.toLowerCase() : `“${short}”`} means for your next campaign`,
    `3 things to take from this: ${short}`,
    brand ? `If you sell ${brand}, read this before your next post` : "Read this before your next post",
    `The part most teams skip: ${short}`,
  ];
  return hooks.map((hook) => hook.replace(/\s+/g, " ").slice(0, 120));
}

/** Five hook variants for one story. Cheap enough to run before every draft. */
export async function composeHooks(
  accountId: string,
  actor: string,
  researchId: string,
): Promise<ActionOutcome> {
  const research = one<{ id: string; workspace_id: string; title: string; summary: string; angle: string }>(
    "SELECT id, workspace_id, title, summary, angle FROM research_items WHERE id = ? AND account_id = ?",
    [researchId, accountId],
  );
  if (!research) return { ok: false, error: "That story no longer exists." };

  const blocked = spendCredits(accountId, research.workspace_id, HOOK_COST, "social", "Hook variants");
  if (blocked) return { ok: false, error: blocked };

  const brand = getBrand(accountId);
  const brief = brandBrief(brand);
  const reply = await chatJson<{ hooks?: { text?: unknown; why?: unknown }[] }>(
    [
      `You write opening lines for social posts for ${brand?.name ?? "a small team"}.`,
      brief,
      "Candid, direct tone. Short sentences. No hype words, no questions that answer themselves, no emoji.",
      "Ground every hook in the story. Never claim the brand did or offers anything in the story.",
      'Return JSON only: {"hooks":[{"text":"...","why":"why it works, max 8 words"}]} with exactly 5 hooks, each at most 90 characters.',
    ]
      .filter(Boolean)
      .join("\n"),
    [
      `Story: ${research.title}`,
      research.summary ? `Summary: ${research.summary}` : "",
      research.angle ? `Angle (framing only): ${research.angle}` : "",
      "Make each hook take a different opening move: plain statement, number, question, contrast, direct address.",
    ]
      .filter(Boolean)
      .join("\n"),
    { maxTokens: 700 },
  );

  const fromModel = reply.ok && Array.isArray(reply.data.hooks)
    ? reply.data.hooks
        .map((item) => (typeof item.text === "string" ? item.text.trim() : ""))
        .filter((text) => text.length > 0)
        .slice(0, 5)
    : [];
  // Always offer five options: a short model reply is topped up with local hooks.
  const hooks = [...fromModel];
  for (const extra of fallbackHooks(research.title, brand?.name ?? null)) {
    if (hooks.length >= 5) break;
    if (!hooks.some((hook) => hook.toLowerCase() === extra.toLowerCase())) hooks.push(extra);
  }

  const now = new Date().toISOString();
  execute("DELETE FROM hook_variants WHERE account_id = ? AND research_id = ?", [accountId, researchId]);
  for (const hook of hooks) {
    execute(
      "INSERT INTO hook_variants (id, account_id, research_id, hook, score, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      [newId("hook"), accountId, researchId, hook.slice(0, 160), scoreHook(hook), now],
    );
  }

  logAudit(accountId, research.workspace_id, `Wrote ${hooks.length} hook variants`, actor, "auto", researchId);
  return {
    ok: true,
    message: reply.ok
      ? `Wrote ${hooks.length} hooks · ${reply.provider}`
      : `Wrote ${hooks.length} local hooks (${reply.reason})`,
  };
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
  if (!["tiktok", "instagram", "youtube"].includes(post.platform)) {
    return { ok: false, error: "Only the TikTok, Instagram and YouTube drafts carry a video script." };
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
  const brand = getBrand(accountId);
  // The end card shows the address, so the video sends people to the site too.
  const site = siteAddress(brand);
  // The photo search needs the story's own words; the credit line needs the publisher. Neither is
  // drawn on screen, so they cannot turn into a claim.
  const research = post.research_id
    ? one<{ title: string; source: string }>(
        "SELECT title, source FROM research_items WHERE id = ? AND account_id = ?",
        [post.research_id, accountId],
      )
    : undefined;
  const rendered = await renderVideo(
    post.id,
    {
      ...script,
      ...(site ? { site } : {}),
      topic: `${research?.title ?? script.beats.join(" ")} ${(brand?.keywords ?? []).join(" ")}`,
      source: research?.source ?? "",
      brand: brand?.name ?? "",
    },
    brand?.colors?.primary ?? workspace?.accent ?? "#6bffb8",
  );
  if (!rendered.ok) return { ok: false, error: rendered.error };

  // Attribution is a licence condition on the free footage, so the credit goes in the post copy. An
  // older credit line is replaced, not kept: a second render can use footage from another library.
  if (rendered.credits.length > 0) {
    const clean = post.body.replace(/\n\nFootage and music:[\s\S]*$/, "").trimEnd();
    const credits = [...new Set(rendered.credits)].join(" · ");
    const body = `${clean}\n\nFootage and music: ${credits}`;
    if (body !== post.body) {
      execute("UPDATE social_posts SET body = ?, updated_at = ? WHERE id = ?", [
        body,
        new Date().toISOString(),
        post.id,
      ]);
    }
  }

  execute("UPDATE social_posts SET media_path = ?, updated_at = ? WHERE id = ?", [
    rendered.file,
    new Date().toISOString(),
    post.id,
  ]);
  logAudit(
    accountId,
    post.workspace_id,
    `Rendered ${Math.round(rendered.duration)}s ${post.platform} video`,
    actor,
    "auto",
    post.id,
  );

  return {
    ok: true,
    message: `Rendered a ${Math.round(rendered.duration)}s vertical video (${Math.round(
      rendered.bytes / 1024,
    )} KB)${rendered.footage > 0 ? ` with ${rendered.footage} free footage clip${rendered.footage === 1 ? "" : "s"}` : ""}${rendered.music ? " and a music bed" : ""}.`,
  };
}

/**
 * Makes a video for a story in one step: draft the video channels when they are missing, then
 * render. This is the button a person presses, and the same call Autopilot makes on its own, so
 * the manual path and the automatic path cannot drift apart.
 */
export async function makeVideoForStory(
  accountId: string,
  actor: string,
  researchId?: string,
): Promise<ActionOutcome> {
  const story = researchId
    ? one<{ id: string; workspace_id: string; title: string }>(
        "SELECT id, workspace_id, title FROM research_items WHERE id = ? AND account_id = ?",
        [researchId, accountId],
      )
    : one<{ id: string; workspace_id: string; title: string }>(
        "SELECT id, workspace_id, title FROM research_items WHERE account_id = ? ORDER BY created_at DESC LIMIT 1",
        [accountId],
      );
  if (!story) {
    return { ok: false, error: "No story to work from yet. Run a research sweep first." };
  }

  let post = one<{ id: string }>(
    "SELECT id FROM social_posts WHERE account_id = ? AND research_id = ? AND platform = 'tiktok' ORDER BY created_at DESC LIMIT 1",
    [accountId, story.id],
  );

  if (!post) {
    const drafted = await composeSocialPosts(accountId, actor, story.id, story.workspace_id, {
      platforms: ["tiktok", "youtube"],
    });
    if (!drafted.ok) return drafted;
    post = one<{ id: string }>(
      "SELECT id FROM social_posts WHERE account_id = ? AND research_id = ? AND platform = 'tiktok' ORDER BY created_at DESC LIMIT 1",
      [accountId, story.id],
    );
    if (!post) return { ok: false, error: "The draft came back without a video channel." };
  }

  return renderSocialVideoAction(accountId, actor, post.id);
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

  const iso = at.toISOString();
  const clash = one<{ id: string }>(
    `SELECT id FROM social_posts
     WHERE account_id = ? AND platform = ? AND scheduled_at = ? AND id <> ?
       AND status IN ('scheduled', 'pending_review')`,
    [accountId, post.platform, iso, post.id],
  );
  if (clash) {
    const label = PLATFORM_CHANNELS.find((channel) => channel.platform === post.platform)?.label ?? post.platform;
    return { ok: false, error: `${label} already has a post at that time — pick another slot.` };
  }

  try {
    execute(
      "UPDATE social_posts SET status = 'scheduled', scheduled_at = ?, error = NULL, updated_at = ? WHERE id = ?",
      [iso, new Date().toISOString(), post.id],
    );
  } catch {
    return { ok: false, error: "That time was just taken on this platform — pick another slot." };
  }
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

/**
 * A supported Graph API version. v21.0 is removed on 21 January 2027, so this defaults to v25.0
 * (supported to July 2028) and can be raised without a code change.
 */
const GRAPH_VERSION = process.env.META_GRAPH_VERSION || "v25.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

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

/**
 * Uploads the carousel PNGs as unpublished Page photos.
 * The Page token can do this for a Page the user adminsters; no extra service is needed.
 */
async function uploadFacebookPhotos(
  token: string,
  pageId: string,
  names: string[],
): Promise<{ ids: string[]; error?: string }> {
  const ids: string[] = [];
  for (const name of names) {
    let bytes: Buffer;
    try {
      bytes = await readFile(path.join(process.cwd(), ".data", "social", "cards", path.basename(name)));
    } catch {
      return { ids, error: `${name} is missing on disk. Make the cards again.` };
    }
    try {
      const form = new FormData();
      form.append("access_token", token);
      form.append("published", "false");
      form.append("source", new Blob([new Uint8Array(bytes)], { type: "image/png" }), path.basename(name));
      const response = await fetch(
        `${GRAPH_BASE}/${encodeURIComponent(pageId)}/photos`,
        { method: "POST", body: form, signal: AbortSignal.timeout(30_000) },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        id?: string;
        error?: { message?: string };
      };
      if (!response.ok || !payload.id) {
        return { ids, error: graphError(payload) };
      }
      ids.push(payload.id);
    } catch (error) {
      return {
        ids,
        error: error instanceof Error ? error.message : "network error",
      };
    }
  }
  return { ids };
}

async function postToFacebook(
  token: string,
  pageId: string,
  body: string,
  cards: string[] = [],
): Promise<PublishResult> {
  if (!pageId) return { ok: false, error: "This Facebook connection has no Page ID." };

  let mediaIds: string[] = [];
  let uploadNote = "";
  if (cards.length > 0) {
    const uploaded = await uploadFacebookPhotos(token, pageId, cards);
    mediaIds = uploaded.ids;
    if (uploaded.error && mediaIds.length === 0) {
      return { ok: false, error: `Facebook rejected the carousel images: ${uploaded.error}` };
    }
    if (uploaded.error) {
      uploadNote = ` Only ${mediaIds.length} of ${cards.length} cards uploaded: ${uploaded.error}.`;
    }
  }

  try {
    const params = new URLSearchParams({ message: body, access_token: token });
    mediaIds.forEach((mediaId, index) => {
      params.append(`attached_media[${index}]`, JSON.stringify({ media_fbid: mediaId }));
    });
    const response = await fetch(`${GRAPH_BASE}/${encodeURIComponent(pageId)}/feed`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      signal: AbortSignal.timeout(20_000),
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
      message:
        mediaIds.length > 0
          ? `Posted to the Facebook Page with ${mediaIds.length} card${mediaIds.length === 1 ? "" : "s"}.${uploadNote}`
          : "Posted to the Facebook Page.",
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

/**
 * The public origin a platform fetches media from. Instagram and YouTube take a URL, not a file,
 * so this app must be reachable on a public https address for those channels.
 */
export function publicBaseUrl(): string | null {
  const raw = (process.env.PUBLIC_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

const PUBLIC_URL_HELP =
  "Set PUBLIC_BASE_URL in Settings → Project settings → Secrets to the public https address of this app (for example https://marketing.yourdomain.com), then try again.";

/** Unguessable key that lets a platform fetch one post's files without a session. */
function publicKeyFor(post: { id: string; public_key?: string | null }): string {
  if (post.public_key) return post.public_key;
  const key = newToken();
  execute("UPDATE social_posts SET public_key = ? WHERE id = ?", [key, post.id]);
  return key;
}

function publicMediaUrl(kind: "card" | "video", name: string, key: string, base: string): string {
  return `${base}/api/public/${kind}/${encodeURIComponent(path.basename(name))}?k=${encodeURIComponent(key)}`;
}

type GraphReply =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

async function graphCall(
  pathName: string,
  params: Record<string, string>,
  method: "GET" | "POST",
): Promise<GraphReply> {
  const query = new URLSearchParams(params).toString();
  const url =
    method === "GET"
      ? `${GRAPH_BASE}/${pathName}?${query}`
      : `${GRAPH_BASE}/${pathName}`;
  try {
    const response = await fetch(url, {
      method,
      headers: method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : undefined,
      body: method === "POST" ? query : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) return { ok: false, error: graphError(payload) };
    return { ok: true, data: payload };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "network error" };
  }
}

function graphId(reply: GraphReply): string | null {
  if (!reply.ok) return null;
  const id = reply.data.id;
  return typeof id === "string" ? id : null;
}

/** Instagram processes a Reel after upload. Poll the container until it is ready. */
async function waitForInstagramContainer(
  containerId: string,
  token: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 3_000));
    const status = await graphCall(containerId, { fields: "status_code", access_token: token }, "GET");
    if (!status.ok) return { ok: false, error: status.error };
    const code = status.data.status_code;
    if (code === "FINISHED" || code === "PUBLISHED") return { ok: true };
    if (code === "ERROR" || code === "EXPIRED") {
      return { ok: false, error: `Instagram could not process the media (${String(code)}).` };
    }
  }
  return { ok: false, error: "Instagram did not finish processing the media in 30 seconds. Try again." };
}

type InstagramToken =
  | { ok: true; token: string; expiresAt: string | null }
  | { ok: false; error: string };

/**
 * Exchanges a long-lived Instagram token for a fresh one. Meta's long-lived tokens last 60 days.
 * Meta refuses to refresh a token younger than 24 hours, so this is best effort and never the
 * reason a working token is refused.
 */
async function refreshInstagramToken(token: string): Promise<InstagramToken> {
  const reply = await graphCall(
    "refresh_access_token",
    { grant_type: "ig_refresh_token", access_token: token },
    "GET",
  );
  if (!reply.ok) return { ok: false, error: reply.error };
  const fresh = typeof reply.data.access_token === "string" ? reply.data.access_token : token;
  const seconds = typeof reply.data.expires_in === "number" ? reply.data.expires_in : null;
  return {
    ok: true,
    token: fresh,
    expiresAt: seconds ? new Date(Date.now() + seconds * 1000).toISOString() : null,
  };
}

/**
 * Checks that the pasted token works and that the user ID belongs to it. It does not refresh:
 * Meta rejects a refresh of a token that is under 24 hours old, and a brand-new token must connect.
 */
async function validateInstagramToken(
  userId: string,
  token: string,
): Promise<{ ok: true; username: string | null } | { ok: false; error: string }> {
  const reply = await graphCall(
    encodeURIComponent(userId),
    { fields: "id,username", access_token: token },
    "GET",
  );
  if (!reply.ok) return { ok: false, error: reply.error };
  return { ok: true, username: typeof reply.data.username === "string" ? reply.data.username : null };
}

async function freshInstagramToken(connection: AccountRow): Promise<InstagramToken> {
  const expiry = connection.expires_at ? Date.parse(connection.expires_at) : Number.NaN;
  const soon = Number.isNaN(expiry) || expiry - Date.now() < 5 * 24 * 60 * 60 * 1000;
  if (!soon) {
    return { ok: true, token: connection.access_token, expiresAt: connection.expires_at ?? null };
  }
  const refreshed = await refreshInstagramToken(connection.access_token);
  if (!refreshed.ok) {
    // The stored token may still work: Meta refuses a refresh it considers too young.
    console.warn(`Instagram token refresh skipped: ${refreshed.error}`);
    return { ok: true, token: connection.access_token, expiresAt: connection.expires_at ?? null };
  }
  execute("UPDATE social_accounts SET access_token = ?, expires_at = ?, updated_at = ? WHERE id = ?", [
    refreshed.token,
    refreshed.expiresAt,
    new Date().toISOString(),
    connection.id,
  ]);
  return refreshed;
}

/**
 * Instagram Content Publishing. Images go as a carousel of the rendered cards, or as a Reel when a
 * video is rendered. Meta fetches every file from a public https URL and accepts JPEG images only.
 */
async function postToInstagram(
  connection: AccountRow,
  post: { id: string; public_key?: string | null },
  caption: string,
  cards: string[],
  mediaPath: string,
): Promise<PublishResult> {
  const userId = connection.external_id;
  if (!userId) return { ok: false, error: "This Instagram connection has no Instagram user ID." };
  const base = publicBaseUrl();
  if (!base) {
    return {
      ok: false,
      error: `Instagram fetches the image itself, so this app needs a public https address. ${PUBLIC_URL_HELP}`,
    };
  }
  if (cards.length === 0 && !mediaPath) {
    return {
      ok: false,
      error: "Instagram needs an image or a video. Make the 5 cards or render the video first.",
    };
  }

  const auth = await freshInstagramToken(connection);
  if (!auth.ok) return { ok: false, error: auth.error };
  const key = publicKeyFor(post);
  let container: string;

  // A rendered video is a Reel, which is what the person asked for by pressing Render. Cards win
  // only when no video exists.
  if (mediaPath) {
    const name = path.basename(mediaPath);
    if (!existsSync(path.join(process.cwd(), ".data", "social", name))) {
      return { ok: false, error: "The rendered video file is missing. Render it again." };
    }
    const reel = await graphCall(
      `${encodeURIComponent(userId)}/media`,
      {
        media_type: "REELS",
        video_url: publicMediaUrl("video", name, key, base),
        caption,
        share_to_feed: "true",
        access_token: auth.token,
      },
      "POST",
    );
    container = graphId(reel) ?? "";
    if (!container) {
      return {
        ok: false,
        error: `Instagram rejected the Reel: ${reel.ok ? "no container id returned" : reel.error}`,
      };
    }
    const ready = await waitForInstagramContainer(container, auth.token);
    if (!ready.ok) return { ok: false, error: ready.error };
  } else if (cards.length > 0) {
    const children: string[] = [];
    for (let index = 0; index < cards.length && index < 10; index += 1) {
      const jpeg = jpegCard(cards[index]);
      if (!jpeg) {
        return {
          ok: false,
          error: `Card ${index + 1} has no JPEG copy, and Instagram accepts JPEG only. Check that ffmpeg is available, then make the cards again.`,
        };
      }
      const child = await graphCall(
        `${encodeURIComponent(userId)}/media`,
        {
          image_url: publicMediaUrl("card", jpeg, key, base),
          is_carousel_item: "true",
          access_token: auth.token,
        },
        "POST",
      );
      const id = graphId(child);
      if (!id) {
        return {
          ok: false,
          error: `Instagram rejected card ${index + 1}: ${child.ok ? "no id returned" : child.error}`,
        };
      }
      children.push(id);
    }
    const parent = await graphCall(
      `${encodeURIComponent(userId)}/media`,
      {
        media_type: "CAROUSEL",
        children: children.join(","),
        caption,
        access_token: auth.token,
      },
      "POST",
    );
    container = graphId(parent) ?? "";
    if (!container) {
      return {
        ok: false,
        error: `Instagram rejected the carousel: ${parent.ok ? "no container id returned" : parent.error}`,
      };
    }
    // Meta fetches every image after it accepts the container. Publishing early says "media not ready".
    const ready = await waitForInstagramContainer(container, auth.token);
    if (!ready.ok) return { ok: false, error: ready.error };
  } else {
    return {
      ok: false,
      error: "Instagram needs an image or a video. Make the 5 cards or render the video first.",
    };
  }

  const published = await graphCall(
    `${encodeURIComponent(userId)}/media_publish`,
    { creation_id: container, access_token: auth.token },
    "POST",
  );
  const mediaId = graphId(published);
  if (!mediaId) {
    return {
      ok: false,
      error: `Instagram did not publish the post: ${published.ok ? "no media id returned" : published.error}`,
    };
  }

  const link = await graphCall(
    encodeURIComponent(mediaId),
    { fields: "permalink", access_token: auth.token },
    "GET",
  );
  const permalink = link.ok && typeof link.data.permalink === "string" ? link.data.permalink : undefined;
  return {
    ok: true,
    message: mediaPath
      ? "Posted a Reel to Instagram."
      : `Posted a ${cards.length}-card carousel to Instagram.`,

    externalId: mediaId,
    url: permalink,
  };
}

function youtubeTitle(body: string): string {
  const first =
    stripHashtags(body)
      .replace(/[<>]/g, "")
      .split(/\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "New video";
  const clipped = first.length > 90 ? `${first.slice(0, 87).trimEnd()}...` : first;
  return /#shorts/i.test(clipped) ? clipped : `${clipped} #Shorts`;
}

/**
 * YouTube caps the title at 100 characters and the description at 5000 bytes, not characters.
 * This cuts on a whole character so a multi-byte letter is never split.
 */
function byteSlice(value: string, maxBytes: number): string {
  if (Buffer.byteLength(value, "utf8") <= maxBytes) return value;
  let out = "";
  for (const char of value) {
    if (Buffer.byteLength(out + char, "utf8") > maxBytes) break;
    out += char;
  }
  return out;
}

async function youtubeAccessToken(
  connection: AccountRow,
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  if (!connection.client_id || !connection.client_secret || !connection.refresh_token) {
    return { ok: false, error: "This YouTube connection has no client ID, client secret or refresh token." };
  }
  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: connection.client_id,
        client_secret: connection.client_secret,
        refresh_token: connection.refresh_token,
        grant_type: "refresh_token",
      }).toString(),
      signal: AbortSignal.timeout(20_000),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!response.ok || !payload.access_token) {
      const reason = payload.error_description ?? payload.error ?? `http_${response.status}`;
      return { ok: false, error: `Google rejected the refresh token: ${String(reason).slice(0, 200)}` };
    }
    return { ok: true, token: payload.access_token };
  } catch (error) {
    return {
      ok: false,
      error: `Google token request failed: ${error instanceof Error ? error.message : "network error"}`,
    };
  }
}

/** YouTube Shorts upload: resumable request in two steps, then one PUT with the file. */
async function postToYouTube(
  connection: AccountRow,
  mediaPath: string,
  body: string,
): Promise<PublishResult> {
  if (!mediaPath) return { ok: false, error: "Render the video before publishing to YouTube." };
  const file = path.join(process.cwd(), ".data", "social", path.basename(mediaPath));
  let bytes: Buffer;
  try {
    bytes = await readFile(file);
  } catch {
    return { ok: false, error: "The rendered video file is missing. Render it again." };
  }

  const auth = await youtubeAccessToken(connection);
  if (!auth.ok) return { ok: false, error: auth.error };

  const description = /#shorts/i.test(body)
    ? byteSlice(body, 5_000)
    : `${byteSlice(body, 4_980)}\n\n#Shorts`;
  const title = youtubeTitle(body);

  try {
    const init = await fetch(
      "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${auth.token}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Length": String(bytes.byteLength),
          "X-Upload-Content-Type": "video/mp4",
        },
        body: JSON.stringify({
          snippet: { title, description, categoryId: "22" },
          status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
        }),
        signal: AbortSignal.timeout(20_000),
      },
    );
    if (!init.ok) {
      const failure = (await init.json().catch(() => ({}))) as { error?: { message?: string } };
      return {
        ok: false,
        error: `YouTube rejected the upload: ${String(failure.error?.message ?? `http_${init.status}`).slice(0, 220)}`,
      };
    }
    const location = init.headers.get("location");
    if (!location) return { ok: false, error: "YouTube returned no upload address." };

    const upload = await fetch(location, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4", "Content-Length": String(bytes.byteLength) },
      body: new Uint8Array(bytes),
      signal: AbortSignal.timeout(180_000),
    });
    const payload = (await upload.json().catch(() => ({}))) as {
      id?: string;
      status?: { privacyStatus?: string };
      error?: { message?: string };
    };
    if (!upload.ok || !payload.id) {
      return {
        ok: false,
        error: `YouTube rejected the video: ${String(payload.error?.message ?? `http_${upload.status}`).slice(0, 220)}`,
      };
    }

    const privacy = payload.status?.privacyStatus;
    return {
      ok: true,
      message:
        privacy && privacy !== "public"
          ? `Uploaded to YouTube, but Google kept it ${privacy}. An unaudited API project cannot publish publicly; open it in YouTube Studio to publish by hand.`
          : "Posted a YouTube Short.",
      externalId: payload.id,
      url: `https://youtu.be/${payload.id}`,
    };
  } catch (error) {
    return {
      ok: false,
      error: `YouTube request failed: ${error instanceof Error ? error.message : "network error"}`,
    };
  }
}

/** Reads the message a non-Meta provider sends back, so the operator sees the real reason. */
async function providerError(response: Response): Promise<string> {
  const payload = (await response.json().catch(() => ({}))) as {
    message?: unknown;
    error?: unknown;
    error_description?: unknown;
  };
  const nested =
    typeof payload.error === "object" && payload.error !== null
      ? (payload.error as { message?: unknown }).message
      : payload.error;
  const reason = payload.message ?? nested ?? payload.error_description;
  return typeof reason === "string" && reason.trim()
    ? reason.slice(0, 220)
    : `http_${response.status}`;
}

/**
 * LinkedIn organisation post. Storage note: the organization ID lives in `external_id`, because the
 * connect form sends one id field and the access token is the only secret this API needs.
 * Text only: LinkedIn needs a separate image upload step that this app does not do yet.
 */
async function postToLinkedIn(connection: AccountRow, body: string): Promise<PublishResult> {
  const organization = connection.external_id.trim();
  if (!organization) {
    return { ok: false, error: "This LinkedIn connection has no organization ID." };
  }
  try {
    const response = await fetch("https://api.linkedin.com/rest/posts", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${connection.access_token}`,
        "Content-Type": "application/json",
        "LinkedIn-Version": "202501",
        "X-Restli-Protocol-Version": "2.0.0",
      },
      body: JSON.stringify({
        author: `urn:li:organization:${organization}`,
        commentary: body,
        visibility: "PUBLIC",
        distribution: { feedDistribution: "MAIN_FEED" },
        lifecycleState: "PUBLISHED",
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      return { ok: false, error: `LinkedIn rejected the post: ${await providerError(response)}` };
    }
    const urn = response.headers.get("x-restli-id") ?? "";
    return {
      ok: true,
      message: urn
        ? "Posted to the LinkedIn Page as text."
        : "Posted to the LinkedIn Page as text. LinkedIn returned no post id.",
      ...(urn ? { externalId: urn, url: `https://www.linkedin.com/feed/update/${urn}/` } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      error: `LinkedIn request failed: ${error instanceof Error ? error.message : "network error"}`,
    };
  }
}

/**
 * Pinterest pin. Storage note: the board ID lives in `external_id`. Pinterest cannot post without an
 * image, so a post with no rendered card is refused here with a real reason.
 */
async function postToPinterest(
  connection: AccountRow,
  post: PostRow,
  body: string,
  cards: string[],
): Promise<PublishResult> {
  const boardId = connection.external_id.trim();
  if (!boardId) return { ok: false, error: "This Pinterest connection has no board ID." };
  const base = publicBaseUrl();
  if (!base) {
    return {
      ok: false,
      error: `Pinterest fetches the pin image itself, so this app needs a public https address. ${PUBLIC_URL_HELP}`,
    };
  }
  const jpeg = cards.length > 0 ? jpegCard(cards[0]) : null;
  if (!jpeg) {
    return {
      ok: false,
      error: "Pinterest needs an image. Make the 5 cards first, then publish again.",
    };
  }
  const title = body.split(/\n+/)[0].slice(0, 100) || "New pin";
  try {
    const response = await fetch("https://api.pinterest.com/v5/pins", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${connection.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        board_id: boardId,
        title,
        description: body,
        media_source: {
          source_type: "image_url",
          url: publicMediaUrl("card", jpeg, publicKeyFor(post), base),
        },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      return { ok: false, error: `Pinterest rejected the pin: ${await providerError(response)}` };
    }
    const payload = (await response.json().catch(() => ({}))) as { id?: string };
    return {
      ok: true,
      message: "Pinned to the Pinterest board.",
      ...(payload.id ? { externalId: payload.id, url: `https://www.pinterest.com/pin/${payload.id}/` } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      error: `Pinterest request failed: ${error instanceof Error ? error.message : "network error"}`,
    };
  }
}

/**
 * Google Business Profile local post. Storage note: `external_id` holds `accountId:locationId`,
 * because the connect form sends one id field and both ids are needed in the request path.
 * A photo is attached only when the app has a public address and a rendered card.
 */
async function postToGoogleBusiness(
  connection: AccountRow,
  post: PostRow,
  body: string,
  cards: string[],
): Promise<PublishResult> {
  const [accountId, locationId] = connection.external_id.split(":");
  if (!accountId?.trim() || !locationId?.trim()) {
    return {
      ok: false,
      error:
        "This Google Business Profile connection needs both the account ID and the location ID, joined by a colon.",
    };
  }
  const base = publicBaseUrl();
  const jpeg = cards.length > 0 ? jpegCard(cards[0]) : null;
  const photoUrl = base && jpeg ? publicMediaUrl("card", jpeg, publicKeyFor(post), base) : null;
  const brand = getBrand(post.account_id);
  const payload: Record<string, unknown> = { summary: body, languageCode: "en" };
  if (brand?.website) {
    payload.callToAction = { actionType: "LEARN_MORE", url: brand.website };
  }
  if (photoUrl) {
    payload.media = [{ mediaFormat: "PHOTO", sourceUrl: photoUrl }];
  }
  try {
    const response = await fetch(
      `https://mybusiness.googleapis.com/v4/accounts/${encodeURIComponent(
        accountId.trim(),
      )}/locations/${encodeURIComponent(locationId.trim())}/localPosts`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${connection.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20_000),
      },
    );
    if (!response.ok) {
      return {
        ok: false,
        error: `Google Business Profile rejected the post: ${await providerError(response)}`,
      };
    }
    const created = (await response.json().catch(() => ({}))) as { name?: string; searchUrl?: string };
    return {
      ok: true,
      message: photoUrl
        ? "Posted to the Google Business Profile with a photo."
        : "Posted to the Google Business Profile as text.",
      ...(created.name ? { externalId: created.name } : {}),
      ...(created.searchUrl ? { url: created.searchUrl } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      error: `Google Business Profile request failed: ${
        error instanceof Error ? error.message : "network error"
      }`,
    };
  }
}

/** One publisher per platform, so a sixth channel is one entry and no new branch. */
const PUBLISHERS: Record<
  SocialPlatform,
  (connection: AccountRow, post: PostRow, body: string, cards: string[]) => Promise<PublishResult>
> = {
  x: (connection, _post, body) => postToX(connection.access_token, body),
  facebook: (connection, _post, body, cards) =>
    postToFacebook(connection.access_token, connection.external_id, body, cards),
  tiktok: (connection, post, body) =>
    postToTikTok(connection.access_token, post.media_path ?? "", body),
  instagram: (connection, post, body, cards) =>
    postToInstagram(connection, post, body, cards, post.media_path ?? ""),
  youtube: (connection, post, body) => postToYouTube(connection, post.media_path ?? "", body),
  linkedin: (connection, _post, body) => postToLinkedIn(connection, body),
  pinterest: (connection, post, body, cards) => postToPinterest(connection, post, body, cards),
  google_business: (connection, post, body, cards) =>
    postToGoogleBusiness(connection, post, body, cards),
};

const linkBackfilled = new Set<string>();

/**
 * Drafts saved before the site link existed get the owner's real address, once per process.
 * Only posts that have not gone out are touched.
 */
export function ensureSiteLinks(accountId: string): void {
  if (linkBackfilled.has(accountId)) return;
  linkBackfilled.add(accountId);
  const site = siteAddress(getBrand(accountId));
  if (!site) return;
  const host = site.replace(/^https?:\/\//i, "");
  const rows = all<{ id: string; platform: string; body: string }>(
    `SELECT id, platform, body FROM social_posts
     WHERE account_id = ? AND status IN ('draft', 'pending_review', 'scheduled')
       AND body NOT LIKE ?`,
    [accountId, `%${host}%`],
  );
  for (const row of rows) {
    if (!isPlatform(row.platform)) continue;
    const next = withSiteLink(row.body, site, limitFor(row.platform));
    if (next !== row.body) {
      execute("UPDATE social_posts SET body = ? WHERE id = ?", [next, row.id]);
    }
  }
}

export async function publishSocialPost(
  accountId: string,
  actor: string,
  postId: string,
): Promise<ActionOutcome> {
  const post = one<PostRow>(
    "SELECT id, account_id, workspace_id, platform, body, script_json, research_id, status, scheduled_at, media_path, cards_json, public_key, error FROM social_posts WHERE id = ? AND account_id = ?",
    [postId, accountId],
  );
  if (!post) return { ok: false, error: "Post not found." };
  if (post.status === "posted") return { ok: false, error: "That post already went out." };
  const cards = cardNames(post);
  if (post.status === "pending_review") {
    return { ok: false, error: "Approve this post before publishing it." };
  }
  if (!isPlatform(post.platform)) return { ok: false, error: "Unknown platform on this post." };

  const channel = PLATFORM_CHANNELS.find((item) => item.platform === post.platform);
  const connection = one<AccountRow>(
    "SELECT id, workspace_id, platform, handle, external_id, access_token, refresh_token, client_id, client_secret, expires_at, status FROM social_accounts WHERE account_id = ? AND platform = ?",
    [accountId, post.platform],
  );
  if (!connectionReady(connection)) {
    const label = channel?.label ?? post.platform;
    execute("UPDATE social_posts SET status = 'blocked', error = ?, updated_at = ? WHERE id = ?", [
      `Connect a ${label} account first.`,
      new Date().toISOString(),
      post.id,
    ]);
    return {
      ok: false,
      error: `No ${label} account is connected. Add one in Social → Connections.`,
    };
  }
  const live = connection as AccountRow;

  // Every post that goes out carries the site address. Older drafts get it here too.
  const body = withSiteLink(post.body, siteAddress(getBrand(accountId)), limitFor(post.platform));
  if (body !== post.body) {
    execute("UPDATE social_posts SET body = ?, updated_at = ? WHERE id = ?", [
      body,
      new Date().toISOString(),
      post.id,
    ]);
  }
  const result = await PUBLISHERS[post.platform](live, post, body, cards);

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
  void fireWebhook(accountId, "post.published", {
    postId: post.id,
    platform: post.platform,
    url: result.url ?? null,
    externalId: result.externalId ?? null,
    body,
  });

  return { ok: true, message: result.message };
}

export async function connectSocialAccount(
  accountId: string,
  actor: string,
  input: {
    platform: string;
    handle: string;
    externalId: string;
    token: string;
    refreshToken?: string;
    clientId?: string;
    clientSecret?: string;
  },
): Promise<ActionOutcome> {
  if (!isPlatform(input.platform)) {
    return {
      ok: false,
      error:
        "Choose X, Facebook, TikTok, Instagram, YouTube, LinkedIn, Pinterest or Google Business Profile.",
    };
  }
  const channel = PLATFORM_CHANNELS.find((item) => item.platform === input.platform);
  const label = channel?.label ?? input.platform;
  let handle = input.handle.trim().replace(/^@+/, "").slice(0, 80);

  if (input.platform === "youtube") {
    if (!input.clientId?.trim() || !input.clientSecret?.trim() || !input.refreshToken?.trim()) {
      return { ok: false, error: "YouTube needs the client ID, the client secret and the refresh token." };
    }
  } else if (!input.token.trim()) {
    return { ok: false, error: `Paste the ${label} access token.` };
  }
  if (input.platform === "facebook" && !input.externalId.trim()) {
    return { ok: false, error: "Facebook needs the numeric Page ID as well as the token." };
  }
  if (input.platform === "instagram" && !input.externalId.trim()) {
    return { ok: false, error: "Instagram needs the numeric Instagram user ID as well as the token." };
  }
  if (input.platform === "linkedin" && !input.externalId.trim()) {
    return { ok: false, error: "LinkedIn needs the numeric organization ID as well as the token." };
  }
  if (input.platform === "pinterest" && !input.externalId.trim()) {
    return { ok: false, error: "Pinterest needs the board ID as well as the token." };
  }
  if (input.platform === "google_business") {
    const [accountId, locationId] = input.externalId.split(":");
    if (!accountId?.trim() || !locationId?.trim()) {
      return {
        ok: false,
        error:
          "Google Business Profile needs the account ID and the location ID, written as accountId:locationId.",
      };
    }
  }

  // A bad Instagram token must be refused now, not on the first scheduled post. Validation is a
  // read, because Meta will not refresh a token that is under 24 hours old. The expiry is learned
  // on the first successful refresh at publish time.
  const token = input.token.trim();
  const expiresAt: string | null = null;
  if (input.platform === "instagram") {
    const checked = await validateInstagramToken(input.externalId.trim(), token);
    if (!checked.ok) {
      return { ok: false, error: `Instagram rejected the token: ${checked.error}` };
    }
    if (!handle && checked.username) handle = checked.username.slice(0, 80);
  }

  const now = new Date().toISOString();
  execute(
    `INSERT INTO social_accounts
      (id, account_id, workspace_id, platform, handle, external_id, access_token, refresh_token, client_id, client_secret, expires_at, status, created_at, updated_at)
     VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'connected', ?, ?)
     ON CONFLICT(account_id, platform) DO UPDATE SET
       handle = excluded.handle,
       external_id = excluded.external_id,
       access_token = excluded.access_token,
       refresh_token = excluded.refresh_token,
       client_id = excluded.client_id,
       client_secret = excluded.client_secret,
       expires_at = excluded.expires_at,
       status = 'connected',
       updated_at = excluded.updated_at`,
    [
      newId("soca"),
      accountId,
      input.platform,
      handle,
      input.externalId.trim().slice(0, 120),
      token,
      input.refreshToken?.trim() ?? "",
      input.clientId?.trim() ?? "",
      input.clientSecret?.trim() ?? "",
      expiresAt,
      now,
      now,
    ],
  );

  logAudit(
    accountId,
    null,
    `Connected ${label} account${handle ? ` @${handle.slice(0, 40)}` : ""}`,
    actor,
    "updated",
    null,
  );
  return {
    ok: true,
    message: `${label} connected${handle ? ` as @${handle}` : ""}.`,
  };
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

/* ------------------------------------------------------------------ YouTube results */

export type YouTubeVideoResult = {
  id: string;
  title: string;
  publishedAt: string;
  views: number;
  likes: number;
  comments: number;
  url: string;
};

export type YouTubeResults =
  | {
      ok: true;
      channel: string;
      videos: YouTubeVideoResult[];
      fetchedAt: string;
      note: string;
    }
  | { ok: false; error: string };

type YouTubeList = {
  items?: Record<string, unknown>[];
  error?: { message?: string };
};

async function youtubeGet(url: string, token: string): Promise<YouTubeList> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  const payload = (await response.json().catch(() => ({}))) as YouTubeList;
  if (!response.ok) {
    return { error: { message: payload.error?.message ?? `http_${response.status}` } };
  }
  return payload;
}

/**
 * Reads the numbers YouTube itself reports for the connected channel's recent uploads.
 * Nothing is stored and nothing is estimated: every number comes from the YouTube Data API,
 * and a failure is returned as a failure.
 */
export async function readYouTubeResults(accountId: string, limit = 10): Promise<YouTubeResults> {
  const connection = one<AccountRow>(
    `SELECT id, workspace_id, platform, handle, external_id, access_token, refresh_token,
            client_id, client_secret, expires_at, status
     FROM social_accounts WHERE account_id = ? AND platform = 'youtube'`,
    [accountId],
  );
  if (!connection) return { ok: false, error: "YouTube is not connected for this account." };
  if (connection.status !== "connected") {
    return { ok: false, error: `This YouTube connection is ${connection.status}. Connect it again.` };
  }

  const auth = await youtubeAccessToken(connection);
  if (!auth.ok) return { ok: false, error: auth.error };

  const channel = await youtubeGet(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails&mine=true",
    auth.token,
  );
  if (channel.error) {
    return { ok: false, error: `YouTube rejected the channel read: ${String(channel.error.message ?? "").slice(0, 200)}` };
  }
  const channelItem = channel.items?.[0] as
    | { snippet?: { title?: string }; contentDetails?: { relatedPlaylists?: { uploads?: string } } }
    | undefined;
  const uploads = channelItem?.contentDetails?.relatedPlaylists?.uploads ?? "";
  if (!uploads) {
    return { ok: false, error: "YouTube returned no uploads list for this channel." };
  }

  const playlist = await youtubeGet(
    `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=${Math.min(
      50,
      Math.max(1, limit),
    )}&playlistId=${encodeURIComponent(uploads)}`,
    auth.token,
  );
  if (playlist.error) {
    return { ok: false, error: `YouTube rejected the upload list: ${String(playlist.error.message ?? "").slice(0, 200)}` };
  }
  const ids = (playlist.items ?? [])
    .map((item) => {
      const details = item.contentDetails as { videoId?: string } | undefined;
      return details?.videoId ?? "";
    })
    .filter(Boolean);
  if (ids.length === 0) {
    return {
      ok: true,
      channel: channelItem?.snippet?.title ?? "",
      videos: [],
      fetchedAt: new Date().toISOString(),
      note: "This channel has no public uploads yet.",
    };
  }

  const videos = await youtubeGet(
    `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${encodeURIComponent(
      ids.join(","),
    )}`,
    auth.token,
  );
  if (videos.error) {
    return { ok: false, error: `YouTube rejected the video read: ${String(videos.error.message ?? "").slice(0, 200)}` };
  }

  const list: YouTubeVideoResult[] = (videos.items ?? []).map((item) => {
    const snippet = (item.snippet ?? {}) as { title?: string; publishedAt?: string };
    const stats = (item.statistics ?? {}) as {
      viewCount?: string;
      likeCount?: string;
      commentCount?: string;
    };
    const id = String(item.id ?? "");
    return {
      id,
      title: snippet.title ?? "",
      publishedAt: snippet.publishedAt ?? "",
      views: Number(stats.viewCount ?? 0) || 0,
      likes: Number(stats.likeCount ?? 0) || 0,
      comments: Number(stats.commentCount ?? 0) || 0,
      url: id ? `https://www.youtube.com/watch?v=${id}` : "",
    };
  });

  return {
    ok: true,
    channel: channelItem?.snippet?.title ?? "",
    videos: list,
    fetchedAt: new Date().toISOString(),
    note: "Numbers reported by the YouTube Data API for this channel.",
  };
}
