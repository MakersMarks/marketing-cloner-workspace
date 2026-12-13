import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { fail, record, sameOrigin, text } from "@/lib/server/api";
import {
  draftCandidate,
  findCandidates,
  getEngageState,
  saveEngageSettings,
  sendCandidate,
  skipCandidate,
} from "@/lib/server/engage";

export const dynamic = "force-dynamic";

function state(accountId: string, message?: string) {
  return NextResponse.json(
    { ok: true, message, state: getEngageState(accountId) },
    { headers: { "cache-control": "no-store" } },
  );
}

function rejected(accountId: string, message: string, status = 400) {
  return NextResponse.json(
    { ok: false, error: message, state: getEngageState(accountId) },
    { status, headers: { "cache-control": "no-store" } },
  );
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in required.", 401);
  return state(user.accountId);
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
  const payload = record(body);
  const type = text(payload.type);

  try {
    if (type === "settings") {
      const result = saveEngageSettings(user.accountId, payload);
      return result.ok
        ? state(user.accountId, result.message)
        : rejected(user.accountId, result.error);
    }
    if (type === "find") {
      const result = await findCandidates(user.accountId, user.name);
      return result.ok ? state(user.accountId, result.message) : rejected(user.accountId, result.error);
    }
    if (type === "draft") {
      const result = await draftCandidate(user.accountId, user.name, text(payload.id));
      return result.ok ? state(user.accountId, result.message) : rejected(user.accountId, result.error);
    }
    if (type === "send") {
      const result = await sendCandidate(
        user.accountId,
        user.name,
        text(payload.id),
        typeof payload.text === "string" ? payload.text : undefined,
      );
      return result.ok ? state(user.accountId, result.message) : rejected(user.accountId, result.error);
    }
    if (type === "skip") {
      const result = skipCandidate(user.accountId, text(payload.id));
      return result.ok ? state(user.accountId, result.message) : rejected(user.accountId, result.error);
    }
    return fail("Unknown action.");
  } catch (error) {
    console.error("Outreach action failed", type, error);
    return fail("Something went wrong. Nothing was sent.", 500);
  }
}
