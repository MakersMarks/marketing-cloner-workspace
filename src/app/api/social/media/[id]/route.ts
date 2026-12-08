import { createReadStream, statSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { one } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

const NAME = /^[a-zA-Z0-9_]+\.mp4$/;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in required.", { status: 401 });

  const { id } = await context.params;
  if (!NAME.test(id)) return new Response("Not found.", { status: 404 });

  // Ownership check: a session alone must not read another account's renders.
  const owned = one<{ id: string }>(
    "SELECT id FROM social_posts WHERE account_id = ? AND media_path = ? LIMIT 1",
    [user.accountId, id],
  );
  if (!owned) return new Response("Not found.", { status: 404 });

  const file = path.join(process.cwd(), ".data", "social", id);
  let size: number;
  try {
    size = statSync(file).size;
  } catch {
    return new Response("Not found.", { status: 404 });
  }

  const headers: Record<string, string> = {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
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
    const stream = Readable.toWeb(createReadStream(file, { start, end })) as unknown as ReadableStream;
    return new Response(stream, {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": String(end - start + 1),
      },
    });
  }

  const stream = Readable.toWeb(createReadStream(file)) as unknown as ReadableStream;
  return new Response(stream, {
    headers: { ...headers, "Content-Length": String(size) },
  });
}
