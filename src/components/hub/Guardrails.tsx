"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  CreditCard,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import type { Bootstrap, Mutate } from "@/lib/types";
import { AppBadge, Meter, Panel, SectionHead } from "./ui";

type Props = {
  data: Bootstrap;
  mutate: Mutate;
};

const AUDIT_TONE: Record<string, string> = {
  approved: "bg-emerald-400/10 text-emerald-200",
  held: "bg-amber-400/10 text-amber-200",
  auto: "bg-sky-400/10 text-sky-200",
  paused: "bg-amber-400/10 text-amber-200",
  sent: "bg-emerald-400/10 text-emerald-200",
  failed: "bg-rose-400/10 text-rose-200",
  updated: "bg-white/[0.06] text-[#c7dbd1]",
};

export function Guardrails({ data, mutate }: Props) {
  const [threshold, setThreshold] = useState(data.guardrails.threshold);
  const [busy, setBusy] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState<string | null>(null);

  const used = data.analytics.creditsUsed;
  const cap = data.analytics.creditsCap;
  const pct = Math.min(100, Math.round((used / Math.max(1, cap)) * 100));
  const remaining = Math.max(0, cap - used);
  const weekly = data.analytics.series.credits.reduce((sum, value) => sum + value, 0);
  const projected = Math.round(used + (weekly / 7) * data.analytics.resetInDays);
  const atThreshold = data.guardrails.pauseEnabled && pct >= data.guardrails.threshold;

  async function copy(value: string, key: string) {
    await navigator.clipboard.writeText(value);
    setCopied(key);
    window.setTimeout(() => setCopied(null), 1800);
  }

  async function saveBudget() {
    setBusy("budget");
    await mutate({
      type: "guardrails",
      threshold,
      pauseEnabled: data.guardrails.pauseEnabled,
    });
    setBusy(null);
  }

  async function togglePause() {
    setBusy("pause");
    await mutate({
      type: "guardrails",
      pauseEnabled: !data.guardrails.pauseEnabled,
      threshold,
    });
    setBusy(null);
  }

  async function toggleRule(id: string, enabled: boolean) {
    setBusy(`rule-${id}`);
    await mutate({
      type: "guardrails",
      rules: data.rules.map((rule) => ({
        id: rule.id,
        enabled: rule.id === id ? !enabled : rule.enabled,
      })),
    });
    setBusy(null);
  }

  async function toggleCap(workspaceId: string, enabled: boolean) {
    setBusy(`cap-${workspaceId}`);
    await mutate({
      type: "guardrails",
      caps: data.guardrails.caps.map((entry) => ({
        workspaceId: entry.workspaceId,
        enabled: entry.workspaceId === workspaceId ? !enabled : entry.enabled,
      })),
    });
    setBusy(null);
  }

  async function rotate(workspaceId: string) {
    if (!window.confirm("Rotate this API key? The old key stops working immediately.")) return;
    setBusy(`rotate-${workspaceId}`);
    await mutate({ type: "rotate", workspaceId });
    setRevealed((prev) => ({ ...prev, [workspaceId]: true }));
    setBusy(null);
  }

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="Trust layer"
        title="Spend, claims and access."
        note="Budgets, checkout rules and review gates are enforced in the API, not the interface. Every mutation writes an audit entry."
        action={
          <a
            href="/api/usage/export"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white"
          >
            Export usage CSV
          </a>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Panel className="p-4">
          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#7d968b]">
            Credit budget
          </p>
          <p className="mt-2 text-2xl font-semibold text-white">
            {used.toLocaleString()}
            <span className="ml-1 text-xs font-normal text-[#5f7a6d]">
              / {cap.toLocaleString()}
            </span>
          </p>
          <Meter value={pct} className="mt-2.5" />
          <p className="mt-2 text-[10px] text-[#7d968b]">
            {remaining.toLocaleString()} remaining · resets in {data.analytics.resetInDays} days
          </p>
        </Panel>
        <Panel className="p-4">
          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#7d968b]">
            Projected by reset
          </p>
          <p className="mt-2 text-2xl font-semibold text-white">{projected.toLocaleString()}</p>
          <p className="mt-1 text-[10px] leading-4 text-[#7d968b]">
            Based on the last seven days of recorded spend.
          </p>
          <span
            className={`mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-medium ${
              projected > cap
                ? "bg-amber-400/10 text-amber-200"
                : "bg-emerald-400/10 text-emerald-200"
            }`}
          >
            {projected > cap ? "Over budget at this pace" : "Inside budget at this pace"}
          </span>
        </Panel>
        <Panel className={`p-4 ${atThreshold ? "border-amber-300/30 bg-amber-400/[0.04]" : ""}`}>
          <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#7d968b]">
            Agent pause
          </p>
          <p className="mt-2 flex items-center gap-2 text-2xl font-semibold text-white">
            {data.guardrails.pauseEnabled ? "Armed" : "Off"}
            <span
              className={`h-2 w-2 rounded-full ${
                atThreshold ? "bg-amber-300" : data.guardrails.pauseEnabled ? "bg-emerald-300" : "bg-[#5f7a6d]"
              }`}
            />
          </p>
          <p className="mt-1 text-[10px] leading-4 text-[#7d968b]">
            {atThreshold
              ? `Paused now at ${pct}% · threshold ${data.guardrails.threshold}%`
              : `Pauses new work at ${data.guardrails.threshold}% of the budget.`}
          </p>
          <button
            type="button"
            disabled={busy === "pause"}
            onClick={() => void togglePause()}
            className="mt-2.5 w-full rounded-lg border border-white/10 px-2.5 py-1.5 text-[10px] font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white disabled:opacity-50"
          >
            {data.guardrails.pauseEnabled ? "Disable auto-pause" : "Enable auto-pause"}
          </button>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel className="overflow-hidden">
          <div className="border-b border-white/[0.06] px-4 py-3">
            <h2 className="text-sm font-semibold text-white">Budget by workspace</h2>
            <p className="text-[11px] text-[#7d968b]">
              A cap stops one app from consuming the shared credit pool.
            </p>
          </div>
          <div className="space-y-3 p-4">
            {data.guardrails.caps.map((entry) => {
              const workspace = data.workspaces.find((item) => item.id === entry.workspaceId);
              const percent = Math.min(100, Math.round((entry.used / Math.max(1, entry.cap)) * 100));
              return (
                <div key={entry.workspaceId} className="flex items-center gap-3">
                  <span className="w-24 shrink-0 truncate text-[11px] text-[#c7dbd1]">
                    {workspace?.name ?? entry.workspaceId}
                  </span>
                  <div className="min-w-0 flex-1">
                    <Meter value={percent} />
                    <p className="mt-1 font-mono text-[9px] text-[#5f7a6d]">
                      {entry.used} / {entry.cap} credits
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleCap(entry.workspaceId, entry.enabled)}
                    disabled={busy === `cap-${entry.workspaceId}`}
                    aria-label={`${entry.enabled ? "Disable" : "Enable"} cap for ${workspace?.name ?? entry.workspaceId}`}
                    className={`relative h-5 w-9 shrink-0 rounded-full transition ${
                      entry.enabled ? "bg-emerald-300" : "bg-white/15"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-4 w-4 rounded-full bg-[#04110b] transition ${
                        entry.enabled ? "left-[18px]" : "left-0.5 bg-[#8fa79c]"
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Auto-pause threshold</h2>
              <p className="text-[11px] text-[#7d968b]">
                Server rejects new agent work once the used budget crosses this line.
              </p>
            </div>
            <span className="font-mono text-sm text-emerald-300">{threshold}%</span>
          </div>
          <div className="p-4">
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              value={threshold}
              onChange={(event) => setThreshold(Number(event.target.value))}
              className="hub-range w-full"
              aria-label="Auto-pause threshold"
            />
            <div className="mt-1 flex justify-between font-mono text-[9px] text-[#5f7a6d]">
              <span>20%</span>
              <span>60%</span>
              <span>100%</span>
            </div>
            <div className="mt-3 flex items-center justify-between rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
              <span className="text-[10px] text-[#8fa79c]">Current spend</span>
              <span className="font-mono text-[11px] text-[#d7e8df]">
                {pct}% · {used.toLocaleString()} credits
              </span>
            </div>
            <button
              type="button"
              onClick={() => void saveBudget()}
              disabled={busy === "budget" || threshold === data.guardrails.threshold}
              className="mt-3 w-full rounded-lg bg-emerald-300 px-3 py-2 text-[11px] font-semibold text-[#04110b] transition hover:bg-emerald-200 disabled:cursor-default disabled:opacity-50"
            >
              {busy === "budget" ? "Saving…" : "Save threshold"}
            </button>
            <p className="mt-3 flex items-start gap-1.5 border-t border-white/[0.06] pt-3 text-[10px] leading-4 text-[#7d968b]">
              <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0 text-emerald-300" />
              Credit spends happen inside a transaction. A rejected spend leaves no partial draft,
              enrollment or send behind.
            </p>
          </div>
        </Panel>
      </div>

      <Panel className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Deterministic rules</h2>
            <p className="text-[11px] text-[#7d968b]">
              These run before any model call. Toggles persist per account.
            </p>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#5f7a6d]">
            {data.rules.filter((rule) => rule.enabled).length} / {data.rules.length} on
          </span>
        </div>
        <ul className="divide-y divide-white/[0.05]">
          {data.rules.map((rule) => (
            <li key={rule.id} className="flex items-center gap-3 px-4 py-3">
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg border ${
                  rule.enabled
                    ? "border-emerald-300/25 bg-emerald-400/[0.07] text-emerald-300"
                    : "border-white/10 bg-white/[0.03] text-[#5f7a6d]"
                }`}
              >
                {rule.enabled ? <ShieldCheck className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[12px] font-medium text-white">{rule.name}</p>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-wider ${
                      rule.tone === "watch"
                        ? "bg-amber-400/10 text-amber-200"
                        : "bg-emerald-400/10 text-emerald-200"
                    }`}
                  >
                    {rule.tone === "watch" ? "watch" : "ok"}
                  </span>
                </div>
                <p className="text-[10px] leading-4 text-[#7d968b]">{rule.detail}</p>
              </div>
              <span className="hidden font-mono text-[9px] text-[#5f7a6d] sm:block">{rule.last}</span>
              <button
                type="button"
                role="switch"
                aria-checked={rule.enabled}
                aria-label={`${rule.name} ${rule.enabled ? "on" : "off"}`}
                onClick={() => void toggleRule(rule.id, rule.enabled)}
                disabled={busy === `rule-${rule.id}`}
                className={`relative h-5 w-9 shrink-0 rounded-full transition ${
                  rule.enabled ? "bg-emerald-300" : "bg-white/15"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-4 w-4 rounded-full transition ${
                    rule.enabled ? "left-[18px] bg-[#04110b]" : "left-0.5 bg-[#8fa79c]"
                  }`}
                />
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Workspace API</h2>
              <p className="text-[11px] text-[#7d968b]">
                Post signals with an API key. CORS is open; the key scopes every write.
              </p>
            </div>
            <span className="rounded-full border border-emerald-300/20 bg-emerald-400/[0.06] px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-emerald-200">
              live
            </span>
          </div>
          <div className="space-y-3 p-4">
            <div>
              <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                Inbound endpoint
              </p>
              <div className="mt-1 flex items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2">
                <code className="min-w-0 flex-1 truncate text-[10px] text-[#c7dbd1]">
                  POST {data.delivery.webhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void copy(data.delivery.webhookUrl, "webhook")}
                  className="text-[#6f8a7e] transition hover:text-emerald-300"
                  aria-label="Copy inbound endpoint"
                >
                  {copied === "webhook" ? (
                    <Check className="h-3 w-3 text-emerald-300" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              </div>
              <p className="mt-1.5 text-[10px] leading-4 text-[#7d968b]">
                Header <code className="text-[#a9c2b5]">Authorization: Bearer &lt;workspace key&gt;</code>{" "}
                · body{" "}
                <code className="text-[#a9c2b5]">
                  {"{ email, type, label?, value?, name?, company? }"}
                </code>
              </p>
            </div>
            <div className="space-y-2 border-t border-white/[0.06] pt-3">
              {data.workspaces.map((workspace) => {
                const key = workspace.apiKey ?? "";
                const shown = revealed[workspace.id];
                return (
                  <div key={workspace.id} className="rounded-lg border border-white/[0.06] p-2.5">
                    <div className="flex items-center gap-2">
                      <AppBadge app={workspace.id} />
                      <span className="ml-auto font-mono text-[9px] text-[#5f7a6d]">
                        {key ? "sk_live" : "not provisioned"}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      <code className="min-w-0 flex-1 truncate rounded border border-white/[0.06] bg-black/20 px-2 py-1 text-[10px] text-[#a9c2b5]">
                        {key ? (shown ? key : `${key.slice(0, 8)}••••••••${key.slice(-4)}`) : "—"}
                      </code>
                      <button
                        type="button"
                        onClick={() => setRevealed((prev) => ({ ...prev, [workspace.id]: !shown }))}
                        className="rounded border border-white/10 px-1.5 py-1 text-[9px] text-[#8fa79c] transition hover:text-white"
                      >
                        {shown ? "Hide" : "Show"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void copy(key, workspace.id)}
                        disabled={!key}
                        className="rounded border border-white/10 p-1 text-[#8fa79c] transition hover:text-emerald-300 disabled:opacity-40"
                        aria-label={`Copy key for ${workspace.name}`}
                      >
                        {copied === workspace.id ? (
                          <Check className="h-3 w-3 text-emerald-300" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void rotate(workspace.id)}
                        disabled={busy === `rotate-${workspace.id}`}
                        className="rounded border border-white/10 p-1 text-[#8fa79c] transition hover:text-amber-300 disabled:opacity-40"
                        aria-label={`Rotate key for ${workspace.name}`}
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${busy === `rotate-${workspace.id}` ? "animate-spin" : ""}`}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Panel>

        <Panel className="overflow-hidden">
          <div className="border-b border-white/[0.06] px-4 py-3">
            <h2 className="text-sm font-semibold text-white">Delivery</h2>
            <p className="text-[11px] text-[#7d968b]">
              Adaptors are chosen on the server; the UI never sees a provider key.
            </p>
          </div>
          <div className="space-y-3 p-4">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5">
                <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                  AI drafting
                </p>
                <p className="mt-1 text-[11px] text-[#d7e8df]">{data.delivery.aiProvider}</p>
                <span
                  className={`mt-1 inline-flex items-center gap-1 text-[9px] ${
                    data.delivery.aiConfigured ? "text-emerald-300" : "text-amber-300"
                  }`}
                >
                  <span className="h-1 w-1 rounded-full bg-current" />
                  {data.delivery.aiConfigured ? "key configured" : "local fallback"}
                </span>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5">
                <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                  Email delivery
                </p>
                <p className="mt-1 text-[11px] text-[#d7e8df]">{data.delivery.emailProvider}</p>
                <span
                  className={`mt-1 inline-flex items-center gap-1 text-[9px] ${
                    data.delivery.emailConfigured ? "text-emerald-300" : "text-amber-300"
                  }`}
                >
                  <span className="h-1 w-1 rounded-full bg-current" />
                  {data.delivery.emailConfigured ? "key configured" : "captured locally"}
                </span>
              </div>
            </div>
            <p className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-[10px] leading-4 text-[#7d968b]">
              Add <code className="text-[#a9c2b5]">GROQ_API_KEY</code> for free drafting, or{" "}
              <code className="text-[#a9c2b5]">BREVO_API_KEY</code> plus a verified{" "}
              <code className="text-[#a9c2b5]">EMAIL_FROM</code> for real delivery. The older{" "}
              <code className="text-[#a9c2b5]">AI_API_KEY</code> and{" "}
              <code className="text-[#a9c2b5]">EMAIL_API_KEY</code> fallbacks still work. Without a
              provider, drafts stay local and sends land in the outbox below.
            </p>
            <div>
              <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                Recent outbox
              </p>
              <ul className="mt-1.5 divide-y divide-white/[0.05]">
                {data.messages.slice(0, 5).map((message) => (
                  <li key={message.id} className="flex items-center gap-2 py-2">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        message.status === "sent"
                          ? "bg-emerald-300"
                          : message.status === "simulated"
                            ? "bg-sky-300"
                            : "bg-amber-300"
                      }`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[10px] text-[#d7e8df]">
                        {message.subject || "(no subject)"}
                      </span>
                      <span className="block font-mono text-[8px] uppercase tracking-wider text-[#5f7a6d]">
                        {message.contactName} · {message.channel} · {message.provider}
                      </span>
                    </span>
                    <span className="font-mono text-[9px] text-[#5f7a6d]">{message.status}</span>
                  </li>
                ))}
                {data.messages.length === 0 ? (
                  <li className="py-3 text-[10px] text-[#5f7a6d]">No messages recorded yet.</li>
                ) : null}
              </ul>
            </div>
          </div>
        </Panel>
      </div>

      <Panel className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Audit trail</h2>
            <p className="text-[11px] text-[#7d968b]">
              Every approval, send, pause and credit spend is durable.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
            <CreditCard className="h-3 w-3" /> account scoped
          </span>
        </div>
        <div className="hub-scroll overflow-x-auto">
          <table className="hub-table w-full min-w-[640px] text-left">
            <thead>
              <tr className="border-b border-white/[0.06] font-mono text-[9px] uppercase tracking-[0.14em] text-[#5f7a6d]">
                <th className="px-4 py-2.5 font-medium">Action</th>
                <th className="px-3 py-2.5 font-medium">Actor</th>
                <th className="px-3 py-2.5 font-medium">State</th>
                <th className="px-3 py-2.5 font-medium">When</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {data.audit.slice(0, 12).map((entry) => (
                <tr key={entry.id}>
                  <td className="max-w-[420px] px-4 py-2.5">
                    <p className="truncate text-[11px] text-[#d7e8df]">{entry.action}</p>
                  </td>
                  <td className="px-3 py-2.5 text-[10px] text-[#8fa79c]">{entry.who}</td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[9px] font-medium ${
                        AUDIT_TONE[entry.state] ?? AUDIT_TONE.updated
                      }`}
                    >
                      {entry.state}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[9px] text-[#5f7a6d]">
                    {entry.when}
                  </td>
                </tr>
              ))}
              {data.audit.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-[11px] text-[#7d968b]">
                    No audit entries yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
