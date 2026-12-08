import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { execute, one } from "./db";
import { logAudit } from "./guard";
import { getBrand } from "./brand";
import type { ActionOutcome } from "./social";

const CARD_DIR = path.join(process.cwd(), ".data", "social", "cards");
const WIDTH = 1080;
const HEIGHT = 1350;

function escapeXml(value: string): string {
  return value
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

export function renderSocialCard(accountId: string, actor: string, postId: string): ActionOutcome {
  const post = one<{ id: string; workspace_id: string; platform: string; body: string; research_id: string | null }>(
    "SELECT id, workspace_id, platform, body, research_id FROM social_posts WHERE id = ? AND account_id = ?",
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
  const accent = safeAccent(workspace.accent);
  const brandName = brand?.name?.trim() || workspace.name;
  const headline = (research?.title || post.body.split(/[.\n]/)[0] || post.body).trim();
  const source = research?.source?.trim() || "";
  const lines = wrap(headline, 22, 5);
  const lineHeight = 94;

  const headlineSvg = lines
    .map(
      (line, index) =>
        `<text x="96" y="${330 + index * lineHeight}" font-family="Inter, Segoe UI, Helvetica, Arial, sans-serif" font-size="76" font-weight="700" fill="#f3fbf6" letter-spacing="-1.5">${escapeXml(line)}</text>`,
    )
    .join("\n    ");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#04100a"/>
      <stop offset="1" stop-color="#07160f"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.15" cy="0.08" r="0.8">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.32"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bg)"/>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#glow)"/>
  <rect x="0" y="0" width="14" height="${HEIGHT}" fill="${accent}"/>
  <text x="96" y="150" font-family="Inter, Segoe UI, Helvetica, Arial, sans-serif" font-size="30" font-weight="600" fill="${accent}" letter-spacing="6">${escapeXml(brandName.toUpperCase())}</text>
  <text x="96" y="205" font-family="Inter, Segoe UI, Helvetica, Arial, sans-serif" font-size="26" fill="#7d968b">${escapeXml(post.platform === "x" ? "X" : post.platform === "facebook" ? "Facebook" : "TikTok")}</text>
  <g>
    ${headlineSvg}
  </g>
  ${
    source
      ? `<text x="96" y="${330 + lines.length * lineHeight + 70}" font-family="Inter, Segoe UI, Helvetica, Arial, sans-serif" font-size="32" fill="#9fb8ad">${escapeXml(
          `Source: ${source}`,
        )}</text>`
      : ""
  }
  <rect x="96" y="${HEIGHT - 210}" width="120" height="4" rx="2" fill="${accent}"/>
  <text x="96" y="${HEIGHT - 130}" font-family="Inter, Segoe UI, Helvetica, Arial, sans-serif" font-size="40" font-weight="600" fill="#f3fbf6">${escapeXml(brandName)}</text>
  ${
    brand?.oneLiner
      ? `<text x="96" y="${HEIGHT - 78}" font-family="Inter, Segoe UI, Helvetica, Arial, sans-serif" font-size="26" fill="#7d968b">${escapeXml(
          brand.oneLiner.slice(0, 70),
        )}</text>`
      : ""
  }
</svg>`;

  mkdirSync(CARD_DIR, { recursive: true });
  const file = `${post.id}.svg`;
  writeFileSync(path.join(CARD_DIR, file), svg, "utf8");

  execute("UPDATE social_posts SET card_path = ?, updated_at = ? WHERE id = ?", [
    file,
    new Date().toISOString(),
    post.id,
  ]);
  logAudit(accountId, post.workspace_id, "Rendered a branded post graphic", actor, "auto", post.id);

  return { ok: true, message: "Graphic ready · 1080×1350" };
}

export function cardFile(postId: string): string {
  return path.join(CARD_DIR, `${postId}.svg`);
}
