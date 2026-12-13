import { createHash } from "node:crypto";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Real b-roll photos for the social video, from Openverse.
 *
 * Openverse aggregates public-domain and Creative Commons archives. Only CC0 and public-domain
 * mark images are requested, so a commercial post needs no permission and no credit line.
 * No key and no account are needed. It is a free public service with a low anonymous rate limit,
 * so the search runs once per render, is cached on disk, and a failure only costs the photo: the
 * video falls back to a drawn background.
 */

export type BrollPhoto = { file: string; page: string; creator: string; license: string };

const DIR = path.join(process.cwd(), ".data", "social", "broll");
const API = "https://api.openverse.org/v1/images/";
const MIN_BYTES = 40_000;
const MAX_BYTES = 12_000_000;

type OpenverseResult = {
  url?: string;
  thumbnail?: string;
  creator?: string;
  license?: string;
  foreign_landing_url?: string;
  width?: number;
  height?: number;
};

const STOP = new Set([
  "about",
  "after",
  "again",
  "against",
  "among",
  "because",
  "before",
  "being",
  "between",
  "could",
  "every",
  "first",
  "their",
  "there",
  "these",
  "those",
  "under",
  "where",
  "which",
  "while",
  "would",
  "with",
  "from",
  "into",
  "more",
  "most",
  "than",
  "that",
  "this",
  "will",
  "your",
  "have",
  "says",
  "said",
  "new",
  "now",
  "for",
  "and",
  "the",
]);

/**
 * Turns a story headline and the brand words into a picture search a stock archive can answer.
 * The words are only used to look for photos; nothing from the story is written on screen.
 */
export function photoQuery(topic: string, brandWords: string[] = []): string {
  const words = `${topic} ${brandWords.join(" ")}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 3 && !STOP.has(word) && !/^\d+$/.test(word));
  const unique = [...new Set(words)].slice(0, 5);
  return unique.length > 0 ? unique.join(" ") : "small business owner";
}

function hash(value: string): string {
  return createHash("sha1").update(value).digest("hex").slice(0, 16);
}

async function download(url: string, file: string): Promise<boolean> {
  try {
    const response = await fetch(url, {
      headers: { Accept: "image/jpeg,image/png,image/*" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return false;
    const type = response.headers.get("content-type") ?? "";
    if (!type.startsWith("image/")) return false;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < MIN_BYTES || bytes.length > MAX_BYTES) return false;
    await writeFile(file, bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * Up to `count` photos for a query. Files are cached by query and index, so a repeat render
 * costs no network call. An empty array means "no photos on hand": the caller draws its own.
 */
export async function photosFor(topic: string, count: number, brandWords: string[] = []): Promise<BrollPhoto[]> {
  if (count <= 0) return [];
  const query = photoQuery(topic, brandWords);
  const key = hash(query);
  try {
    await mkdir(DIR, { recursive: true });
  } catch {
    return [];
  }

  const photos: BrollPhoto[] = [];
  // Reuse a cached set when every file is still there.
  try {
    const cached = await readdir(DIR);
    for (let index = 0; photos.length < count; index += 1) {
      const file = `${key}-${index}.jpg`;
      if (!cached.includes(file)) break;
      photos.push({ file: path.join(DIR, file), page: "", creator: "", license: "" });
    }
  } catch {
    // no cache yet
  }
  if (photos.length >= count) return photos;

  let payload: { results?: OpenverseResult[] };
  try {
    const url = new URL(API);
    url.searchParams.set("q", query);
    url.searchParams.set("license", "cc0,pdm");
    url.searchParams.set("size", "large");
    url.searchParams.set("page_size", "20");
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "MarketingAI/1.0" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return photos;
    payload = (await response.json()) as { results?: OpenverseResult[] };
  } catch {
    return photos;
  }

  const results = (payload.results ?? []).filter(
    (result) => typeof result.url === "string" && (result.width ?? 0) >= 900,
  );
  for (const result of results) {
    if (photos.length >= count) break;
    const file = path.join(DIR, `${key}-${photos.length}.jpg`);
    const url = result.url ?? "";
    if (!url) continue;
    if (!(await download(url, file))) continue;
    photos.push({
      file,
      page: result.foreign_landing_url ?? "",
      creator: result.creator ?? "",
      license: result.license ?? "",
    });
  }
  return photos;
}
