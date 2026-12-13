import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { sameOrigin, text } from "@/lib/server/api";
import {
  clearSiteEvents,
  siteCsv,
  siteFor,
  siteSummary,
} from "@/lib/server/analytics";

export const dynamic = "force-dynamic";

function publicOrigin(request: Request): string {
  for (const value of [process.env.PUBLIC_BASE_URL, process.env.APP_URL]) {
    const base = value?.trim();
    if (!base) continue;
    try {
      return new URL(base).origin;
    } catch {
      // Ignore a malformed setting and fall back to the request.
    }
  }
  // Behind a proxy, `request.url` can carry the bind address (0.0.0.0) and the forwarded host
  // can be a private IP. The snippet must hold an address the public site can reach, so take
  // the first host that is a real name, not an address.
  const usable = (value: string) =>
    /^[a-z0-9.-]+(:\d+)?$/i.test(value) &&
    !/^\d{1,3}(\.\d{1,3}){3}$/.test(value.split(":")[0] ?? "") &&
    !value.startsWith("localhost");

  const forwarded = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ?? "";
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  if (usable(forwarded)) return `${proto === "http" ? "http" : "https"}://${forwarded}`;

  const host = request.headers.get("host") ?? "";
  if (usable(host)) return `http://${host}`;
  try {
    const url = new URL(request.url);
    if (url.hostname !== "0.0.0.0" && url.hostname !== "::") return url.origin;
  } catch {
    // Fall through to the default.
  }
  return "http://localhost:3000";
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });

  const url = new URL(request.url);
  const workspaceId = url.searchParams.get("workspace") ?? "";
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get("days") ?? 30) || 30));

  if (url.searchParams.get("format") === "csv") {
    const found = siteFor(user.accountId, workspaceId);
    if (!found.ok) return new NextResponse("Unknown workspace.", { status: 400 });
    const csv = siteCsv(user.accountId, workspaceId);
    return new NextResponse(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="visitors.csv"',
        "cache-control": "no-store",
      },
    });
  }

  if (!workspaceId) {
    return NextResponse.json({ ok: false, error: "Choose a workspace." }, { status: 400 });
  }
  const summary = siteSummary(user.accountId, workspaceId, days, publicOrigin(request));
  if ("error" in summary) {
    return NextResponse.json({ ok: false, error: summary.error }, { status: 400 });
  }
  return NextResponse.json({ ok: true, summary });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });
  if (!sameOrigin(request)) {
    return NextResponse.json({ ok: false, error: "Cross-origin request blocked." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const data = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  if (text(data.type) !== "site.clear") {
    return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
  }
  const workspaceId = text(data.workspaceId);
  const found = siteFor(user.accountId, workspaceId);
  if (!found.ok) return NextResponse.json({ ok: false, error: found.error }, { status: 400 });

  const removed = clearSiteEvents(user.accountId, workspaceId);
  return NextResponse.json({
    ok: true,
    message: `Deleted ${removed} collected event${removed === 1 ? "" : "s"}.`,
  });
}
