import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { readAllResults } from "@/lib/server/results";

export const dynamic = "force-dynamic";

/** Live numbers from each connected platform. Nothing is stored. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });
  }
  try {
    const payload = await readAllResults(user.accountId);
    return NextResponse.json(
      { ok: true, ...payload },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not read the platforms just now. Try again." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
