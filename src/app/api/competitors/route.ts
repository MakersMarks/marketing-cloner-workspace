import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/server/auth";
import { sameOrigin, text, record } from "@/lib/server/api";
import {
  addCompetitor,
  checkCompetitor,
  listCompetitors,
  readOwnSite,
  removeCompetitor,
} from "@/lib/server/competitors";

export const dynamic = "force-dynamic";

function payload(items: ReturnType<typeof listCompetitors>, message?: string) {
  return NextResponse.json({ ok: true, message, items });
}

function fail(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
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

  const data = record(body);
  const type = text(data.type);

  try {
    switch (type) {
      case "competitor.list":
        return payload(listCompetitors(user.accountId));

      case "competitor.add": {
        const result = await addCompetitor(user.accountId, {
          name: text(data.name),
          url: text(data.url),
          workspaceId: text(data.workspaceId) || null,
        });
        return result.ok
          ? payload(listCompetitors(user.accountId), result.message)
          : fail(result.error);
      }

      case "competitor.check": {
        const result = await checkCompetitor(user.accountId, text(data.id));
        return result.ok
          ? payload(listCompetitors(user.accountId), result.message)
          : payload(listCompetitors(user.accountId), result.error);
      }

      case "competitor.own": {
        const result = await readOwnSite(user.accountId, text(data.website) || undefined);
        if (!result.ok) {
          return NextResponse.json(
            { ok: false, error: result.error, items: listCompetitors(user.accountId) },
            { status: 200 },
          );
        }
        return NextResponse.json({
          ok: true,
          message: `Read your site: ${result.own.snapshot.sitemapPageCount ?? 0} sitemap addresses.`,
          items: listCompetitors(user.accountId),
          own: result.own,
        });
      }

      case "competitor.remove": {
        const result = removeCompetitor(user.accountId, text(data.id));
        return result.ok
          ? payload(listCompetitors(user.accountId), result.message)
          : fail(result.error);
      }

      default:
        return fail("Unknown action.");
    }
  } catch (error) {
    console.error("Competitor action failed", type, error);
    return fail("Something went wrong. Nothing was saved.", 500);
  }
}
