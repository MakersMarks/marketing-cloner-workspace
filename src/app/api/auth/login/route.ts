import { NextResponse } from "next/server";
import { SESSION_COOKIE, createSession, loginUser } from "@/lib/server/auth";
import { fail } from "@/lib/server/api";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request.");
  }
  const payload = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const email = typeof payload.email === "string" ? payload.email : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  if (!email || !password) return fail("Email and password are required.");

  const user = loginUser(email, password);
  if (!user) return fail("That email and password do not match.", 401);

  const session = createSession(user.id);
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
