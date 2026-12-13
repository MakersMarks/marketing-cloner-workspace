"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import type { Bootstrap, Mutate } from "@/lib/types";
import { AppBadge, Panel, SectionHead } from "./ui";
import { Team } from "./Team";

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
  const [busy, setBusy] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(value: string, key: string) {
    await navigator.clipboard.writeText(value);
    setCopied(key);
    window.setTimeout(() => setCopied(null), 1800);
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
        title="Claims, rules and access."
        note="Checkout rules and review gates are enforced in the API, not the interface. Every mutation writes an audit entry."
        action={
          <a
            href="/api/usage/export"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white"
          >
            Export usage CSV
          </a>
        }
      />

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
              Every approval and send is durable.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
            <ShieldCheck className="h-3 w-3" /> account scoped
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

      <Team />
    </div>
  );
}
