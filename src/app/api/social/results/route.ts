import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { readYouTubeResults } from "@/lib/server/social";

export const dynamic = "force-dynamic";

/** Numbers that YouTube reports for the connected channel. Read live, never stored. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });
  const results = await readYouTubeResults(user.accountId, 10);
  return NextResponse.json(results.ok ? results : { ok: false, error: results.error }, {
    headers: { "cache-control": "no-store" },
  });
}
