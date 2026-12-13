import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { fail, record, sameOrigin, text } from "@/lib/server/api";
import { readInbox, sendInboxReply } from "@/lib/server/inbox";

export const dynamic = "force-dynamic";

/** Reads comments and messages live from each connected platform. Nothing is stored. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in required.", 401);
  try {
    const payload = await readInbox(user.accountId);
    return NextResponse.json(payload, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Inbox read failed", error);
    return fail("Could not read the inbox. Try again.", 502);
  }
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
  if (type !== "reply" && type !== "dm.reply") return fail("Unknown action.");

  const replyText = text(payload.text).trim();
  if (replyText.length < 1) return fail("Write a reply first.");
  if (replyText.length > 2_000) return fail("Keep the reply under 2000 characters.");

  try {
    const result = await sendInboxReply(user.accountId, user.name, {
      type,
      platform: text(payload.platform),
      itemId: text(payload.itemId),
      text: replyText,
      kind: text(payload.kind),
      conversationId: text(payload.conversationId) || undefined,
      recipientId: text(payload.recipientId) || undefined,
    });
    if (!result.ok) return fail(result.error);
    return NextResponse.json({ ok: true, message: result.message });
  } catch (error) {
    console.error("Inbox reply failed", error);
    return fail("The reply did not send. Try again.", 500);
  }
}
