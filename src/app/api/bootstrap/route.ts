import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { getBootstrap } from "@/lib/server/data";
import { ensureSiteLinks } from "@/lib/server/social";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  // Drafts saved before the site link existed get the owner's real address once.
  ensureSiteLinks(user.accountId);
  return NextResponse.json({ ok: true, bootstrap: getBootstrap(user) });
}
