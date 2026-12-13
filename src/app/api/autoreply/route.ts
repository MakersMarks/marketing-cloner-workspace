import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { fail, record, sameOrigin, text } from "@/lib/server/api";
import {
  decide,
  getAutoReplyState,
  saveSettings,
  sendQueued,
  sweepComments,
} from "@/lib/server/autoreply";

export const dynamic = "force-dynamic";

function state(accountId: string) {
  return { ok: true, state: getAutoReplyState(accountId) };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in required.", 401);
  return NextResponse.json(state(user.accountId), {
    headers: { "cache-control": "no-store" },
  });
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
      const enabled = payload.enabled === true;
      const requireApproval = payload.requireApproval !== false;
      const raw = typeof payload.maxPerDay === "number" ? payload.maxPerDay : 3;
      const result = saveSettings(user.accountId, user.name, {
        enabled,
        maxPerDay: Math.round(raw),
        requireApproval,
      });
      if (!result.ok) return fail(result.error);
      return NextResponse.json({ ...result, state: getAutoReplyState(user.accountId) });
    }

    if (type === "sweep") {
      const result = await sweepComments(user.accountId, user.name);
      if (!result.ok) return fail(result.error);
      return NextResponse.json({
        ok: true,
        message: result.message,
        added: result.added,
        sent: result.sent,
        state: getAutoReplyState(user.accountId),
      });
    }

    if (type === "send") {
      const result = await sendQueued(
        user.accountId,
        user.name,
        text(payload.id),
        text(payload.text) || undefined,
      );
      if (!result.ok) return fail(result.error);
      return NextResponse.json({
        ok: true,
        message: result.message,
        state: getAutoReplyState(user.accountId),
      });
    }

    if (type === "skip") {
      const result = await decide(user.accountId, user.name, text(payload.id), "skip");
      if (!result.ok) return fail(result.error);
      return NextResponse.json({
        ok: true,
        message: result.message,
        state: getAutoReplyState(user.accountId),
      });
    }

    if (type === "approve") {
      const result = await decide(
        user.accountId,
        user.name,
        text(payload.id),
        "approve",
        text(payload.text) || undefined,
      );
      if (!result.ok) return fail(result.error);
      return NextResponse.json({
        ok: true,
        message: result.message,
        state: getAutoReplyState(user.accountId),
      });
    }

    return fail("Unknown action.");
  } catch (error) {
    console.error("Auto-reply action failed", type, error);
    return fail("Something went wrong. Nothing was sent.", 500);
  }
}
