import { NextResponse } from "next/server";
import { SESSION_COOKIE, createSession, signupUser } from "@/lib/server/auth";
import { fail } from "@/lib/server/api";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request.");
  }
  const payload = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const name = typeof payload.name === "string" ? payload.name : "";
  const email = typeof payload.email === "string" ? payload.email : "";
  const password = typeof payload.password === "string" ? payload.password : "";

  const result = signupUser(name, email, password);
  if ("error" in result) return fail(result.error);

  const session = createSession(result.user.id);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(session.expiresAt),
  });
  return response;
}
