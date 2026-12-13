import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { fail, sameOrigin, text } from "@/lib/server/api";
import {
  createInvite,
  listInvites,
  listMembers,
  revokeInvite,
  roleOf,
  setRole,
} from "@/lib/server/team";

export const dynamic = "force-dynamic";

/** The host the owner is using now. It makes copied invite links open on the live site. */
function requestOrigin(request: Request): string | null {
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
    request.headers.get("host");
  if (!host) return null;
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const local = host.startsWith("localhost") || host.startsWith("127.");
  return `${forwarded || (local ? "http" : "https")}://${host}`;
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in required.", 401);
  const origin = requestOrigin(request);
  const role = roleOf(user.id) ?? "owner";
  return NextResponse.json({
    ok: true,
    role,
    members: listMembers(user.accountId),
    // A live invite link is a key. Only the owner may read it.
    invites: role === "owner" ? listInvites(user.accountId, origin) : [],
  });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in required.", 401);
  if (!sameOrigin(request)) return fail("Cross-origin request blocked.", 403);
  if (roleOf(user.id) !== "owner") {
    return fail("Only the owner can invite people or change roles.", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request.");
  }
  const payload =
    typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const type = text(payload.type);
  const origin = requestOrigin(request);

  if (type === "invite") {
    const result = createInvite(
      user.accountId,
      user.name,
      text(payload.email),
      text(payload.role) || "editor",
      origin,
    );
    if (!result.ok) return fail(result.error);
    return NextResponse.json({
      ok: true,
      message: result.message,
      invite: result.invite,
      members: listMembers(user.accountId),
      invites: listInvites(user.accountId, origin),
    });
  }

  if (type === "revoke") {
    const result = revokeInvite(user.accountId, text(payload.token));
    if (!result.ok) return fail(result.error);
    return NextResponse.json({
      ok: true,
      message: result.message,
      members: listMembers(user.accountId),
      invites: listInvites(user.accountId, origin),
    });
  }

  if (type === "role") {
    const result = setRole(user.accountId, user.id, text(payload.memberId), text(payload.role));
    if (!result.ok) return fail(result.error);
    return NextResponse.json({
      ok: true,
      message: result.message,
      members: listMembers(user.accountId),
      invites: listInvites(user.accountId, origin),
    });
  }

  return fail("Unknown team action.");
}
