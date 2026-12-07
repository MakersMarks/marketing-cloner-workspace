import { all, execute, one } from "./db";
import { newId } from "./crypto";

export function spendCredits(
  accountId: string,
  workspaceId: string | null,
  credits: number,
  kind: string,
  note: string,
): string | null {
  const settings = one<{ cap: number; threshold: number; pause_enabled: number }>(
    "SELECT cap, threshold, pause_enabled FROM guardrail_settings WHERE account_id = ?",
    [accountId],
  );
  const cap = settings?.cap ?? 2000;
  const used =
    one<{ used: number | null }>(
      "SELECT SUM(credits) AS used FROM usage_ledger WHERE account_id = ?",
      [accountId],
    )?.used ?? 0;

  if (settings?.pause_enabled && used >= (cap * (settings.threshold ?? 90)) / 100) {
    return `Agents are paused at the ${settings.threshold}% usage threshold. Raise it in Guardrails to continue.`;
  }
  if (used + credits > cap) {
    return "The shared credit budget for this cycle is exhausted.";
  }

  if (workspaceId) {
    const workspace = one<{ cap: number; agents_enabled: number }>(
      "SELECT cap, agents_enabled FROM workspace_caps WHERE workspace_id = ?",
      [workspaceId],
    );
    if (workspace && !workspace.agents_enabled) {
      return "Agents are paused for this workspace.";
    }
    if (workspace) {
      const workspaceUsed =
        one<{ used: number | null }>(
          "SELECT SUM(credits) AS used FROM usage_ledger WHERE workspace_id = ?",
          [workspaceId],
        )?.used ?? 0;
      if (workspaceUsed + credits > workspace.cap) {
        return "This workspace has reached its credit cap for the cycle.";
      }
    }
  }

  execute(
    `INSERT INTO usage_ledger (id, account_id, workspace_id, credits, kind, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [newId("use"), accountId, workspaceId, credits, kind, note, new Date().toISOString()],
  );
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
