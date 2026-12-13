import { readFileSync } from "node:fs";
import { one } from "@/lib/server/db";
import { cardFile } from "@/lib/server/graphics";

export const dynamic = "force-dynamic";

/**
 * Public card image for a platform fetcher such as Instagram.
 * There is no session here: the post's own unguessable public_key is the credential.
 * Instagram accepts JPEG only, so `name.jpg` serves the JPEG twin of a listed PNG card.
 */
const NAME = /^[a-zA-Z0-9_-]+\.(png|jpg)$/;
const KEY = /^[a-f0-9]{32,64}$/;

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!NAME.test(id)) return new Response("Not found.", { status: 404 });

  const key = new URL(_request.url).searchParams.get("k") ?? "";
  if (!KEY.test(key)) return new Response("Not found.", { status: 404 });

  const jpeg = id.endsWith(".jpg");
  const pngName = jpeg ? id.replace(/\.jpg$/, ".png") : id;
  const postId = pngName.replace(/\.png$/, "").replace(/-\d+$/, "");
  const post = one<{ cards_json: string | null; card_path: string | null }>(
    "SELECT cards_json, card_path FROM social_posts WHERE id = ? AND public_key = ?",
    [postId, key],
  );
  if (!post) return new Response("Not found.", { status: 404 });

  let listed: string[] = [];
  try {
    const parsed = JSON.parse(post.cards_json ?? "[]") as unknown;
    if (Array.isArray(parsed)) {
      listed = parsed.filter((name): name is string => typeof name === "string");
    }
  } catch {
    listed = [];
  }
  // The JPEG twin is allowed only when its PNG is a card this post really lists.
  if (!listed.includes(pngName) && post.card_path !== pngName) {
    return new Response("Not found.", { status: 404 });
  }

  let bytes: Buffer;
  try {
    bytes = readFileSync(cardFile(id));
  } catch {
    return new Response("Not found.", { status: 404 });
  }

  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": jpeg ? "image/jpeg" : "image/png",
      "Content-Length": String(bytes.byteLength),
      // The file name changes whenever the cards are re-rendered, so a short cache is safe.
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
