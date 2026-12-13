import { NextResponse } from "next/server";
import { collectEvent } from "@/lib/server/analytics";

export const dynamic = "force-dynamic";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  const body = await request.text().catch(() => "");
  if (!body) return new NextResponse(null, { status: 204, headers: CORS });
  const result = await collectEvent(request, body);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400, headers: CORS });
  }
  return new NextResponse(null, { status: 204, headers: CORS });
}
