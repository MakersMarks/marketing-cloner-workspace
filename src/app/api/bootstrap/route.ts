import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { getBootstrap } from "@/lib/server/data";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  return NextResponse.json({ ok: true, bootstrap: getBootstrap(user) });
}
