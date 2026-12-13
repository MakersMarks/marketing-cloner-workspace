import { all, execute, one } from "./db";
import { newId } from "./crypto";

// The product is free to use. There is no quota, no budget and nothing to pay, so a spend never
// blocks a task. The arguments stay so the call sites keep their shape.
export function spendCredits(
  _accountId: string,
  _workspaceId: string | null,
  _credits: number,
  kind: string,
  note: string,
): string | null {
  void kind;
  void note;
  return null;
}

export function logAudit(
  accountId: string,
  workspaceId: string | null,
  action: string,
  actor: string,
  state: string,
  entity?: string | null,
) {
  execute(
    `INSERT INTO audit_log (id, account_id, workspace_id, action, actor, state, entity, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [newId("aud"), accountId, workspaceId, action, actor, state, entity ?? null, new Date().toISOString()],
  );
}

export function creditUsage(accountId: string): number {
  return (
    one<{ used: number | null }>(
      "SELECT SUM(credits) AS used FROM usage_ledger WHERE account_id = ?",
      [accountId],
    )?.used ?? 0
  );
}

export function workspaceUsage(accountId: string): Map<string, number> {
  const rows = all<{ workspace_id: string | null; used: number | null }>(
    `SELECT workspace_id, SUM(credits) AS used FROM usage_ledger
     WHERE account_id = ? GROUP BY workspace_id`,
    [accountId],
  );
  return new Map(
    rows
      .filter((row): row is { workspace_id: string; used: number | null } => Boolean(row.workspace_id))
      .map((row) => [row.workspace_id, row.used ?? 0]),
  );
}
