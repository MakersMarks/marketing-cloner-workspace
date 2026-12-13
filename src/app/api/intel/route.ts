import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { fail, sameOrigin } from "@/lib/server/api";
import { analyseCompetitors, getIntelState, makePlan, refreshSector } from "@/lib/server/intel";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 });
  return NextResponse.json(
    { ok: true, state: getIntelState(user.accountId) },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in required.", 401);
  if (!sameOrigin(request)) return fail("Cross-origin request blocked.", 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request.");
  }
  const payload = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const type = typeof payload.type === "string" ? payload.type : "";

  try {
    if (type === "refresh") {
      const result = await refreshSector(user.accountId);
      return result.ok
        ? NextResponse.json({ ok: true, message: result.message, state: result.state })
        : fail(result.error);
    }
    if (type === "analyse") {
      const result = await analyseCompetitors(user.accountId);
      return result.ok
        ? NextResponse.json({ ok: true, message: result.message, state: result.state })
        : fail(result.error);
    }
    if (type === "plan") {
      const result = await makePlan(user.accountId);
      return result.ok
        ? NextResponse.json({ ok: true, message: result.message, state: result.state })
        : fail(result.error);
    }
    return fail("Unknown action.");
  } catch (error) {
    console.error("Intel action failed", type, error);
    return fail("Something went wrong. Nothing was saved.", 500);
  }
}
