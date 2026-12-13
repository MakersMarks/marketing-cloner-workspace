import { execute, one } from "./db";
import { logAudit } from "./guard";
import type { ActionOutcome } from "./social";

/**
 * Outbound webhook: connects the app to Zapier, Make, n8n or any custom URL
 * without a paid integration. The call is best-effort and never blocks a publish.
 */

const BLOCKED_HOST = /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|::1|\[::1\])/i;

function privateIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (!match) return false;
  const first = Number(match[1]);
  const second = Number(match[2]);
  if (first === 10 || first === 127 || first === 0) return true;
  if (first === 169 && second === 254) return true;
  if (first === 172 && second >= 16 && second <= 31) return true;
  if (first === 192 && second === 168) return true;
  return false;
}

export function normalizeWebhook(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== "80" && url.port !== "443") return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".")) return null;
  if (BLOCKED_HOST.test(host) || privateIpv4(host)) return null;
  return url.toString().slice(0, 500);
}

export function savedWebhook(accountId: string): string | null {
  const row = one<{ webhook_url: string }>(
    "SELECT webhook_url FROM integration_settings WHERE account_id = ?",
    [accountId],
  );
  return row?.webhook_url ?? null;
}

export function saveWebhook(accountId: string, actor: string, value: string): ActionOutcome {
  const url = normalizeWebhook(value);
  if (!url) {
    return {
      ok: false,
      error: "Use a public http(s) URL with no credentials and no private address.",
    };
  }
  execute(
    `INSERT INTO integration_settings (account_id, webhook_url, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(account_id) DO UPDATE SET webhook_url = excluded.webhook_url, updated_at = excluded.updated_at`,
    [accountId, url, new Date().toISOString()],
  );
  logAudit(accountId, null, "Saved an outbound webhook", actor, "updated", null);
  return { ok: true, message: "Webhook saved. Published posts will be sent there." };
}

export function removeWebhook(accountId: string, actor: string): ActionOutcome {
  execute("DELETE FROM integration_settings WHERE account_id = ?", [accountId]);
  logAudit(accountId, null, "Removed the outbound webhook", actor, "updated", null);
  return { ok: true, message: "Webhook removed." };
}

/** Fire and forget: a slow or broken endpoint must never fail a publish. */
export async function fireWebhook(
  accountId: string,
  event: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const url = savedWebhook(accountId);
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "MarketingAI/1.0 (webhook)",
        "X-Marketing-AI-Event": event,
      },
      body: JSON.stringify({ event, at: new Date().toISOString(), ...payload }),
      signal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    console.warn(
      "Outbound webhook failed:",
      error instanceof Error ? error.message : "network error",
    );
  }
}
