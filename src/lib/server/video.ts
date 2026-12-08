import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegStatic from "ffmpeg-static";

const run = promisify(execFile);

export const VIDEO_WIDTH = 1080;
export const VIDEO_HEIGHT = 1920;
const SECONDS_PER_SCENE = 3;
const MAX_BEATS = 5;

export type VideoScript = {
  hook: string;
  beats: string[];
  cta: string;
  accent?: string;
};

/**
 * Next bundles server code and rewrites __dirname, so ffmpeg-static's own path can
 * resolve to /ROOT. Try the configured binary, then the package on disk, then the
 * module value, then PATH.
 */
function binary(): string {
  const candidates = [
    process.env.FFMPEG_PATH,
    path.join(process.cwd(), "node_modules", "ffmpeg-static", "ffmpeg"),
    path.join(process.cwd(), "node_modules", "ffmpeg-static", "ffmpeg.exe"),
    ffmpegStatic ?? undefined,
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return "ffmpeg";
}

export function videoBinaryAvailable(): boolean {
  return binary() !== "ffmpeg" || existsSync("/usr/bin/ffmpeg") || existsSync("/usr/local/bin/ffmpeg");
}

function assTime(seconds: number): string {
  const whole = Math.max(0, seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  return `${hours}:${String(minutes).padStart(2, "0")}:${secs.toFixed(2).padStart(5, "0")}`;
}

function escapeAss(value: string): string {
  return value
    .replace(/[{}]/g, "")
    .replace(/\r?\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wrap(value: string, maxChars: number): string {
  const words = escapeAss(value).split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (`${current} ${word}`.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.join("\\N");
}

function assColor(hex: string): string {
  const value = hex.replace("#", "");
  const safe = /^[0-9a-fA-F]{6}$/.test(value) ? value : "6bffb8";
  const r = safe.slice(0, 2);
  const g = safe.slice(2, 4);
  const b = safe.slice(4, 6);
  return `&H00${b}${g}${r}`.toUpperCase();
}

export function buildSubtitleTrack(
  script: VideoScript,
  accent = "#6bffb8",
): { ass: string; duration: number } {
  const beats = script.beats
    .map((beat) => escapeAss(beat))
    .filter(Boolean)
    .slice(0, MAX_BEATS);
  const scenes: string[] = [];
  if (script.hook.trim()) scenes.push(wrap(script.hook, 22).replace(/\\N/g, " "));
  scenes.push(...beats);
  if (script.cta.trim()) scenes.push(wrap(script.cta, 22).replace(/\\N/g, " "));

  const duration = Math.max(SECONDS_PER_SCENE * scenes.length, SECONDS_PER_SCENE);
  const accentColor = assColor(accent);
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${VIDEO_WIDTH}`,
    `PlayResY: ${VIDEO_HEIGHT}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    "Style: Hook,Poppins,98,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,0,6,5,110,110,0,1",
    "Style: Beat,Poppins,76,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,0,6,5,120,120,0,1",
    `Style: Call,Poppins,80,${accentColor},${accentColor},&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,0,6,5,120,120,0,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events = scenes.map((text, index) => {
    const start = index * SECONDS_PER_SCENE;
    const end = start + SECONDS_PER_SCENE;
    const style = index === 0 ? "Hook" : index === scenes.length - 1 ? "Call" : "Beat";
    const wrapped = wrap(text, index === 0 ? 18 : 24);
    const motion = index === 0 ? "{\\fad(220,220)\\fscx104\\fscy104\\t(0,500,\\fscx100\\fscy100)}" : "{\\fad(180,180)}";
    return `Dialogue: 0,${assTime(start)},${assTime(end)},${style},,0,0,0,,${motion}${wrapped}`;
  });

  return { ass: [...header, ...events].join("\n"), duration };
}

function rgbHex(hex: string): string {
  const value = hex.replace("#", "");
  return `0x${(/^[0-9a-fA-F]{6}$/.test(value) ? value : "6bffb8").toUpperCase()}`;
}

function escapeFilterPath(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

export type RenderResult =
  | { ok: true; file: string; duration: number; bytes: number }
  | { ok: false; error: string };

/**
 * Renders a vertical 1080x1920 silent caption video for a social script.
 * Returns a public URL path (for example /social/post_123.mp4).
 */
export async function renderVideo(id: string, script: VideoScript, accent = "#6bffb8"): Promise<RenderResult> {
  if (!videoBinaryAvailable()) {
    return { ok: false, error: "No ffmpeg binary is available on this server." };
  }

  const { ass, duration } = buildSubtitleTrack(script, accent);
  const mediaDir = path.join(process.cwd(), ".data", "social");
  await mkdir(mediaDir, { recursive: true });
  const assPath = path.join(mediaDir, `${id}.ass`);
  const outPath = path.join(mediaDir, `${id}.mp4`);
  await writeFile(assPath, ass, "utf8");

  const fontsDir = path.join(process.cwd(), "public", "social", "fonts");
  const filter = [
    `subtitles=${escapeFilterPath(assPath)}:fontsdir=${escapeFilterPath(fontsDir)}`,
    `drawbox=x=110:y=1180:w=860:h=6:color=${rgbHex(accent)}@0.9:t=fill`,
  ].join(",");

  try {
    await run(
      binary(),
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        `color=c=0x050806:s=${VIDEO_WIDTH}x${VIDEO_HEIGHT}:d=${duration}:r=30`,
        "-vf",
        filter,
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-preset",
        "veryfast",
        "-crf",
        "24",
        "-movflags",
        "+faststart",
        "-an",
        outPath,
      ],
      { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "render failed";
    return { ok: false, error: `Video render failed: ${message.split("\n").slice(-2).join(" ")}` };
  }

  const { stat } = await import("node:fs/promises");
  const info = await stat(outPath);
  if (info.size < 2_000) return { ok: false, error: "Video render produced an empty file." };

  return { ok: true, file: `${id}.mp4`, duration, bytes: info.size };
}
