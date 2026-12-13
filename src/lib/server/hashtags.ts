import type { SocialPlatform } from "@/lib/types";

/**
 * Hashtags are built from the saved brand keywords and the story headline.
 * No model call and no invented tags: every tag comes from real saved text.
 */

const BLOCKED = new Set([
  "fyp",
  "foryou",
  "foryoupage",
  "viral",
  "follow4follow",
  "followforfollow",
  "like4like",
  "l4l",
  "tagsforlikes",
  "instagood",
  "photooftheday",
]);

const STOP = new Set(
  "the and for with your our this that from about into out over under after before more most other some such only also just very can will would could should may might must does did doing been being its its new how why what when who whom whose you are was were has have not but they their them then than".split(
    /\s+/,
  ),
);

const LIMIT: Record<SocialPlatform, number> = {
  x: 2,
  facebook: 3,
  tiktok: 5,
  instagram: 8,
  youtube: 4,
  linkedin: 4,
  pinterest: 6,
  google_business: 3,
};
const MAX_TAG = 24;

function makeTag(raw: string): string {
  // Two-letter keywords matter here: "ai", "seo", "pr".
  const words = raw
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((word) => word.length > 1 && !STOP.has(word));
  if (words.length === 0) return "";
  let tag = words[0];
  for (const word of words.slice(1)) {
    tag += word[0].toUpperCase() + word.slice(1);
  }
  if (tag.length > MAX_TAG) tag = tag.slice(0, MAX_TAG);
  if (tag.length < 2) return "";
  if (BLOCKED.has(tag.toLowerCase())) return "";
  return tag;
}

export function buildHashtags(input: {
  platform: SocialPlatform;
  keywords?: string[];
  pillars?: string[];
  title?: string;
  brandName?: string;
}): string[] {
  const tags: string[] = [];
  const push = (value: string) => {
    const tag = makeTag(value);
    if (!tag) return;
    if (tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) return;
    tags.push(tag);
  };

  for (const keyword of input.keywords ?? []) push(keyword);
  for (const pillar of input.pillars ?? []) push(pillar);

  // Proper nouns in the headline are the real subject of the story.
  const nouns = (input.title ?? "").match(/\b[A-Z][a-z]{2,}\b/g) ?? [];
  for (const noun of nouns.slice(0, 4)) {
    if (noun === input.brandName) continue;
    push(noun);
  }

  return tags.slice(0, LIMIT[input.platform]).map((tag) => `#${tag}`);
}

/** Remove every tag a model wrote, so only our list decides the tags. */
export function stripHashtags(value: string): string {
  return value
    .replace(/(^|\s)#[A-Za-z0-9_]+/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+$/, "");
}

/** Append tags only when the whole post still fits the platform limit. */
export function appendHashtags(body: string, tags: string[], limit: number): string {
  if (tags.length === 0) return stripHashtags(body).slice(0, limit);
  const base = stripHashtags(body).slice(0, limit);
  const room = limit - base.length - 2;
  if (room < 6) return base;
  let kept = "";
  for (const tag of tags) {
    const next = kept ? `${kept} ${tag}` : tag;
    if (next.length > room) break;
    kept = next;
  }
  if (!kept) return base;
  return `${base}\n\n${kept}`.slice(0, limit);
}
