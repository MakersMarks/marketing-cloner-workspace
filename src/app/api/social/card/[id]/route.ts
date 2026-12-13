import { readFileSync } from "node:fs";
import { one } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/auth";
import { cardFile } from "@/lib/server/graphics";

export const dynamic = "force-dynamic";

const NAME = /^[a-zA-Z0-9_-]+\.(png|svg)$/;

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in required.", { status: 401 });

  const { id } = await context.params;
  if (!NAME.test(id)) return new Response("Not found.", { status: 404 });

  // Card files are named <postId>-<n>.png. The post must belong to this account and list the file.
  const postId = id.replace(/\.(png|svg)$/, "").replace(/-\d+$/, "");
  const post = one<{ card_path: string | null; cards_json: string | null }>(
    "SELECT card_path, cards_json FROM social_posts WHERE id = ? AND account_id = ?",
    [postId, user.accountId],
  );
  if (!post) return new Response("Not found.", { status: 404 });

  const base = id.replace(/\.(png|svg)$/, "");
  let listed: string[] = [];
  try {
    const parsed = JSON.parse(post.cards_json ?? "[]") as unknown;
    if (Array.isArray(parsed)) {
      listed = parsed.filter((name): name is string => typeof name === "string");
    }
  } catch {
    listed = [];
  }
  // cards_json stores the full file name, extension included.
  if (!listed.includes(id) && post.card_path !== id) {
    return new Response("Not found.", { status: 404 });
  }

  let bytes: Buffer;
  try {
    bytes = readFileSync(cardFile(id));
  } catch {
    return new Response("Not found.", { status: 404 });
  }

  const png = id.endsWith(".png");
  const headers: Record<string, string> = {
    "Content-Type": png ? "image/png" : "image/svg+xml; charset=utf-8",
    "Cache-Control": "private, max-age=0, must-revalidate",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    "X-Content-Type-Options": "nosniff",
  };
  if (new URL(request.url).searchParams.has("download")) {
    headers["Content-Disposition"] = `attachment; filename="${base}${png ? ".png" : ".svg"}"`;
  }

  return new Response(new Uint8Array(bytes), { headers });
}
