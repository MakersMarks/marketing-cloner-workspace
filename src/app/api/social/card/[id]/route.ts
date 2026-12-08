import { readFileSync } from "node:fs";
import { one } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/auth";
import { cardFile } from "@/lib/server/graphics";

export const dynamic = "force-dynamic";

const NAME = /^[a-zA-Z0-9_]+\.svg$/;

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in required.", { status: 401 });

  const { id } = await context.params;
  if (!NAME.test(id)) return new Response("Not found.", { status: 404 });

  const owned = one<{ id: string }>(
    "SELECT id FROM social_posts WHERE account_id = ? AND card_path = ? LIMIT 1",
    [user.accountId, id],
  );
  if (!owned) return new Response("Not found.", { status: 404 });

  let svg: string;
  try {
    svg = readFileSync(cardFile(id.replace(/\.svg$/, "")), "utf8");
  } catch {
    return new Response("Not found.", { status: 404 });
  }

  const download = new URL(request.url).searchParams.has("download");
  const headers: Record<string, string> = {
    "Content-Type": "image/svg+xml; charset=utf-8",
    "Cache-Control": "private, max-age=0, must-revalidate",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    "X-Content-Type-Options": "nosniff",
  };
  if (download) {
    headers["Content-Disposition"] = `attachment; filename="${id.replace(/\.svg$/, "")}-card.svg"`;
  }

  return new Response(svg, { headers });
}
