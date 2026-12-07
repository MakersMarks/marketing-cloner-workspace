import { NextResponse } from "next/server";
import { execute, one } from "@/lib/server/db";
import { newId } from "@/lib/server/crypto";
import { processDueEnrollments, startJourneysForEvent } from "@/lib/server/engine";
import { clamp } from "@/lib/format";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, x-api-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const buckets = new Map<string, { count: number; reset: number }>();
const WEIGHTS: Record<string, number> = {
  purchase: 12,
  "checkout.abandoned": 10,
  "trial.started": 9,
  "quote.requested": 9,
  "newsletter.subscribed": 5,
  "usage.dropped": 3,
};

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: CORS });
}

function rateLimited(key: string): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.reset < now) {
    buckets.set(key, { count: 1, reset: now + 60_000 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > 120;
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const key = authorization.toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : (request.headers.get("x-api-key") ?? "").trim();
  if (!key) return json({ error: "Missing workspace API key." }, 401);
  if (rateLimited(key)) return json({ error: "Rate limit exceeded." }, 429);

  const workspace = one<{ id: string; account_id: string; name: string }>(
    "SELECT id, account_id, name FROM workspaces WHERE api_key = ?",
    [key],
  );
  if (!workspace) return json({ error: "Invalid API key." }, 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }
  const payload = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const email = (typeof payload.email === "string" ? payload.email : "").trim().toLowerCase();
  const eventType = (typeof payload.type === "string" ? payload.type : "").trim().slice(0, 80);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return json({ error: "A valid contact email is required." }, 400);
  }
  if (eventType.length < 2) return json({ error: "An event type is required." }, 400);

  const label =
    (typeof payload.label === "string" ? payload.label : "").trim().slice(0, 200) ||
    eventType.replace(/[._]/g, " ");
  const name =
    (typeof payload.name === "string" ? payload.name : "").trim().slice(0, 120) ||
    email
      .split("@")[0]
      .replace(/[._-]+/g, " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  const company =
    (typeof payload.company === "string" ? payload.company : "").trim().slice(0, 120) || "Unknown";
  const role = (typeof payload.role === "string" ? payload.role : "").trim().slice(0, 80) || "Contact";
  const numericValue =
    typeof payload.value === "number" && Number.isFinite(payload.value) ? payload.value : null;
  const weight = WEIGHTS[eventType] ?? 4;
  const now = new Date().toISOString();

  const existing = one<{ id: string; intent: number; stage: string }>(
    "SELECT id, intent, stage FROM contacts WHERE account_id = ? AND email = ?",
    [workspace.account_id, email],
  );

  let contactId: string;
  if (existing) {
    contactId = existing.id;
    const intent = clamp(existing.intent + weight, 0, 100);
    let stage = existing.stage;
    if (eventType === "purchase") stage = "Customer";
    else if (stage === "New" && weight >= 8) stage = "Qualified";
    execute(
      "UPDATE contacts SET signal = ?, intent = ?, stage = ?, updated_at = ? WHERE id = ?",
      [label, intent, stage, now, contactId],
    );
  } else {
    contactId = newId("con");
    const intent = clamp(35 + weight, 0, 100);
    execute(
      `INSERT INTO contacts
        (id, account_id, workspace_id, name, email, company, role, signal, intent, stage, enriched,
         owner, value_cents, fit, region, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'New', 0, 'Unassigned', 0, 50, '', '[]', ?, ?)`,
      [
        contactId,
        workspace.account_id,
        workspace.id,
        name,
        email,
        company,
        role,
        label,
        intent,
        now,
        now,
      ],
    );
  }

  execute(
    `INSERT INTO events (id, account_id, workspace_id, contact_id, type, label, value, occurred_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId("evt"),
      workspace.account_id,
      workspace.id,
      contactId,
      eventType,
      label,
      numericValue,
      now,
      now,
    ],
  );

  const enrolled = await startJourneysForEvent(
    workspace.account_id,
    workspace.id,
    eventType,
    contactId,
  );
  await processDueEnrollments(15);

  return json({
    ok: true,
    contactId,
    workspace: workspace.name,
    event: eventType,
    enrolled,
  });
}
