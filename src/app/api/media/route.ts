import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { fail, sameOrigin, text } from "@/lib/server/api";
import {
  deleteAsset,
  hasPublicBase,
  listAssets,
  maxAssetBytes,
  saveAsset,
} from "@/lib/server/library";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in required.", 401);

  const workspace = new URL(request.url).searchParams.get("workspace") ?? "";
  const assets = listAssets(user.accountId, workspace || undefined);
  return NextResponse.json(
    { ok: true, assets, publicBase: hasPublicBase() },
    { headers: NO_STORE },
  );
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in required.", 401);
  if (!sameOrigin(request)) return fail("Cross-origin request blocked.", 403);

  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return fail("The upload could not be read. Try again.");
    }
    const file = form.get("file");
    if (!(file instanceof File)) return fail("Choose a file to upload.");
    if (file.size === 0) return fail("The file is empty.");
    if (file.size > maxAssetBytes()) return fail("Files must be 15 MB or smaller.");

    const data = Buffer.from(await file.arrayBuffer());
    const result = await saveAsset(user.accountId, user.name, {
      name: file.name,
      mime: file.type,
      data,
      workspaceId: text(form.get("workspaceId")) || undefined,
    });
    if (!result.ok) return fail(result.error);

    return NextResponse.json(
      {
        ok: true,
        asset: result.asset,
        publicBase: hasPublicBase(),
        message: hasPublicBase()
          ? "File uploaded. The public link is ready."
          : "File uploaded. Set PUBLIC_BASE_URL to make the link public.",
      },
      { headers: NO_STORE },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request.");
  }
  const payload =
    typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  if (text(payload.type) !== "delete") return fail("Unknown action.");

  const result = deleteAsset(user.accountId, text(payload.id));
  if (!result.ok) return fail(result.error);
  return NextResponse.json(
    { ok: true, message: "File deleted.", publicBase: hasPublicBase() },
    { headers: NO_STORE },
  );
}
