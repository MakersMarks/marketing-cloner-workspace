import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { execute, one } from "./db";
import { logAudit } from "./guard";
import { getBrand } from "./brand";
import { stripHashtags } from "./hashtags";
import type { ActionOutcome } from "./social";
import { ffmpegBinary } from "./video";

const CARD_DIR = path.join(process.cwd(), ".data", "social", "cards");
const FONT_DIR = path.join(process.cwd(), "public", "social", "fonts");
export const CAROUSEL_SIZE = 5;
const WIDTH = 1080;
const HEIGHT = 1350;

/**
 * The bundled Poppins files cover Latin text only. Map typographic punctuation to ASCII and drop
 * characters that would draw as a missing-glyph box on the card.
 */
function typeset(value: string): string {
  return value
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\u00A0\u2007\u202F]/g, " ")
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, "");
}

function escapeXml(value: string): string {
  return typeset(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrap(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";

  for (const raw of words) {
    // A URL or an unbroken compound can be longer than the line: hard-break it.
    const pieces = raw.length > maxChars ? (raw.match(new RegExp(`.{1,${maxChars}}`, "g")) ?? [raw]) : [raw];
    for (const word of pieces) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length > maxChars && current) {
        lines.push(current);
        current = word;
        if (lines.length >= maxLines) break;
      } else {
        current = candidate;
      }
    }
    if (lines.length >= maxLines) break;
  }

  if (lines.length < maxLines && current) lines.push(current);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length + 1) {
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[.,;:]$/, "")}…`;
  }
  return lines.slice(0, maxLines);
}

function safeAccent(value: string | undefined): string {
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value : "#6bffb8";
}

/** Font size and line width that keep a long sentence inside the card. */
function metrics(text: string): { size: number; maxChars: number; maxLines: number } {
  if (text.length <= 60) return { size: 88, maxChars: 18, maxLines: 4 };
  if (text.length <= 130) return { size: 74, maxChars: 22, maxLines: 5 };
  return { size: 62, maxChars: 26, maxLines: 6 };
}

export type CardTemplate = { id: string; label: string; description: string };

/** Named layouts for the card text. "classic" is the original layout, so old renders look the same. */
export const CARD_TEMPLATES: CardTemplate[] = [
  {
    id: "classic",
    label: "Editorial",
    description: "The original layout: the headline sits centred in the card under the slide label.",
  },
  {
    id: "headline",
    label: "Bold headline",
    description: "A larger, tighter headline for one strong statement.",
  },
  {
    id: "quote",
    label: "Quote card",
    description: "Oversized quotation marks above the line, for a quote or a sharp claim.",
  },
  {
    id: "list",
    label: "List card",
    description: "Each line gets its own bullet, for steps and checklists.",
  },
  {
    id: "stat",
    label: "Stat card",
    description: "The first number in the line becomes the hero, with the rest of the sentence under it.",
  },
];

/** Unknown or missing ids fall back to the original layout. */
export function cardTemplateById(id: string | undefined): CardTemplate {
  return CARD_TEMPLATES.find((template) => template.id === id) ?? CARD_TEMPLATES[0];
}

/** Type size per template, so a layout never overflows the card. */
function metricsFor(templateId: string, text: string): { size: number; maxChars: number; maxLines: number } {
  const base = metrics(text);
  if (templateId === "headline") {
    return {
      size: Math.min(108, base.size + 20),
      maxChars: Math.max(12, base.maxChars - 4),
      maxLines: base.maxLines,
    };
  }
  if (templateId === "quote") {
    return {
      size: Math.min(94, base.size + 6),
      maxChars: Math.max(14, base.maxChars - 2),
      maxLines: base.maxLines + 1,
    };
  }
  if (templateId === "list") return { size: 54, maxChars: 30, maxLines: 6 };
  if (templateId === "stat") return { size: 58, maxChars: 28, maxLines: 4 };
  return base;
}

/** Splits "71% of shoppers..." into the figure and the sentence around it. Null when there is no figure. */
function statParts(text: string): { hero: string; rest: string } | null {
  const match = text.match(/[$€£]?\d[\d,.]*(?:\s?(?:%|bn|billion|million|k|K|x|hours|days|weeks|months|years|people|firms))?/);
  if (!match || match.index === undefined) return null;
  const hero = match[0].trim();
  if (!/\d/.test(hero)) return null;
  const rest = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:.–-]+/, "")
    .trim();
  return { hero, rest };
}

type Slide = {
  text: string;
  label: string;
  /** Small line under the text: a source on the cover, the call to action on the last card. */
  note?: string;
};

function sentences(value: string): string[] {
  return value
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 24);
}

function uniquePush(list: string[], value: string): void {
  const text = value.trim();
  if (!text) return;
  if (list.some((entry) => entry.toLowerCase() === text.toLowerCase())) return;
  list.push(text);
}

/**
 * Five slides from the post's own script: a cover, three body cards and a closing card.
 * Every line comes from the script, the story headline or the post body. Nothing is invented.
 */
function buildSlides(input: {
  hook: string;
  beats: string[];
  cta: string;
  headline: string;
  body: string;
  source: string;
  brandName: string;
}): Slide[] {
  const headline = input.headline.trim() || input.hook.trim();
  const middle: string[] = [];
  for (const beat of input.beats) uniquePush(middle, beat);
  for (const line of sentences(stripHashtags(input.body))) {
    if (middle.length >= 3) break;
    uniquePush(middle, line);
  }
  for (const line of sentences(input.hook)) {
    if (middle.length >= 3) break;
    uniquePush(middle, line);
  }
  // A very short story can run out of distinct lines. Stop instead of looping on the headline.
  while (middle.length < 3) {
    const before = middle.length;
    uniquePush(middle, headline);
    if (middle.length === before) break;
  }

  return [
    {
      text: headline,
      label: "The story",
      note: input.source ? `Source: ${input.source}` : undefined,
    },
    { text: middle[0] ?? headline, label: "What happened" },
    { text: middle[1] ?? headline, label: "Why it matters" },
    { text: middle[2] ?? headline, label: "What to do" },
    {
      text: input.cta.trim() || "Read the full story",
      label: "Your move",
      note: input.source ? `Source: ${input.source}` : undefined,
    },
  ];
}

/**
 * Splits a sentence into short list items at its own commas, semicolons and colons.
 * A wrapped line never gets its own bullet: each item gets one, at its first line.
 */
function listItems(text: string): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  const chunks = clean
    .split(/(?<=[;:])\s+|,\s+/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
  if (chunks.length < 2) return [clean];
  const items: string[] = [];
  for (const chunk of chunks) {
    const last = items[items.length - 1];
    if (last === undefined) items.push(chunk);
    else if (last.length < 24 || items.length >= 4) items[items.length - 1] = `${last}, ${chunk}`;
    else items.push(chunk);
  }
  return items.slice(0, 4);
}

/** A quote mark drawn as a shape, so a font without the glyph cannot break it. */
const QUOTE_MARK = "M0 0h22v22c0 11-9 19-22 22v-9c7-2 10-6 11-11H0z";

function slideSvg(
  slide: Slide,
  index: number,
  brandName: string,
  oneLiner: string,
  accent: string,
  templateId = "classic",
): string {
  const template = cardTemplateById(templateId);
  const stat = template.id === "stat" ? statParts(slide.text) : null;
  // A stat card whose line holds no figure reads best with the original metrics.
  const sizing = template.id === "stat" && !stat ? metrics(slide.text) : metricsFor(template.id, slide.text);
  const { size, maxChars, maxLines } = sizing;
  const lines = wrap(slide.text, maxChars, maxLines);
  const lineHeight = Math.round(size * 1.16);
  // Centre the text block in the card instead of pinning it to the top.
  const startY = Math.max(340, Math.round(700 - (lines.length * lineHeight) / 2));

  // The default layout is kept byte-for-byte so existing cards do not change.
  let textSvg = lines
    .map(
      (line, lineIndex) =>
        `<text x="96" y="${startY + lineIndex * lineHeight}" font-family="Poppins" font-size="${size}" font-weight="700" fill="#f3fbf6" letter-spacing="-1.2">${escapeXml(line)}</text>`,
    )
    .join("\n    ");
  let extraSvg = "";

  if (template.id === "list") {
    const itemLines = listItems(slide.text).map((item) => wrap(item, maxChars, maxLines));
    const rows = itemLines.flat();
    // Bullets follow the item starts, so a long item keeps one bullet across its wrapped lines.
    const bulletAt = new Set<number>();
    let cursor = 0;
    for (const part of itemLines) {
      bulletAt.add(cursor);
      cursor += part.length;
    }
    const listStart = Math.max(340, Math.round(700 - (rows.length * lineHeight) / 2));
    textSvg = rows
      .map((line, rowIndex) => {
        const y = listStart + rowIndex * lineHeight;
        const bullet = bulletAt.has(rowIndex)
          ? `<rect x="96" y="${y - 22}" width="16" height="16" rx="4" fill="${accent}"/>`
          : "";
        return `${bullet}\n    <text x="138" y="${y}" font-family="Poppins" font-size="${size}" font-weight="500" fill="#f3fbf6">${escapeXml(line)}</text>`;
      })
      .join("\n    ");
  }

  if (template.id === "quote") {
    const markY = Math.max(250, startY - 150);
    extraSvg = `<g fill="${accent}" opacity="0.32" transform="translate(96 ${markY}) scale(1.5)"><path d="${QUOTE_MARK}"/><path d="${QUOTE_MARK}" transform="translate(30 0)"/></g>`;
  }

  if (stat) {
    const restLines = wrap(stat.rest, 34, 3);
    textSvg = `<text x="96" y="${startY + 96}" font-family="Poppins" font-size="190" font-weight="700" fill="${accent}" letter-spacing="-6">${escapeXml(
      stat.hero.slice(0, 12),
    )}</text>`;
    extraSvg = restLines
      .map(
        (line, lineIndex) =>
          `<text x="96" y="${startY + 190 + lineIndex * 66}" font-family="Poppins" font-size="54" font-weight="500" fill="#f3fbf6">${escapeXml(line)}</text>`,
      )
      .join("\n    ");
  }

  const noteY = Math.min(startY + lines.length * lineHeight + 40, HEIGHT - 280);
  const dots = Array.from({ length: CAROUSEL_SIZE }, (_, dot) => {
    const active = dot === index;
    const x = WIDTH / 2 + (dot - (CAROUSEL_SIZE - 1) / 2) * 34;
    return `<rect x="${x - (active ? 14 : 6)}" y="1300" width="${active ? 28 : 12}" height="12" rx="6" fill="${active ? accent : "#33473d"}"/>`;
  }).join("\n    ");
  // Two short lines keep the one-liner inside the card instead of running off the edge.
  const oneLinerSvg = wrap(oneLiner, 54, 2)
    .map(
      (line, lineIndex) =>
        `<text x="96" y="${HEIGHT - 126 + lineIndex * 30}" font-family="Poppins" font-size="24" font-weight="500" fill="#7d968b">${escapeXml(line)}</text>`,
    )
    .join("\n  ");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#04100a"/>
      <stop offset="1" stop-color="#07160f"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.15" cy="0.08" r="0.8">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.30"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bg)"/>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#glow)"/>
  <rect x="0" y="0" width="14" height="${HEIGHT}" fill="${accent}"/>
  <text x="96" y="140" font-family="Poppins" font-size="30" font-weight="700" fill="${accent}" letter-spacing="6">${escapeXml(
    brandName.toUpperCase().slice(0, 30),
  )}</text>
  <text x="${WIDTH - 96}" y="140" text-anchor="end" font-family="Poppins" font-size="28" font-weight="500" fill="#7d968b">${index + 1} / ${CAROUSEL_SIZE}</text>
  <text x="96" y="205" font-family="Poppins" font-size="26" font-weight="500" fill="#7d968b" letter-spacing="3">${escapeXml(
    slide.label.toUpperCase(),
  )}</text>
  <g>
    ${textSvg}
    ${extraSvg}
  </g>
  ${
    slide.note
      ? `<text x="96" y="${noteY}" font-family="Poppins" font-size="32" font-weight="500" fill="#9fb8ad">${escapeXml(
          slide.note.slice(0, 90),
        )}</text>`
      : ""
  }
  <rect x="96" y="${HEIGHT - 250}" width="120" height="4" rx="2" fill="${accent}"/>
  <text x="96" y="${HEIGHT - 178}" font-family="Poppins" font-size="40" font-weight="700" fill="#f3fbf6">${escapeXml(
    brandName.slice(0, 40),
  )}</text>
  ${oneLinerSvg}
  ${dots}
</svg>`;
}

function rasterise(svg: string): Buffer {
  const renderer = new Resvg(svg, {
    // The repo ships its own Poppins files, so a server with no system fonts still renders text.
    font: {
      loadSystemFonts: false,
      fontFiles: [path.join(FONT_DIR, "Poppins-Bold.ttf"), path.join(FONT_DIR, "Poppins-Medium.ttf")],
      defaultFontFamily: "Poppins",
    },
  });
  return renderer.render().asPng();
}

type ScriptShape = { hook?: string; beats?: string[]; cta?: string };

function readScript(value: string): ScriptShape {
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    const beats = Array.isArray(parsed.beats)
      ? parsed.beats.filter((beat): beat is string => typeof beat === "string")
      : [];
    return {
      hook: typeof parsed.hook === "string" ? parsed.hook : undefined,
      beats,
      cta: typeof parsed.cta === "string" ? parsed.cta : undefined,
    };
  } catch {
    return {};
  }
}

/**
 * Renders a five-card carousel for one post: PNG files at 1080x1350, rasterised locally
 * with resvg (no image API, no cost). The file names are stored on the post so the
 * queue and the publishers can use them.
 */
export function renderSocialCarousel(
  accountId: string,
  actor: string,
  postId: string,
  templateId?: string,
): ActionOutcome {
  const template = cardTemplateById(templateId);
  const post = one<{
    id: string;
    workspace_id: string;
    platform: string;
    body: string;
    script_json: string;
    research_id: string | null;
  }>(
    "SELECT id, workspace_id, platform, body, script_json, research_id FROM social_posts WHERE id = ? AND account_id = ?",
    [postId, accountId],
  );
  if (!post) return { ok: false, error: "Post not found." };

  const workspace = one<{ name: string; accent: string }>(
    "SELECT name, accent FROM workspaces WHERE id = ? AND account_id = ?",
    [post.workspace_id, accountId],
  );
  if (!workspace) return { ok: false, error: "Workspace not found." };

  const research = post.research_id
    ? one<{ title: string; source: string }>(
        "SELECT title, source FROM research_items WHERE id = ? AND account_id = ?",
        [post.research_id, accountId],
      )
    : undefined;

  const brand = getBrand(accountId);
  const accent = safeAccent(brand?.colors?.primary ?? workspace.accent);
  const brandName = brand?.name?.trim() || workspace.name;
  const script = readScript(post.script_json);
  const headline = (research?.title || script.hook || post.body.split(/[.\n]/)[0] || post.body).trim();

  const slides = buildSlides({
    hook: script.hook ?? "",
    beats: script.beats ?? [],
    cta: script.cta ?? "",
    headline,
    body: post.body,
    source: research?.source ?? "",
    brandName,
  });

  mkdirSync(CARD_DIR, { recursive: true });
  const names: string[] = [];
  let bytes = 0;
  try {
    for (let index = 0; index < slides.length; index += 1) {
      const svg = slideSvg(
        slides[index],
        index,
        brandName,
        brand?.oneLiner ?? "",
        accent,
        template.id,
      );
      const png = rasterise(svg);
      if (png.byteLength < 2_000) {
        return { ok: false, error: `Card ${index + 1} came out empty. Check the brand fonts.` };
      }
      const name = `${post.id}-${index + 1}.png`;
      writeFileSync(path.join(CARD_DIR, name), png);
      // Build the JPEG twin now so an Instagram publish does not wait on conversion.
      jpegCard(name);
      names.push(name);
      bytes += png.byteLength;
    }
  } catch (error) {
    return {
      ok: false,
      error: `Card render failed: ${error instanceof Error ? error.message : "unknown error"}`,
    };
  }

  execute(
    "UPDATE social_posts SET cards_json = ?, card_path = ?, updated_at = ? WHERE id = ?",
    [JSON.stringify(names), names[0], new Date().toISOString(), post.id],
  );
  logAudit(
    accountId,
    post.workspace_id,
    `Rendered a ${names.length}-card carousel · ${template.label}`,
    actor,
    "auto",
    post.id,
  );

  return {
    ok: true,
    message: `${names.length} PNG cards ready · ${template.label} · 1080×1350 · ${Math.round(bytes / 1024)} KB total`,
  };
}

/** Resolves a stored card name to a path. The caller must check ownership first. */
export function cardFile(name: string): string {
  return path.join(CARD_DIR, path.basename(name));
}

/** Meta accepts JPEG only, so each PNG card gets a JPEG twin with the same base name. */
export function jpegTwinName(pngName: string): string {
  return path.basename(pngName).replace(/\.png$/i, ".jpg");
}

/**
 * Returns the JPEG twin of a rendered card, converting it with the bundled ffmpeg when needed.
 * Meta refuses PNG, so an Instagram publish without this file cannot complete.
 */
export function jpegCard(pngName: string): string | null {
  const base = path.basename(pngName);
  const source = path.join(CARD_DIR, base);
  const target = path.join(CARD_DIR, jpegTwinName(base));
  try {
    if (!existsSync(source)) return null;
    const stale = !existsSync(target) || statSync(target).mtimeMs < statSync(source).mtimeMs;
    if (stale) {
      execFileSync(
        ffmpegBinary(),
        // -nostdin stops ffmpeg from waiting on a terminal that a server or script never writes to.
        ["-nostdin", "-y", "-loglevel", "error", "-i", source, "-q:v", "2", target],
        { timeout: 30_000 },
      );
    }
    // Meta rejects a file above 8 MB.
    if (statSync(target).size > 8_000_000) return null;
    return path.basename(target);
  } catch {
    return null;
  }
}
