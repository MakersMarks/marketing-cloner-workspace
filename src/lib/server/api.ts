import { NextResponse } from "next/server";
import type { SessionUser } from "./auth";
import { getBootstrap } from "./data";

export function respond(user: SessionUser, message?: string, status = 200) {
  return NextResponse.json(
    { ok: true, message, bootstrap: getBootstrap(user) },
    { status },
  );
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

/** A failure that still refreshes the client, so the UI never keeps stale state after a rejected action. */
export function failWith(user: SessionUser, message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message, bootstrap: getBootstrap(user) }, { status });
}

/**
 * Blocks a cross-site write.
 *
 * The origin must match a host this app answers on: the `Host` header, the forwarded host a
 * reverse proxy adds, the URL Next.js sees, or a configured origin (`APP_URL`,
 * `PUBLIC_BASE_URL`, `ALLOWED_ORIGINS`). A proxy that
 * rewrites `Host` would otherwise make every save fail as "cross-origin" on the real site while
 * working on localhost. A browser cannot add `x-forwarded-host` to a cross-site request without a
 * CORS preflight, so trusting that header keeps the CSRF guard.
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return process.env.NODE_ENV !== "production";

  const allowed = new Set<string>();
  const host = request.headers.get("host");
  if (host) allowed.add(host);

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (forwardedHost) allowed.add(forwardedHost);

  try {
    allowed.add(new URL(request.url).host);
  } catch {
    // A relative request URL carries no host.
  }

  const configured = [
    process.env.APP_URL,
    process.env.PUBLIC_BASE_URL,
    ...(process.env.ALLOWED_ORIGINS ?? "").split(","),
  ];
  for (const base of configured) {
    const value = base?.trim();
    if (!value) continue;
    try {
      allowed.add(new URL(value).host);
    } catch {
      // A malformed setting must not open the check.
    }
  }

  try {
    return allowed.has(new URL(origin).host);
  } catch {
    return false;
  }
}

export function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : NaN;
}

export function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}
