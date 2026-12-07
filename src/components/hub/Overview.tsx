"use client";

import { useState } from "react";
import {
  ArrowRight,
  Check,
  Clock,
  CreditCard,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { AgentTask, Bootstrap, HubTab, Mutate } from "@/lib/types";
import { AppBadge, Avatar, Meter, Panel, Sparkline } from "./ui";
import { useWorkspaces } from "./WorkspaceContext";

type Props = {
  data: Bootstrap;
  appFilter: string;
  mutate: Mutate;
  onOpenTab: (tab: HubTab) => void;
  onInspectLead: (id: string) => void;
  firstName: string;
};

function StatCard({
  label,
  value,
  note,
  values,
}: {
  label: string;
  value: string;
  note: string;
  values?: number[];
}) {
  return (
    <Panel className="p-4">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7d968b]">{label}</p>
      <p className="mt-3 text-3xl font-semibold tracking-tight text-white">{value}</p>
      <div className="mt-3 flex items-end justify-between gap-3">
        <p className="text-[11px] leading-4 text-[#7d968b]">{note}</p>
        {values ? <Sparkline values={values} className="h-7 w-20 shrink-0 text-emerald-300/70" /> : null}
      </div>
    </Panel>
  );
}

function TaskBadge({ task }: { task: AgentTask }) {
  const workspaces = useWorkspaces();
  if (task.workspaceId === "all") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-[#c7dbd1]">
        <span className="flex -space-x-1">
          {workspaces.map((workspace) => (
            <span
              key={workspace.id}
              className="h-1.5 w-1.5 rounded-full ring-1 ring-[#0b100e]"
              style={{ backgroundColor: workspace.accent }}
            />
          ))}
        </span>
        All apps
      </span>
    );
  }
  return <AppBadge app={task.workspaceId} />;
}

export function Overview({
  data,
  appFilter,
  mutate,
  onOpenTab,
  onInspectLead,
  firstName,
}: Props) {
  const [syncing, setSyncing] = useState(false);
  const [running, setRunning] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);

  const scopedContacts =
    appFilter === "all"
      ? data.contacts
      : data.contacts.filter((contact) => contact.workspaceId === appFilter);
  const hotLeads = [...scopedContacts].sort((a, b) => b.intent - a.intent).slice(0, 4);
  const tasks = data.tasks.filter(
    (task) => appFilter === "all" || task.workspaceId === appFilter || task.workspaceId === "all",
  );
  const pendingReviews = data.reviews.filter((review) => review.status === "pending").slice(0, 3);
  const scopeLabel =
    appFilter === "all"
      ? "all three workspaces"
      : (data.workspaces.find((workspace) => workspace.id === appFilter)?.name ?? "this workspace");
  const creditPct = Math.round(
    (data.analytics.creditsUsed / Math.max(1, data.analytics.creditsCap)) * 100,
  );
  const warnDrafts = data.studio.drafts.filter((draft) =>
    draft.checks.some((check) => check.state === "warn"),
  ).length;

  async function sync() {
    setSyncing(true);
    await mutate({ type: "sync" });
    setSyncing(false);
  }

  async function runTask(task: AgentTask) {
    setRunning(task.id);
    await mutate({ type: "agent", taskId: task.id });
    setRunning(null);
  }

  async function decide(reviewId: string, decision: "approved" | "changes") {
    setDeciding(reviewId);
    await mutate({ type: "review", reviewId, decision });
    setDeciding(null);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-emerald-300/80">
            Command deck
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Good morning, {firstName}.
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[#8fa79c]">
            One view across {scopeLabel}. {scopedContacts.length} records are live and{" "}
            {data.analytics.awaitingReview} items are waiting for a human.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/20 bg-emerald-400/[0.06] px-2.5 py-1.5 text-[11px] text-emerald-200">
            <span className="hub-pulse h-1.5 w-1.5 rounded-full bg-emerald-300" />
            Database connected
          </span>
          <button
            type="button"
            onClick={() => void sync()}
            className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white disabled:opacity-60"
            disabled={syncing}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing" : "Sync now"}
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Intent-qualified"
          value={String(data.analytics.qualified)}
          note={`Across ${scopedContacts.length} records · live intent scores`}
          values={data.analytics.series.intent}
        />
        <StatCard
          label="Journeys live"
          value={`${data.analytics.liveJourneys} / ${data.analytics.totalJourneys}`}
          note="Only live journeys accept new contacts"
        />
        <StatCard
          label="Awaiting review"
          value={String(data.analytics.awaitingReview)}
          note={`${pendingReviews.length} shown in the inbox`}
          values={data.analytics.series.reviews}
        />
        <StatCard
          label="Credits used"
          value={`${creditPct}%`}
          note={`${data.analytics.creditsUsed.toLocaleString()} of ${data.analytics.creditsCap.toLocaleString()} · resets in ${data.analytics.resetInDays} days`}
          values={data.analytics.series.credits}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <Panel className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Agent queue</h2>
              <p className="text-[11px] text-[#7d968b]">
                Tasks run server-side, spend credits and write an audit entry.
              </p>
            </div>
            <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
              {tasks.filter((task) => task.status === "ready").length} ready
            </span>
          </div>
          <ul className="divide-y divide-white/[0.05]">
            {tasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-start gap-3 px-4 py-3.5">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-emerald-300/20 bg-emerald-400/[0.07] text-emerald-300">
                  <Sparkles className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-white">{task.title}</p>
                    <TaskBadge task={task} />
                  </div>
                  <p className="mt-0.5 max-w-lg text-[11px] leading-4 text-[#8fa79c]">{task.detail}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-[#5f7a6d]">
                    <span>{task.agent}</span>
                    <span aria-hidden>·</span>
                    <span className="inline-flex items-center gap-1 text-[#8fa79c]">
                      <CreditCard className="h-3 w-3" />
                      {task.credits} credits
                    </span>
                    {task.review ? (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-400/10 px-1.5 py-0.5 text-amber-200">
                        <ShieldCheck className="h-2.5 w-2.5" />
                        review required
                      </span>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={task.status === "done" || running === task.id}
                  onClick={() => void runTask(task)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/20 disabled:cursor-default disabled:opacity-50"
                >
                  {task.status === "done" ? (
                    <>
                      <Check className="h-3 w-3" /> Done
                    </>
                  ) : running === task.id ? (
                    <>
                      <Clock className="h-3 w-3" /> Running
                    </>
                  ) : (
                    <>
                      Run <ArrowRight className="h-3 w-3" />
                    </>
                  )}
                </button>
              </li>
            ))}
            {tasks.length === 0 ? (
              <li className="px-4 py-6 text-center text-xs text-[#7d968b]">
                No agent tasks in this workspace.
              </li>
            ) : null}
          </ul>
        </Panel>

        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Unified pipeline</h2>
              <p className="text-[11px] text-[#7d968b]">Live counts from one contact table</p>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#5f7a6d]">
              {data.analytics.pipeline.length} stages
            </span>
          </div>
          <div className="space-y-3.5 px-4 py-4">
            {data.analytics.pipeline.map((stage) => {
              const max = Math.max(1, data.analytics.pipeline[0]?.count ?? 1);
              return (
                <div key={stage.label}>
                  <div className="mb-1.5 flex items-center justify-between text-[11px]">
                    <span className="text-[#c7dbd1]">{stage.label}</span>
                    <span className="font-mono text-[#8fa79c]">{stage.count.toLocaleString()}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/[0.05]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-300"
                      style={{ width: `${Math.max(3, (stage.count / max) * 100)}%` }}
                    />
                  </div>
                </div>
              );
            })}
            <p className="border-t border-white/[0.06] pt-3 text-[11px] leading-4 text-[#7d968b]">
              {data.workspaces.map((workspace) => workspace.name).join(", ")} share this pipeline.
              Contacts keep one record when they appear in more than one app.
            </p>
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Intent feed</h2>
              <p className="text-[11px] text-[#7d968b]">Highest-signal contacts right now</p>
            </div>
            <button
              type="button"
              onClick={() => onOpenTab("signals")}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300 transition hover:text-emerald-200"
            >
              Open signals <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <ul className="divide-y divide-white/[0.05]">
            {hotLeads.map((lead) => (
              <li key={lead.id}>
                <button
                  type="button"
                  onClick={() => onInspectLead(lead.id)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-emerald-400/[0.04]"
                >
                  <Avatar name={lead.name} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-white">{lead.name}</span>
                      <AppBadge app={lead.workspaceId} className="hidden sm:inline-flex" />
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-[#8fa79c]">
                      {lead.company} · {lead.signal}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block font-mono text-sm text-emerald-300">{lead.intent}</span>
                    <Meter value={lead.intent} className="mt-1 w-12" />
                  </span>
                </button>
              </li>
            ))}
            {hotLeads.length === 0 ? (
              <li className="px-4 py-6 text-center text-xs text-[#7d968b]">
                No signals in this workspace yet. Post an event to the workspace API.
              </li>
            ) : null}
          </ul>
        </Panel>

        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Review inbox</h2>
              <p className="text-[11px] text-[#7d968b]">
                Approvals here resume journeys and unlock drafts.
              </p>
            </div>
            <span className="rounded-full border border-amber-300/25 bg-amber-400/10 px-2 py-0.5 font-mono text-[10px] text-amber-200">
              {data.analytics.awaitingReview} waiting
            </span>
          </div>
          <ul className="divide-y divide-white/[0.05]">
            {pendingReviews.map((review) => (
              <li key={review.id} className="px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#a9c2b5]">
                    {review.kind}
                  </span>
                  <AppBadge app={review.workspaceId} />
                  <span className="ml-auto font-mono text-[10px] text-[#5f7a6d]">
                    {new Date(review.createdAt).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                </div>
                <p className="mt-1.5 text-sm font-medium text-white">{review.title}</p>
                <p className="text-[11px] text-[#7d968b]">{review.meta}</p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={deciding === review.id}
                    onClick={() => void decide(review.id, "approved")}
                    className="rounded-full bg-emerald-300 px-2.5 py-1 text-[10px] font-semibold text-[#04110b] transition hover:bg-emerald-200 disabled:opacity-50"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={deciding === review.id}
                    onClick={() => void decide(review.id, "changes")}
                    className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] font-medium text-[#c7dbd1] transition hover:border-amber-300/40 hover:text-amber-200 disabled:opacity-50"
                  >
                    Request changes
                  </button>
                </div>
              </li>
            ))}
            {pendingReviews.length === 0 ? (
              <li className="px-4 py-8 text-center">
                <span className="mx-auto grid h-9 w-9 place-items-center rounded-full bg-emerald-400/10 text-emerald-300">
                  <Check className="h-4 w-4" />
                </span>
                <p className="mt-2 text-sm text-[#c7dbd1]">Inbox zero.</p>
                <p className="text-[11px] text-[#7d968b]">Every AI output has a named approver.</p>
              </li>
            ) : null}
          </ul>
        </Panel>
      </div>

      <Panel className="flex flex-col gap-3 border-emerald-300/20 bg-emerald-400/[0.04] p-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-emerald-300/25 bg-emerald-400/10 text-emerald-300">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-medium text-emerald-100">Guardrails are enforced server-side.</p>
            <p className="max-w-2xl text-[11px] leading-4 text-[#8fa79c]">
              Agents pause at {data.guardrails.threshold}% of the credit budget. {warnDrafts} drafts
              have an open claim or phrasing check. Every send and approval lands in the audit trail.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onOpenTab("guardrails")}
          className="rounded-full border border-emerald-300/30 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/10 sm:ml-auto"
        >
          Open controls
        </button>
      </Panel>
    </div>
  );
}
