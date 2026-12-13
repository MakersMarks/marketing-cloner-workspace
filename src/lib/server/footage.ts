/**
 * Free, licensed footage and music for the video renderer.
 *
 * Source: Wikimedia Commons. It needs no key, no account and no payment, and every file carries its
 * licence and author in the metadata, which we keep for the credit line. The server downloads a
 * clip once, cuts four seconds of it to a silent 1080x1920 file, and caches it by URL, so a re-render
 * costs nothing.
 *
 * Nothing here invents material. If the search returns nothing usable, or a download fails, the
 * caller falls back to the drawn backdrop and says so.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegStatic from "ffmpeg-static";

const run = promisify(execFile);
const API = "https://commons.wikimedia.org/w/api.php";
const UA = "AutoGrantMarketingAI/1.0 (video renderer; contact: owner of this app)";

export type FootageClip = {
  file: string;
  title: string;
  credit: string;
  seconds: number;
};

type CommonsFile = {
  title: string;
  url: string;
  width: number;
  height: number;
  size: number;
  /** Length in seconds when the API reports it; 0 when unknown. */
  duration: number;
  license: string;
  artist: string;
};

function binary(): string {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  if (ffmpegStatic) return ffmpegStatic;
  throw new Error("No ffmpeg binary is available.");
}

function cacheDir(): string {
  return path.join(process.cwd(), ".data", "social", "footage");
}

function keyOf(url: string): string {
  return createHash("sha1").update(url).digest("hex").slice(0, 16);
}

/** Commons adds utm parameters to the URL, which breaks an extension test and the cache key. */
function cleanUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url;
  }
}

function stripTags(value: string): string {
  return value
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Search Commons for media of one kind. Returns the files with a direct URL and a licence line. */
async function search(kind: "video" | "audio", query: string, limit: number): Promise<CommonsFile[]> {
  const words = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2)
    .slice(0, 4)
    .join(" ");
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: `filetype:${kind} ${words || "business"}`,
    gsrnamespace: "6",
    gsrlimit: String(limit * 4),
    prop: "imageinfo",
    iiprop: "url|size|extmetadata",
    format: "json",
    origin: "*",
  });

  const response = await fetch(`${API}?${params}`, {
    headers: { "user-agent": UA },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Commons search answered ${response.status}`);
  const body = (await response.json()) as {
    query?: { pages?: Record<string, { title: string; imageinfo?: Array<Record<string, unknown>> }> };
  };
  const pages = body.query?.pages ?? {};
  const out: CommonsFile[] = [];
  for (const page of Object.values(pages)) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const url = String(info.url ?? "");
    const width = Number(info.width ?? 0);
    const height = Number(info.height ?? 0);
    const size = Number(info.size ?? 0);
    const meta = (info.extmetadata ?? {}) as Record<string, { value?: string }>;
    if (!url) continue;
    out.push({
      title: page.title.replace(/^File:/, ""),
      url,
      width,
      height,
      size,
      duration: Number((info as { duration?: number }).duration ?? 0),
      license: stripTags(meta.LicenseShortName?.value ?? "see the file page"),
      artist: stripTags(meta.Artist?.value ?? "unknown author"),
    });
  }
  return out;
}

/**
 * The small MP4/WebM copy Commons keeps for playback. Originals are often 400 MB and 8K, which is
 * far too slow to fetch inside a render; the 480p copy is a few megabytes and looks fine under
 * captions once it is cropped to 1080x1920.
 */
async function transcoded(title: string): Promise<string[]> {
  const params = new URLSearchParams({
    action: "query",
    titles: title,
    prop: "videoinfo",
    viprop: "derivatives",
    format: "json",
    origin: "*",
  });
  try {
    const response = await fetch(`${API}?${params}`, {
      headers: { "user-agent": UA },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return [];
    const body = (await response.json()) as {
      query?: {
        pages?: Record<string, { videoinfo?: Array<{ derivatives?: Array<{ src: string; transcodekey: string }> }> }>;
      };
    };
    const page = Object.values(body.query?.pages ?? {})[0];
    const list = page?.videoinfo?.[0]?.derivatives ?? [];
    // 480p first: big enough to crop, small enough to fetch whole. 720p is the fallback when the
    // 480p copy is missing, and 360p is the last resort for a very long clip.
    const rank = (key: string) =>
      key.includes("480p") ? 0 : key.includes("360p") ? 1 : key.includes("720p") ? 2 : 9;
    const usable = list
      .filter((item) => /\/(480|720|360)p\./i.test(item.src) || /\.(webm|mp4|mov)$/i.test(item.src))
      .sort((a, b) => rank(a.transcodekey) - rank(b.transcodekey));
    return usable.map((item) => item.src);
  } catch {
    return [];
  }
}

/** Download one file to the cache, with a size cap so a huge master cannot stall a render. */
async function download(url: string, target: string, maxBytes: number): Promise<boolean> {
  try {
    const response = await fetch(url, {
      headers: { "user-agent": UA },
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) return false;
    const buffer = Buffer.from(await response.arrayBuffer());
    // A truncated webm has no seek index, and the cut then fails, so only whole files are kept.
    if (buffer.byteLength < 10_000 || buffer.byteLength > maxBytes) return false;
    const { writeFile } = await import("node:fs/promises");
    await writeFile(target, buffer);
    return true;
  } catch {
    return false;
  }
}

/**
 * Free clips for a topic, cut and cropped for the renderer. Any clip that fails to download or cut
 * is dropped: the caller uses what is left, or the drawn backdrop when nothing is left.
 */
/**
 * Neutral motion to fall back on when the story words find nothing. These are illustrative, not a
 * claim about the story, and every clip keeps its credit line in `credits`.
 */
/**
 * Neutral motion only. A disassembly tutorial under a grant story is not b-roll, it is wrong, so
 * the fallback pool is deliberately abstract: sky, city, light, paper. The topic's own results are
 * used only when the title shares a word with the story.
 */
const GENERIC_VIDEO = ["sunlight through trees", "city street timelapse", "ocean waves", "flowers close up"];
const GENERIC_AUDIO = ["ambient music", "background music", "ambient"];

function words(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 3);
}

export async function footageFor(topic: string, count: number): Promise<FootageClip[]> {
  const dir = cacheDir();
  await mkdir(dir, { recursive: true });
  // Real stock b-roll first, when a free Pixabay key is set.
  const stock = await stockClips(topic, count);
  if (stock.length >= count) return stock;
  const seen = new Set<string>();
  const found: CommonsFile[] = [];
  const topicWords = new Set(words(topic));
  // Visual subjects first: a story's own words almost never name a Commons file, and a laboratory
  // or a signing desk is the picture a human editor would pick anyway.
  const plan = [
    ...visualQueries(topic).map((query) => ({ query, proof: false })),
    { query: topic, proof: true },
    ...GENERIC_VIDEO.map((query) => ({ query, proof: false })),
  ];
  for (const step of plan) {
    if (found.length >= count * 6) break;
    const onTopic = step.proof;
    try {
      for (const file of await search("video", step.query, count)) {
        if (seen.has(file.url)) continue;
        // The story's own search must prove a shared word; the neutral pool needs no proof.
        if (onTopic && !words(file.title).some((word) => topicWords.has(word))) continue;
        seen.add(file.url);
        found.push(file);
      }
    } catch {
      // Try the next query.
    }
  }
  if (found.length === 0) return [];

  const usable = found
    .map((file) => ({ ...file, url: cleanUrl(file.url) }))
    .filter((file) => /\.(webm|mp4|ogv|mov)$/i.test(file.url))
    .filter((file) => file.width >= 640 && file.height >= 360)
    // Short clips are small, bright and easy to cut; an hour-long lecture is none of those.
    .filter((file) => file.duration === 0 || file.duration <= 240)
    .slice(0, Math.max(count * 5, 10));

  if (process.env.FOOTAGE_DEBUG === "1") console.log("[footage] found", found.length, "usable", usable.length);
  const clips: Array<FootageClip & { score: number }> = [];
  for (const file of usable) {
    const key = keyOf(file.url);
    const out = path.join(dir, `${key}.mp4`);
    const credit = `${file.title} — ${file.artist} — ${file.license} (Wikimedia Commons)`;
    if (!existsSync(out)) {
      // Prefer the small playback copy. ffmpeg reads the URL directly and seeks to 1 s, so a long
      // file never lands on disk in full: only the bytes around the four seconds we keep.
      // The static ffmpeg build crashes on an HTTPS input, so fetch the file and cut from disk.
      // Copies are tried in size order until one arrives under the cap.
      const options = [...(await transcoded(`File:${file.title}`))];
      if (file.size <= 25_000_000) options.push(file.url);
      const source = path.join(dir, `${key}.source`);
      let fetched = false;
      for (const url of options) {
        if (await download(url, source, 40_000_000)) {
          fetched = true;
          break;
        }
      }
      if (!fetched) continue;
      try {
        await cut(source, out);
      } catch {
        // A broken, blocked or unsupported file is skipped.
      } finally {
        await rm(source, { force: true }).catch(() => undefined);
      }
    }

    const info = await stat(out).catch(() => null);
    if (!info || info.size < 20_000) continue;
    // A backlit or dark clip reads as mud under the caption wash.
    const look = await lookOf(out);
    if (process.env.FOOTAGE_DEBUG === "1")
      console.log("[footage]", file.title.slice(0, 45), look);
    if (!look.ok) {
      await rm(out, { force: true }).catch(() => undefined);
      continue;
    }
    clips.push({ file: out, title: file.title, credit, seconds: 4, score: scoreOf(file.title, look, topicWords) });
  }

  // Best first: a shared word with the story, then a normal exposure. Stock clips come first.
  const ranked = clips
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(0, count - stock.length))
    .map((clip) => ({ file: clip.file, title: clip.title, credit: clip.credit, seconds: clip.seconds }));
  return [...stock, ...ranked];
}

/**
 * How a clip looks under captions. YLOW is the 10th brightness percentile, YAVG the mean. A backlit
 * silhouette has a bright sky and near-black leaves: a high spread with a crushed YLOW. That kind of
 * clip looks like mud once the caption wash goes over it, so it is rejected.
 */
type Look = { ok: boolean; yavg: number; ylow: number; spread: number };

async function lookOf(file: string): Promise<Look> {
  try {
    const { stdout } = await run(
      binary(),
      [
        "-nostdin",
        "-i",
        file,
        "-vf",
        "signalstats,metadata=print:file=-",
        "-frames:v",
        "10",
        "-f",
        "null",
        "-",
      ],
      { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 },
    );
    const values = (name: string) =>
      [...stdout.matchAll(new RegExp(`lavfi\\.signalstats\\.${name}=([\\d.]+)`, "g"))].map(
        (match) => Number(match[1]),
      );
    const mean = (list: number[]) =>
      list.length === 0 ? 0 : list.reduce((sum, value) => sum + value, 0) / list.length;
    const yavg = mean(values("YAVG"));
    const ylow = mean(values("YLOW"));
    const yhigh = mean(values("YHIGH"));
    const spread = yhigh - ylow;
    // Too dark, blown out, or backlit.
    const ok = yavg >= 65 && yavg <= 200 && !(ylow < 30 && spread > 120);
    return { ok, yavg, ylow, spread };
  } catch {
    return { ok: true, yavg: 112, ylow: 60, spread: 90 };
  }
}

/**
 * Which pictures suit a story, when the story words find nothing on Commons. These are b-roll
 * subjects, not claims: a laboratory clip under a biotech grant hides no fact.
 */
const VISUAL_WORDS: Record<string, string> = {
  grant: "signing documents",
  grants: "signing documents",
  funding: "business meeting",
  funded: "business meeting",
  investment: "business meeting",
  biotech: "laboratory microscope",
  biopharma: "laboratory microscope",
  pharma: "laboratory microscope",
  pharmaceutical: "laboratory microscope",
  medical: "hospital corridor",
  health: "hospital corridor",
  solar: "solar panels",
  energy: "power lines sunset",
  climate: "wind turbines field",
  agricultur: "farm field aerial",
  software: "computer code screen",
  cloud: "server room",
  startup: "office team working",
  hire: "office team working",
  tax: "paperwork desk",
  legal: "law books library",
  research: "laboratory microscope",
  award: "award ceremony",
};

/** Visual subjects named by the story's own words. */
function visualQueries(topic: string): string[] {
  const found = new Set<string>();
  // Three-letter words count here, so "bio" can point at a laboratory.
  const tokens = topic
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2);
  for (const word of tokens) {
    for (const [key, query] of Object.entries(VISUAL_WORDS)) {
      if (word.startsWith(key)) found.add(query);
    }
  }
  return [...found].slice(0, 2);
}

/** Higher is better: a shared word with the story, a normal exposure, and no crushed shadows. */
function scoreOf(title: string, look: Look, topicWords: Set<string>): number {
  const matches = words(title).filter((word) => topicWords.has(word)).length;
  const exposure = 1 - Math.min(1, Math.abs(look.yavg - 112) / 70);
  const clean = look.ylow >= 40 ? 1 : 0;
  return matches * 2 + exposure + clean * 0.5;
}

/**
 * Pixabay b-roll, when a free API key is set. Commons is a public archive, not a stock library: for a
 * business story it returns sign-language clips and old summit footage. A free Pixabay account gives
 * real, on-topic b-roll under a licence that allows business use. Without the key this step is
 * skipped. Pexels is not used: it paused new API keys.
 */
async function stockClips(topic: string, count: number): Promise<FootageClip[]> {
  const key = process.env.PIXABAY_API_KEY?.trim();
  if (!key) return [];
  const dir = cacheDir();
  await mkdir(dir, { recursive: true });
  const queries = [...visualQueries(topic), words(topic).slice(0, 3).join(" ")].filter(
    (query) => query.length > 2,
  );
  const clips: FootageClip[] = [];
  for (const query of queries) {
    if (clips.length >= count) break;
    let body: {
      hits?: Array<{
        id: number;
        duration: number;
        user?: string;
        pageURL?: string;
        videos?: Record<string, { url: string; width: number; height: number }>;
      }>;
    } = {};
    try {
      const params = new URLSearchParams({
        key,
        q: query,
        per_page: "6",
        video_type: "film",
        safesearch: "true",
      });
      const response = await fetch(`https://pixabay.com/api/videos/?${params}`, {
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) continue;
      body = (await response.json()) as typeof body;
    } catch {
      continue;
    }

    if (process.env.FOOTAGE_DEBUG === "1")
      console.log("[stock]", query, "hits", (body.hits ?? []).length);

    for (const video of body.hits ?? []) {
      if (clips.length >= count) break;
      if (!video.duration || video.duration > 120) continue;
      const sizes = Object.values(video.videos ?? {}).filter(
        (entry) => entry.width >= 640 && entry.width <= 1280,
      );
      const file = sizes.sort((a, b) => b.width - a.width)[0];
      if (!file) continue;
      const out = path.join(dir, `pixabay-${video.id}.mp4`);
      const credit = `Pixabay — ${video.user ?? "Pixabay contributor"} (${video.pageURL ?? "pixabay.com"})`;
      if (!existsSync(out)) {
        const source = path.join(dir, `pixabay-${video.id}.source`);
        if (!(await download(file.url, source, 40_000_000))) continue;
        try {
          await cut(source, out);
        } catch {
          continue;
        } finally {
          await rm(source, { force: true }).catch(() => undefined);
        }
      }
      const info = await stat(out).catch(() => null);
      if (!info || info.size < 20_000) continue;
      const look = await lookOf(out);
      if (process.env.FOOTAGE_DEBUG === "1")
        console.log("[stock]", `pixabay-${video.id}`, info.size, look);
      if (!look.ok) continue;
      clips.push({ file: out, title: query, credit, seconds: 4 });
    }
  }
  return clips;
}

/** Cut four seconds out of a local file, cropped to 1080x1920. */
async function cut(source: string, out: string): Promise<void> {
  await run(
    binary(),
    [
      "-nostdin",
      "-y",
      "-ss",
      "1",
      "-i",
      source,
      "-t",
      "4",
      "-vf",
      "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30",
      "-an",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "26",
      "-pix_fmt",
      "yuv420p",
      out,
    ],
    { timeout: 90_000, maxBuffer: 8 * 1024 * 1024 },
  );
}

/** A free music bed for the topic. Null when nothing usable arrives. */
export async function musicFor(topic: string): Promise<{ file: string; credit: string } | null> {
  const dir = cacheDir();
  await mkdir(dir, { recursive: true });
  const seen = new Set<string>();
  const found: CommonsFile[] = [];
  for (const query of [`${topic} music`, ...GENERIC_AUDIO]) {
    if (found.length >= 3) break;
    try {
      for (const file of await search("audio", query, 4)) {
        if (seen.has(file.url)) continue;
        seen.add(file.url);
        found.push(file);
      }
    } catch {
      // Try the next query.
    }
  }
  if (found.length === 0) return null;
  const usable = found
    .map((file) => ({ ...file, url: cleanUrl(file.url) }))
    .filter((file) => /\.(mp3|ogg|oga|opus|wav|flac)$/i.test(file.url))
    .filter((file) => file.size > 50_000 && file.size <= 12_000_000)
    .slice(0, 3);

  for (const file of usable) {
    const key = keyOf(file.url);
    const raw = path.join(dir, `${key}.audio`);
    const out = path.join(dir, `${key}.m4a`);
    const credit = `${file.title} — ${file.artist} — ${file.license} (Wikimedia Commons)`;
    if (existsSync(out)) return { file: out, credit };
    if (!(await download(file.url, raw, 12_000_000))) continue;
    try {
      await run(
        binary(),
        [
          "-nostdin",
          "-y",
          "-i",
          raw,
          "-t",
          "30",
          "-af",
          "loudnorm=I=-18:TP=-2:LRA=9",
          "-c:a",
          "aac",
          "-b:a",
          "128k",
          out,
        ],
        { timeout: 90_000, maxBuffer: 8 * 1024 * 1024 },
      );
      return { file: out, credit };
    } catch {
      // Try the next file.
    }
  }
  return null;
}
