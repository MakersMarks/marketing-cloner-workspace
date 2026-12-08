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

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return process.env.NODE_ENV !== "production";
  const host = request.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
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
