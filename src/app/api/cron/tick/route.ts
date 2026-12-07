import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { processDueEnrollments } from "@/lib/server/engine";
import { sameOrigin } from "@/lib/server/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("x-cron-secret");
  const cronAuthorized = Boolean(secret && header && secret === header);
  if (!cronAuthorized) {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    if (!sameOrigin(request)) {
      return NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 });
    }
  }
  const processed = await processDueEnrollments(25);
  return NextResponse.json({ ok: true, processed });
}
