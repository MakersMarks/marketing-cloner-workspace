import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/server/auth";
import { fail, sameOrigin, text } from "@/lib/server/api";
import { acceptInvite } from "@/lib/server/team";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return fail("Cross-origin request blocked.", 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request.");
  }
  const payload =
    typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};

  const result = acceptInvite(text(payload.token), text(payload.name), text(payload.password));
  if (!result.ok) return fail(result.error);

  const response = NextResponse.json({ ok: true, message: result.message });
  response.cookies.set(SESSION_COOKIE, result.session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(result.session.expiresAt),
  });
  return response;
}
