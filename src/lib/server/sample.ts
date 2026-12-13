import { all, execute, one } from "./db";
import { logAudit } from "./guard";
import type { ActionResult } from "./actions";

/**
 * Removes the records that came from the demo seed, then clears the sample flag.
 *
 * Kept, because they are the owner's own work and not seed rows:
 * - social posts: the owner writes, schedules and publishes them;
 * - the brand profile: it is read from the owner's own website;
 * - collected site visits.
 *
 * A used demo account must still be able to leave demo mode, or it can never run Autopilot
 * (the schedule refuses sample accounts). The button therefore asks once, by name, and then runs;
 * the confirmation names the demo contacts, journeys, research and drafts that go with it.
 */
const DIRECT_DELETES: { table: string; column: string }[] = [
  { table: "hook_variants", column: "account_id" },
  { table: "radar_hits", column: "account_id" },
  { table: "radar_terms", column: "account_id" },
  { table: "research_items", column: "account_id" },
  { table: "content_slots", column: "account_id" },
  { table: "messages", column: "account_id" },
  { table: "enrollments", column: "account_id" },
  { table: "events", column: "account_id" },
  { table: "contacts", column: "account_id" },
  { table: "journeys", column: "account_id" },
  { table: "drafts", column: "account_id" },
  { table: "knowledge", column: "account_id" },
  { table: "review_items", column: "account_id" },
  { table: "agent_tasks", column: "account_id" },
  { table: "rules", column: "account_id" },
  { table: "audit_log", column: "account_id" },
];

export function clearSampleData(accountId: string): ActionResult {
  const sample = one<{ is_sample: number }>("SELECT is_sample FROM accounts WHERE id = ?", [
    accountId,
  ])?.is_sample;
  if (!sample) {
    return { ok: false, error: "This account was never a demo account, so it holds no sample data." };
  }

  const contacts = one<{ n: number }>(
    "SELECT COUNT(*) AS n FROM contacts WHERE account_id = ?",
    [accountId],
  )?.n;

  // The visits table is created the first time the traffic reader runs, so a missing table
  // means "no visits", not an error.
  let visits = 0;
  try {
    visits =
      one<{ n: number }>("SELECT COUNT(*) AS n FROM site_events WHERE account_id = ?", [accountId])
        ?.n ?? 0;
  } catch {
    visits = 0;
  }

  let removed = 0;
  execute("DELETE FROM journey_steps WHERE journey_id IN (SELECT id FROM journeys WHERE account_id = ?)", [
    accountId,
  ]);
  for (const entry of DIRECT_DELETES) {
    const before = all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${entry.table} WHERE ${entry.column} = ?`, [
      accountId,
    ])[0]?.n;
    execute(`DELETE FROM ${entry.table} WHERE ${entry.column} = ?`, [accountId]);
    removed += before ?? 0;
  }

  // Sample runs recorded real model calls, so the usage rows stay. Autopilot is reset
  // because a schedule that was seeded must not restart on its own.
  execute(
    "UPDATE autopilot_settings SET enabled = 0, last_run_at = NULL, last_result = NULL, updated_at = ? WHERE account_id = ?",
    [new Date().toISOString(), accountId],
  );
  execute("UPDATE accounts SET is_sample = 0 WHERE id = ?", [accountId]);
  logAudit(accountId, null, "Removed sample data", "Owner", "updated", null);

  return {
    ok: true,
    message: `Demo data removed: ${removed} records, including ${
      contacts ?? 0
    } demo contact${(contacts ?? 0) === 1 ? "" : "s"}. Your brand, posts and ${visits} collected visit${
      visits === 1 ? "" : "s"
    } were kept. Autopilot is ready to switch on.`,
  };
}
