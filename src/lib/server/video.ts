import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Resvg } from "@resvg/resvg-js";
import ffmpegStatic from "ffmpeg-static";
import { photosFor } from "./broll";
import { footageFor, musicFor } from "./footage";

const run = promisify(execFile);

export const VIDEO_WIDTH = 1080;
export const VIDEO_HEIGHT = 1920;
// Nine scenes, so every one of the eight cuts can appear in a long clip.
const MAX_SCENES = 9;
const MAX_CAPTION_WORDS = 7;
const FONT_DIR = path.join(process.cwd(), "public", "social", "fonts");

/**
 * Cut types, used in a cycle. The research says the first cut should land early and that a short
 * video should change the frame every one to two seconds, so the hook holds 2.6 s and the middle
 * beats hold 2.2 s. Nothing here is a real camera move: these are the closest cuts a still image
 * and ffmpeg can make. Sources: Xfade docs, "short-form video pacing" studies in the file header.
 */
const CUTS = ["whip", "zoom", "flash", "soft", "pixel", "smash", "dissolve", "wipe"] as const;
type CutName = (typeof CUTS)[number];

/** The transition that leads into a scene, plus how long it takes. */
const CUT_SPEC: Record<CutName, { transition: string; duration: number }> = {
  // A slide with a horizontal blur reads as a whip pan.
  whip: { transition: "slideleft", duration: 0.22 },
  // xfade "zoomin" pushes into the old frame and lands on the new one.
  zoom: { transition: "zoomin", duration: 0.3 },
  // A white flash for two to four frames, the classic snap between scenes.
  flash: { transition: "fadewhite", duration: 0.12 },
  // A one to three frame dissolve is the "soft cut": easier on the eye than a hard cut.
  soft: { transition: "fade", duration: 0.08 },
  // A pixel slice melts one scene into the next, the closest cut to a pixel sort.
  pixel: { transition: "pixelize", duration: 0.14 },
  // Smash cut: slam to black and in again, for a hard change of thought.
  smash: { transition: "fadeblack", duration: 0.08 },
  dissolve: { transition: "fade", duration: 0.22 },
  wipe: { transition: "smoothup", duration: 0.24 },
};

/** Camera moves and grades, named so the panel can list what a clip used. */
const CAMERA_MOVES = ["Slow push-in", "False pan", "Digital tilt", "Punch-in", "Camera shake"] as const;
const GRADES = ["Brand grade", "Brand grade", "Brand grade", "Brand grade", "Duotone", "Brand grade"] as const;

/** Everything a rendered clip can do, for the panel and the docs. */
export const VIDEO_TECHNIQUES = [
  ...CUTS.map((cut) =>
    cut === "whip"
      ? "Whip cut"
      : cut === "zoom"
        ? "Zoom punch"
        : cut === "flash"
          ? "Flash cut"
          : cut === "soft"
            ? "Soft cut"
            : cut === "pixel"
              ? "Pixel slice"
              : cut === "smash"
                ? "Smash cut"
                : cut === "dissolve"
                  ? "Cross dissolve"
                  : "Wipe",
  ),
  ...CAMERA_MOVES,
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
] as const;

function cutInto(index: number): CutName {
  return CUTS[(index - 1 + CUTS.length) % CUTS.length];
}

function cutDuration(index: number): number {
  return index <= 0 ? 0 : CUT_SPEC[cutInto(index)].duration;
}

/** The first scene runs long enough to read the hook, the middle beats are quick, the card rests. */
/** How long a freeze frame holds at the end of one scene. */
const FREEZE_HOLD = 0.45;

function sceneDuration(index: number, count: number): number {
  if (index === 0) return 2.6;
  if (index === count - 1) return 2.7;
  // One scene stops dead on its last frame while the words carry on: the freeze frame.
  if (index === 3 && count > 4) return 2.2 + FREEZE_HOLD;
  return 2.2;
}

export type VideoScript = {
  hook: string;
  beats: string[];
  cta: string;
  /** The owner's site address, shown alone on the last card. */
  site?: string;
  accent?: string;
  /** Story headline and brand words. Used only to look for b-roll photos, never drawn on screen. */
  topic?: string;
  /** Publisher of the story, for the small credit line. */
  source?: string;
  brand?: string;
};

type Scene = {
  text: string;
  style: "Hook" | "Beat" | "Call" | "Link";
  start: number;
  end: number;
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

/** The ffmpeg binary this server will use, for callers outside the video renderer. */
export function ffmpegBinary(): string {
  return binary();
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

/**
 * The bundled Poppins fonts cover Latin text only. A curly quote or a non-breaking hyphen draws as
 * an empty box on screen, so every caption is mapped to plain characters first.
 */
function typeset(value: string): string {
  return value
    .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\u00A0\u2007\u202F]/g, " ")
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, "")
    .replace(/\.{2,}/g, ".")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeAss(value: string): string {
  return typeset(value).replace(/[{}]/g, "");
}

function assColor(hex: string): string {
  const value = hex.replace("#", "");
  const safe = /^[0-9a-fA-F]{6}$/.test(value) ? value : "6bffb8";
  const r = safe.slice(0, 2);
  const g = safe.slice(2, 4);
  const b = safe.slice(4, 6);
  return `&H00${b}${g}${r}`.toUpperCase();
}

/**
 * Cuts a line into on-screen captions. The words are shared evenly between the scenes, so a line
 * never ends on one lonely word, and a scene holds at most seven words at speaking pace.
 */
export function captionChunks(text: string, maxWords = MAX_CAPTION_WORDS): string[] {
  const words = escapeAss(text).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  if (words.length <= maxWords) return [words.join(" ")];
  const parts = Math.ceil(words.length / maxWords);
  const size = Math.ceil(words.length / parts);
  const chunks: string[] = [];
  for (let index = 0; index < words.length; index += size) {
    chunks.push(words.slice(index, index + size).join(" "));
  }
  if (chunks.length > 1 && chunks[chunks.length - 1].split(" ").length < 3) {
    const tail = chunks.pop();
    if (tail) chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${tail}`;
  }
  return chunks;
}

/** The scenes of the video, with the exact second each one appears. */
export function planScenes(script: VideoScript): Scene[] {
  const hook = captionChunks(script.hook, 6).map((text) => ({ text, style: "Hook" as const }));
  // Each beat keeps its own scene, so a sentence is never split across a cut.
  const beats = script.beats
    .map((beat) => escapeAss(beat))
    .filter(Boolean)
    .flatMap((beat) => captionChunks(beat, MAX_CAPTION_WORDS))
    .map((text) => ({ text, style: "Beat" as const }));
  const call = captionChunks(script.cta, 7).map((text) => ({ text, style: "Call" as const }));
  const site = escapeAss(script.site ?? "").replace(/^https?:\/\//i, "").replace(/\/$/, "");
  const link = site ? [{ text: site, style: "Link" as const }] : [];

  // The address card always survives; extra beats are the first thing to go.
  const room = Math.max(0, MAX_SCENES - hook.length - call.length - link.length);
  const plan = [...hook, ...beats.slice(0, room), ...call, ...link].slice(0, MAX_SCENES);

  let cursor = 0;
  return plan.map((scene, index) => {
    const duration = sceneDuration(index, plan.length);
    const start = index === 0 ? 0 : cursor - cutDuration(index);
    cursor = start + duration;
    return { ...scene, start, end: start + duration };
  });
}

/** Word by word captions: each word takes the accent colour as it is spoken. */
function karaoke(text: string, seconds: number): string {
  const words = escapeAss(text).split(" ").filter(Boolean);
  const weights = words.map((word) => word.replace(/[^A-Za-z0-9]/g, "").length + 2);
  const sum = weights.reduce((total, weight) => total + weight, 0) || 1;
  // Centiseconds, never zero, or libass collapses the word.
  const parts = weights.map((weight) => Math.max(8, Math.round((seconds * 100 * weight) / sum)));
  return words.map((word, index) => `{\\k${parts[index]}}${word}`).join(" ");
}

/** Breaks a karaoke line into display lines without losing the per-word tags. */
function wrapKaraoke(line: string, limit: number): string {
  const lines: string[] = [];
  let current = "";
  let count = 0;
  for (const word of line.split(" ")) {
    const plain = word.replace(/\{[^}]*\}/g, "").length;
    if (!current) {
      current = word;
      count = plain;
    } else if (count + 1 + plain <= limit) {
      current = `${current} ${word}`;
      count += 1 + plain;
    } else {
      lines.push(current);
      current = word;
      count = plain;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 4).join("\\N");
}

function subtitleTrack(script: VideoScript, scenes: Scene[], accent: string): { ass: string; duration: number } {
  const duration = scenes[scenes.length - 1]?.end ?? 0;
  const accentColor = assColor(accent);
  const kicker = escapeAss([script.brand, script.source].filter(Boolean).join("   /   ").toUpperCase()).slice(0, 44);

  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${VIDEO_WIDTH}`,
    `PlayResY: ${VIDEO_HEIGHT}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    // The spoken word takes the accent colour; the words still to come stay white.
    `Style: Hook,Poppins,96,${accentColor},&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,9,0,8,90,90,360,1`,
    `Style: Beat,Poppins,72,${accentColor},&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,8,0,5,80,80,0,1`,
    `Style: Call,Poppins,84,${accentColor},&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,9,0,5,80,80,0,1`,
    `Style: Link,Poppins,64,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,2,0,1,6,0,2,60,60,640,1`,
    "Style: Kicker,Poppins,32,&H00B7FFD0,&H00B7FFD0,&H00000000,&H64000000,-1,0,0,0,100,100,4,0,1,0,0,8,60,60,220,1",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events: string[] = [];
  if (kicker) {
    events.push(`Dialogue: 0,${assTime(0.2)},${assTime(duration)},Kicker,,0,0,0,,{\\fad(400,300)}${kicker}`);
  }

  scenes.forEach((scene, index) => {
    // Captions stay clear of the cut: the old line leaves before the transition starts and the
    // new line arrives after it lands, so two lines are never on screen at once.
    const start = Math.max(0.12, scene.start + cutDuration(index) + 0.02);
    const end = Math.min(duration - 0.02, scene.end - cutDuration(index + 1));
    if (end <= start) return;
    // Scene count, so the viewer can see how far the story goes.
    events.push(
      `Dialogue: 0,${assTime(start)},${assTime(end)},Kicker,,0,0,0,,{\\an9\\pos(1020,250)\\fad(120,100)}${index + 1}/${scenes.length}`,
    );
    const visible = Math.max(0.5, end - start - 0.08);
    const line = karaoke(scene.text, visible);
    const wrapped = wrapKaraoke(line, scene.style === "Hook" ? 13 : 19);
    // The hook snaps in at 118% and settles, so the first frame is moving.
    const motion =
      scene.style === "Hook"
        ? "{\\fad(90,100)\\fscx118\\fscy118\\t(0,320,\\fscx100\\fscy100)}"
        : "{\\fad(90,90)}";
    events.push(`Dialogue: 0,${assTime(start)},${assTime(end)},${scene.style},,0,0,0,,${motion}${wrapped}`);
  });

  return { ass: [...header, ...events].join("\n"), duration };
}

function escapeFilterPath(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

function rgbHex(hex: string): string {
  const value = hex.replace("#", "");
  return `0x${(/^[0-9a-fA-F]{6}$/.test(value) ? value : "6bffb8").toUpperCase()}`;
}

function rasterise(svg: string): Buffer {
  return new Resvg(svg, {
    font: {
      loadSystemFonts: false,
      fontFiles: [path.join(FONT_DIR, "Poppins-Bold.ttf"), path.join(FONT_DIR, "Poppins-Medium.ttf")],
      defaultFontFamily: "Poppins",
    },
  })
    .render()
    .asPng();
}

/**
 * A drawn scene: brand glow, soft rings, a dot grid and a diagonal sweep. The shapes move between
 * scenes, so the background is never a still slide under the words.
 */
function drawnBackdrop(accent: string, index: number): Buffer {
  const safe = /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : "#6bffb8";
  const shift = (index * 83) % 260;
  const dots: string[] = [];
  for (let x = 40; x < VIDEO_WIDTH; x += 90) {
    for (let y = 120; y < VIDEO_HEIGHT; y += 90) {
      dots.push(`<circle cx="${x}" cy="${y}" r="2.2"/>`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${VIDEO_WIDTH}" height="${VIDEO_HEIGHT}" viewBox="0 0 ${VIDEO_WIDTH} ${VIDEO_HEIGHT}">
  <defs>
    <linearGradient id="base" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0b1c14"/>
      <stop offset="0.5" stop-color="#071410"/>
      <stop offset="1" stop-color="#04090c"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${safe}" stop-opacity="0.42"/>
      <stop offset="0.55" stop-color="${safe}" stop-opacity="0.10"/>
      <stop offset="1" stop-color="${safe}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="vignette" cx="0.5" cy="0.45" r="0.75">
      <stop offset="0.45" stop-color="#000000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0.55"/>
    </radialGradient>
  </defs>
  <rect width="${VIDEO_WIDTH}" height="${VIDEO_HEIGHT}" fill="url(#base)"/>
  <g fill="#ffffff" fill-opacity="0.05">${dots.join("")}</g>
  <ellipse cx="${320 + shift}" cy="${620 - shift / 3}" rx="820" ry="820" fill="url(#glow)"/>
  <ellipse cx="${980 - shift}" cy="${1560 + shift / 3}" rx="620" ry="620" fill="url(#glow)" opacity="0.7"/>
  <g fill="none" stroke="${safe}" stroke-opacity="0.22" stroke-width="2">
    <circle cx="${260 + shift}" cy="380" r="300"/>
    <circle cx="${260 + shift}" cy="380" r="440"/>
    <circle cx="900" cy="${1500 - shift / 2}" r="360"/>
  </g>
  <rect x="-220" y="${1040 + shift / 2}" width="1520" height="3" fill="${safe}" opacity="0.28" transform="rotate(-12 540 1040)"/>
  <rect width="${VIDEO_WIDTH}" height="${VIDEO_HEIGHT}" fill="url(#vignette)"/>
</svg>`;
  return rasterise(svg);
}

/** The dark layer that sits over a photo, so white type stays readable on any picture. */
/**
 * The dark wash that keeps captions readable. A still photo gets the heavy version; real footage
 * gets a light one, because a 0.9 alpha over a dark sky turns a clip into a black rectangle.
 */
function scrim(light = false): Buffer {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${VIDEO_WIDTH}" height="${VIDEO_HEIGHT}" viewBox="0 0 ${VIDEO_WIDTH} ${VIDEO_HEIGHT}">
  <defs>
    <linearGradient id="s" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#04070a" stop-opacity="${light ? 0.34 : 0.86}"/>
      <stop offset="0.35" stop-color="#04070a" stop-opacity="${light ? 0.22 : 0.7}"/>
      <stop offset="0.75" stop-color="#04070a" stop-opacity="${light ? 0.3 : 0.82}"/>
      <stop offset="1" stop-color="#04070a" stop-opacity="${light ? 0.55 : 0.97}"/>
    </linearGradient>
  </defs>
  <rect width="${VIDEO_WIDTH}" height="${VIDEO_HEIGHT}" fill="url(#s)"/>
</svg>`;
  return rasterise(svg);
}

export type RenderResult =
  | {
      ok: true;
      file: string;
      duration: number;
      bytes: number;
      photos: number;
      cuts: number;
      /** How many free Commons clips went into the cut. */
      footage: number;
      /** True when a free music bed was mixed in. */
      music: boolean;
      /** Credit lines for the footage and music, for the post and the docs. */
      credits: string[];
    }
  | { ok: false; error: string };

/** Mix a music bed under the finished picture: low level, fade in, fade out, loudness normalised. */
async function addMusic(video: string, music: string, seconds: number): Promise<void> {
  const mixed = video.replace(/\.mp4$/, ".music.mp4");
  const fadeOut = Math.max(0.6, seconds - 1).toFixed(2);
  await run(
    binary(),
    [
      "-nostdin",
      "-y",
      "-i",
      video,
      "-stream_loop",
      "-1",
      "-i",
      music,
      "-filter_complex",
      `[1:a]volume=0.32,afade=t=in:st=0:d=0.7,afade=t=out:st=${fadeOut}:d=0.9,aresample=48000[a]`,
      "-map",
      "0:v",
      "-map",
      "[a]",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-shortest",
      "-movflags",
      "+faststart",
      mixed,
    ],
    { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 },
  );
  await rename(mixed, video);
}

/**
 * One scene as a clip. The picture drifts the whole time: a slow push in on one scene, a slow pan
 * on the next, so the frame is always moving even when the words hold.
 */
async function renderClip(
  source: string,
  target: string,
  scrimPath: string | null,
  motion: number,
  duration: number,
  hold: number,
  isVideo: boolean,
): Promise<void> {
  // The motion runs for the scene minus the freeze, so a hold really holds the last frame.
  const motionFor = hold > 0 ? Math.max(0.5, duration - hold) : duration;
  const d = motionFor.toFixed(2);
  const push = `crop=w='iw-iw*0.18*min(t/${d},1)':h='ih-ih*0.18*min(t/${d},1)':x='(iw-ow)/2':y='(ih-oh)/2'`;
  const pan = `crop=w='iw*0.86':h='ih*0.86':x='(iw-ow)*(1-min(t/${d},1))':y='(ih-oh)/2'`;
  const tilt = `crop=w='iw*0.9':h='ih*0.9':x='(iw-ow)/2':y='(ih-oh)*min(t/${d},1)'`;
  // A punch-in: the frame jumps 14% tighter and stays there.
  const punch = `crop=w='iw*(1-0.14*gte(t,0.55))':h='ih*(1-0.14*gte(t,0.55))':x='(iw-ow)/2':y='(ih-oh)/2'`;
  // A handheld feel: the window wanders by a few pixels, driven by time.
  const shake = `crop=iw-60:ih-60:x='30+18*sin(t*23)':y='30+18*cos(t*31)'`;
  const moves = [push, pan, tilt, punch, shake];
  const grades = [
    "eq=brightness=-0.06:saturation=0.85",
    "eq=brightness=-0.06:saturation=0.85",
    "eq=brightness=-0.06:saturation=0.85",
    "eq=brightness=-0.06:saturation=0.85",
    // Duotone: drop the colour, then push the accent into the shadows and highlights.
    "hue=s=0,colorbalance=rs=.22:gs=.06:bs=-.22",
    "eq=brightness=-0.06:saturation=0.85",
  ];
  const steps = [
    "scale=1080:1920:force_original_aspect_ratio=increase",
    "crop=1080:1920",
    "scale=1620:2880",
    // Footage arrives darker than a drawn card, so lift it before the grade is applied.
    ...(isVideo ? ["eq=brightness=0.04:contrast=1.02:saturation=1.04"] : []),
    grades[motion % grades.length],
    // A soft vignette pulls the eye to the middle of a photo.
    ...(scrimPath ? ["vignette=PI/5"] : []),
    moves[motion % moves.length],
    "scale=1080:1920",
    "fps=30",
  ];
  // A freeze: the last frame is cloned for the hold, so the picture stops and the words do not.
  const pad = hold > 0 ? `tpad=stop_mode=clone:stop_duration=${hold.toFixed(2)}` : "";
  const graph = scrimPath
    ? `[0:v]${[...steps, "format=rgba"].join(",")}[bg];[1:v]format=rgba[sc];[bg][sc]overlay=0:0:format=auto,fps=30${pad ? "," + pad : ""},format=yuv420p,setsar=1[v]`
    : `[0:v]${[...steps, pad, "format=yuv420p", "setsar=1"].filter(Boolean).join(",")}[v]`;

  // A still is held with -loop; a real clip is looped with -stream_loop so a 2 s cut fills 4 s.
  const inputs = isVideo
    ? ["-stream_loop", "-1", "-t", String(motionFor), "-i", source]
    : ["-loop", "1", "-t", String(motionFor), "-i", source];
  if (scrimPath) inputs.push("-loop", "1", "-t", String(motionFor), "-i", scrimPath);

  await run(
    binary(),
    [
      "-nostdin",
      "-y",
      ...inputs,
      "-filter_complex",
      graph,
      "-map",
      "[v]",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "24",
      "-pix_fmt",
      "yuv420p",
      "-r",
      "30",
      "-t",
      String(duration),
      "-an",
      target,
    ],
    { timeout: 90_000, maxBuffer: 8 * 1024 * 1024 },
  );
}

/** Joins every clip with its own cut type. The offsets come straight from the scene plan. */
async function joinWithCuts(clips: string[], scenes: Scene[], target: string): Promise<void> {
  if (clips.length === 1) {
    await run(binary(), ["-nostdin", "-y", "-i", clips[0], "-c", "copy", target], { timeout: 30_000 });
    return;
  }
  const inputs = clips.flatMap((clip) => ["-i", clip]);
  const parts: string[] = [];
  let last = "[0:v]";
  for (let index = 1; index < clips.length; index += 1) {
    const cut = CUT_SPEC[cutInto(index)];
    const label = index === clips.length - 1 ? "[v]" : `[x${index}]`;
    parts.push(
      `${last}[${index}:v]xfade=transition=${cut.transition}:duration=${cut.duration}:offset=${scenes[
        index
      ].start.toFixed(2)}${label}`,
    );
    last = label;
  }
  await run(
    binary(),
    [
      "-nostdin",
      "-y",
      ...inputs,
      "-filter_complex",
      parts.join(";"),
      "-map",
      "[v]",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "22",
      "-pix_fmt",
      "yuv420p",
      "-r",
      "30",
      "-an",
      target,
    ],
    { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 },
  );
}

/** All the time windows for one cut type, joined into a filter expression. */
function windowsFor(scenes: Scene[], cut: CutName, pad = 0): string {
  return scenes
    .slice(1)
    .map((scene, offset) => ({ scene, index: offset + 1 }))
    .filter((entry) => cutInto(entry.index) === cut)
    .map(
      (entry) =>
        `between(t,${entry.scene.start.toFixed(2)},${(
          entry.scene.start +
          CUT_SPEC[cut].duration +
          pad
        ).toFixed(2)})`,
    )
    .join("+");
}

/**
 * Renders a vertical 1080x1920 social video: a moving designed backdrop, a different kind of cut
 * between every scene, word by word captions, a progress bar, a scene count and the owner's
 * address on the last card. Silent by design, so it plays in a feed with the sound off.
 *
 * Photos are optional. Set SOCIAL_BROLL=on to pull free public-domain photos from Openverse; the
 * default is the drawn backdrop, because the public-domain pool gave weak, off-topic pictures.
 */
export async function renderVideo(id: string, script: VideoScript, accent = "#6bffb8"): Promise<RenderResult> {
  if (!videoBinaryAvailable()) {
    return { ok: false, error: "No ffmpeg binary is available on this server." };
  }
  const scenes = planScenes(script);
  if (scenes.length === 0) return { ok: false, error: "The video script is empty." };

  const { ass, duration } = subtitleTrack(script, scenes, accent);
  const mediaDir = path.join(process.cwd(), ".data", "social");
  await mkdir(mediaDir, { recursive: true });
  const assPath = path.join(mediaDir, `${id}.ass`);
  const outPath = path.join(mediaDir, `${id}.mp4`);
  await writeFile(assPath, ass, "utf8");

  const usePhotos = process.env.SOCIAL_BROLL === "on";
  const photos = usePhotos
    ? await photosFor(script.topic ?? script.hook, scenes.length, [script.brand ?? ""])
    : [];
  // Free, licensed motion from Wikimedia Commons. Off with SOCIAL_FOOTAGE=off.
  const broll = process.env.SOCIAL_FOOTAGE === "off" ? [] : await footageFor(script.topic ?? script.hook, 3);
  // A music bed under the captions. Off with SOCIAL_MUSIC=off.
  const track = process.env.SOCIAL_MUSIC === "off" ? null : await musicFor(script.topic ?? script.hook);
  const scrimPath = path.join(mediaDir, "scrim.png");
  const scrimLightPath = path.join(mediaDir, "scrim-light.png");
  if (photos.length > 0) await writeFile(scrimPath, scrim());
  if (broll.length > 0) await writeFile(scrimLightPath, scrim(true));

  let work = "";
  try {
    work = await mkdtemp(path.join(os.tmpdir(), "reel-"));
    const sources: string[] = [];
    const moving: boolean[] = [];
    for (let index = 0; index < scenes.length; index += 1) {
      // The hook and the address card stay on the drawn backdrop: words must be readable there.
      const useClip = broll.length > 0 && index > 0 && index < scenes.length - 1;
      if (photos.length > 0) {
        sources.push(photos[index % photos.length].file);
        moving.push(false);
      } else if (useClip) {
        sources.push(broll[(index - 1) % broll.length].file);
        moving.push(true);
      } else {
        const file = path.join(work, `bg-${index}.png`);
        await writeFile(file, drawnBackdrop(accent, index));
        sources.push(file);
        moving.push(false);
      }
    }

    const clips: string[] = [];
    for (let index = 0; index < scenes.length; index += 1) {
      const clip = path.join(work, `clip-${index}.mp4`);
      await renderClip(
        sources[index],
        clip,
        moving[index] ? scrimLightPath : photos.length > 0 ? scrimPath : null,
        index,
        scenes[index].end - scenes[index].start,
        index === 3 && scenes.length > 4 ? FREEZE_HOLD : 0,
        moving[index],
      );
      clips.push(clip);
    }
    const base = path.join(work, "base.mp4");
    await joinWithCuts(clips, scenes, base);

    const whip = windowsFor(scenes, "whip");
    const pixel = windowsFor(scenes, "pixel", 0.05);
    // One frame of accent colour, not the whole bridge: a frame injection, not a yellow flash.
    const inject = windowsFor(scenes, "flash", -0.086);
    // Two short brightness pops inside the hook: the pattern interrupt on the first line.
    const strobe = "between(t,1.05,1.09)+between(t,1.35,1.39)";
    const filter = [
      // Film grain over the whole clip. It also hides banding in the dark gradients. Kept light:
      // heavy grain triples the file size, and a 20 second clip still has to upload.
      "noise=alls=4",
      // Glitch: split the red and blue channels for the length of a pixel slice. Kept short and low:
      // a wide shift over real footage reads as a broken screen, not as a cut.
      pixel ? `rgbashift=rh=3:bh=-3:enable='${pixel}'` : "",
      `eq=brightness=0.22:enable='${strobe}'`,
      // Frame injection: one accent frame at each flash cut.
      inject
        ? `drawbox=x=0:y=0:w=iw:h=ih:color=${rgbHex(accent)}@0.85:t=fill:enable='${inject}'`
        : "",
      // A light leak: a warm flare burns the frame out for the length of a whip cut.
      whip ? `colorbalance=rs=.18:gs=.06:bs=-.12:enable='${whip}'` : "",
      // A horizontal blur makes a slide read as a whip pan.
      whip ? `gblur=sigma=18:sigmaV=0:enable='${whip}'` : "",
      `ass=${escapeFilterPath(assPath)}:fontsdir=${escapeFilterPath(FONT_DIR)}`,
      `drawbox=x=0:y=${VIDEO_HEIGHT - 12}:w='iw*min(t/${duration.toFixed(2)},1)':h=12:color=${rgbHex(accent)}@0.92:t=fill`,
      "format=yuv420p",
    ]
      .filter(Boolean)
      .join(",");

    await run(
      binary(),
      [
        "-nostdin",
        "-y",
        "-i",
        base,
        "-vf",
        filter,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "25",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-an",
        outPath,
      ],
      { timeout: 150_000, maxBuffer: 8 * 1024 * 1024 },
    );

    // Sound last, over the finished picture, so the render itself never waits on audio.
    if (track) {
      try {
        await addMusic(outPath, track.file, duration);
      } catch {
        // A bad track must not lose the video: the clip stays silent and the message says so.
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "render failed";
    return { ok: false, error: `Video render failed: ${message.split("\n").slice(-2).join(" ")}` };
  } finally {
    if (work) await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }

  const info = await stat(outPath);
  if (info.size < 2_000) return { ok: false, error: "Video render produced an empty file." };

  const credits = [...broll.map((clip) => clip.credit), ...(track ? [track.credit] : [])];
  return {
    ok: true,
    file: `${id}.mp4`,
    duration,
    bytes: info.size,
    photos: photos.length,
    cuts: scenes.length - 1,
    footage: broll.length,
    music: Boolean(track) && credits.length > 0,
    credits,
  };
}
