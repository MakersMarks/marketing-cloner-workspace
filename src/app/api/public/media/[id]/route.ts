import { createReadStream, statSync } from "node:fs";
import nodePath from "node:path";
import { Readable } from "node:stream";
import { assetById } from "@/lib/server/library";

export const dynamic = "force-dynamic";

const ID = /^med_[a-f0-9]{18}$/;

/**
 * Public file for a platform fetcher. There is no session here: the unguessable id is the
 * credential. Only files this app stored can be read, and the path is rebuilt from the id.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!ID.test(id)) return new Response("Not found.", { status: 404 });

  const asset = assetById(id);
  if (!asset) return new Response("Not found.", { status: 404 });

  const file = nodePath.join(process.cwd(), ".data", "library", nodePath.basename(asset.path));
  let size: number;
  try {
    size = statSync(file).size;
  } catch {
    return new Response("Not found.", { status: 404 });
  }

  const headers: Record<string, string> = {
    "Content-Type": asset.mime,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `inline; filename="${asset.path.replace(/"/g, "")}"`,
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
