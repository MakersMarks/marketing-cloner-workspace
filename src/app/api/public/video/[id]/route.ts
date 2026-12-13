import { createReadStream, statSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { one } from "@/lib/server/db";

export const dynamic = "force-dynamic";

/**
 * Public video for a platform fetcher such as Instagram Reels.
 * There is no session here: the post's own unguessable public_key is the credential.
 */
const NAME = /^[a-zA-Z0-9_]+\.mp4$/;
const KEY = /^[a-f0-9]{32,64}$/;

function fileFor(id: string): { file: string; size: number } | null {
  const file = path.join(process.cwd(), ".data", "social", id);
  try {
    return { file, size: statSync(file).size };
  } catch {
    return null;
  }
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!NAME.test(id)) return new Response("Not found.", { status: 404 });

  const key = new URL(request.url).searchParams.get("k") ?? "";
  if (!KEY.test(key)) return new Response("Not found.", { status: 404 });

  const owned = one<{ id: string }>(
    "SELECT id FROM social_posts WHERE public_key = ? AND media_path = ? LIMIT 1",
    [key, id],
  );
  if (!owned) return new Response("Not found.", { status: 404 });

  const found = fileFor(id);
  if (!found) return new Response("Not found.", { status: 404 });
  const { file, size } = found;

  const headers: Record<string, string> = {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=300",
  };

  const range = request.headers.get("range");
  const match = range?.match(/^bytes=(\d*)-(\d*)$/);
  if (match) {
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
      return new Response("Range not satisfiable.", {
        status: 416,
        headers: { "Content-Range": `bytes */${size}` },
      });
    }
    const stream = Readable.toWeb(
      createReadStream(/* turbopackIgnore: true */ file, { start, end }),
    ) as unknown as ReadableStream;
    return new Response(stream, {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": String(end - start + 1),
      },
    });
  }

  const stream = Readable.toWeb(
    createReadStream(/* turbopackIgnore: true */ file),
  ) as unknown as ReadableStream;
  return new Response(stream, { headers: { ...headers, "Content-Length": String(size) } });
}

/** Instagram and Google may probe the file before they fetch it. */
export async function HEAD(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!NAME.test(id)) return new Response(null, { status: 404 });
  const key = new URL(request.url).searchParams.get("k") ?? "";
  if (!KEY.test(key)) return new Response(null, { status: 404 });
  const owned = one<{ id: string }>(
    "SELECT id FROM social_posts WHERE public_key = ? AND media_path = ? LIMIT 1",
    [key, id],
  );
  if (!owned) return new Response(null, { status: 404 });
  const found = fileFor(id);
  if (!found) return new Response(null, { status: 404 });
  return new Response(null, {
    headers: {
      "Content-Type": "video/mp4",
      "Accept-Ranges": "bytes",
      "Content-Length": String(found.size),
      "Cache-Control": "public, max-age=300",
    },
  });
}
