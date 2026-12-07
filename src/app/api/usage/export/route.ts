import { getCurrentUser } from "@/lib/server/auth";
import { getUsageCsv } from "@/lib/server/actions";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in required.", { status: 401 });
  const csv = getUsageCsv(user.accountId);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="marketing-ai-usage.csv"',
      "cache-control": "no-store",
    },
  });
}
