import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { processDueEnrollments } from "@/lib/server/engine";
import { processDueSocialPosts } from "@/lib/server/social";
import { sameOrigin } from "@/lib/server/api";
import { runDailyBackup } from "@/lib/server/backup";

export const dynamic = "force-dynamic";

/**
 * One tick does every due job: email steps, then social posts whose time has come.
 * A server timer calls this work directly, and an outside cron can call this route with
 * the x-cron-secret header, so posting does not depend on a browser tab being open.
 */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("x-cron-secret");
  const cronAuthorized = Boolean(secret && header && secret === header);
  if (!cronAuthorized) {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    // A tick can publish posts, so a request with no Origin header is not enough, even in
    // development. Only the secret or the app's own page may run it.
    if (!request.headers.get("origin") || !sameOrigin(request)) {
      return NextResponse.json({ error: "Cross-origin request blocked." }, { status: 403 });
    }
  }
  const processed = await processDueEnrollments(25);
  const published = await processDueSocialPosts(10);
  const backup = runDailyBackup();
  return NextResponse.json({ ok: true, processed, published, backup });
}
