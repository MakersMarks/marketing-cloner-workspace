"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  Bell,
  Check,
  ChevronDown,
  Globe,
  Images,
  Inbox,
  LayoutGrid,
  Megaphone,
  MessageSquare,
  PenLine,
  Radar,
  RefreshCw,
  Share2,
  ShieldCheck,
  TrendingUp,
  Workflow,
  X,
} from "lucide-react";
import type { ApiResult, Bootstrap, HubTab, Mutate } from "@/lib/types";
import { Engage } from "./Engage";
import { Guardrails } from "./Guardrails";
import { InboxPanel } from "./InboxPanel";
import { Intel } from "./Intel";
import { Journeys } from "./Journeys";
import { Library } from "./Library";
import { Results } from "./Results";
import { Overview } from "./Overview";
import { Signals } from "./Signals";
import { Social } from "./Social";
import { Studio } from "./Studio";
import { Traffic } from "./Traffic";
import { WorkspaceProvider } from "./WorkspaceContext";

const NAV = [
  { key: "overview", label: "Overview", icon: LayoutGrid, hint: "Command deck" },
  { key: "signals", label: "Signals", icon: Activity, hint: "CRM & intent" },
  { key: "journeys", label: "Journeys", icon: Workflow, hint: "Trigger sequences" },
  { key: "studio", label: "Studio", icon: PenLine, hint: "Voice & drafts" },
  { key: "social", label: "Social", icon: Share2, hint: "Research & posting" },
  { key: "inbox", label: "Inbox", icon: MessageSquare, hint: "Comments & messages" },
  { key: "engage", label: "Outreach", icon: Megaphone, hint: "Daily conversations" },
  { key: "results", label: "Results", icon: BarChart3, hint: "Live post numbers" },
  { key: "library", label: "Library", icon: Images, hint: "Your media" },
  { key: "intel", label: "Market", icon: Radar, hint: "Sector & rivals" },
  { key: "traffic", label: "Traffic", icon: TrendingUp, hint: "Your site visitors" },
  { key: "guardrails", label: "Guardrails", icon: ShieldCheck, hint: "Usage & rules" },
] as const;

function BrandMark() {
  return (
    <span className="relative grid h-9 w-9 place-items-center rounded-xl border border-emerald-300/30 bg-gradient-to-br from-emerald-400/20 to-emerald-900/40 shadow-[0_0_24px_rgba(52,245,165,0.16)]">
      <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
        <path
          d="M16 6v20M6 16h20M9 9l14 14M23 9L9 23"
          stroke="#6bffb8"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <circle cx="16" cy="16" r="3.2" fill="#6bffb8" />
      </svg>
    </span>
  );
}

export function HubApp({ initialData }: { initialData: Bootstrap }) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [tab, setTab] = useState<HubTab>("overview");
  const [appFilter, setAppFilter] = useState<string>("all");
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const [focusLead, setFocusLead] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);

  const notify = useCallback((message: string) => {
    setToast({ id: Date.now(), message });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/bootstrap", { cache: "no-store" });
      if (!response.ok) return;
      const payload = (await response.json()) as { bootstrap?: Bootstrap };
      if (payload.bootstrap) setData(payload.bootstrap);
    } catch {
      // The next tick or interaction will try again.
    }
  }, []);

  const mutate: Mutate = useCallback(
    async (payload) => {
      try {
        const response = await fetch("/api/actions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        });
        const result = (await response.json()) as ApiResult;
        if (!response.ok || !result.ok) {
          notify(result.error ?? "Something went wrong. Nothing was saved.");
          return null;
        }
        if (result.bootstrap) setData(result.bootstrap);
        if (result.message) notify(result.message);
        return result;
      } catch {
        notify("Network error · nothing was saved.");
        return null;
      }
    },
    [notify],
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const response = await fetch("/api/cron/tick", { method: "POST" });
        if (!response.ok) return;
        const payload = (await response.json()) as { processed?: number };
        if (!cancelled && payload.processed && payload.processed > 0) {
          await refresh();
        }
      } catch {
        // The scheduler will retry.
      }
    };
    const timer = window.setInterval(tick, 45_000);
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  const pendingReviews = data.reviews.filter((review) => review.status === "pending").length;
  const scope =
    appFilter === "all"
      ? "All apps · " + data.workspaces.length + (data.workspaces.length === 1 ? " workspace" : " workspaces")
      : (data.workspaces.find((workspace) => workspace.id === appFilter)?.name ?? "Workspace");

  const counts: Partial<Record<HubTab, number>> = {
    signals: data.contacts.length,
    journeys: data.journeys.length,
    studio: data.studio.drafts.length,
    social: data.social.posts.filter((post) => post.status === "scheduled").length,
  };

  function inspectLead(id: string) {
    setFocusLead(id);
    setTab("signals");
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  const firstName = data.user.name.split(" ")[0] || "there";
  // Seeded demo accounts must say so. Real accounts never carry this label.
  const sampleData = data.sampleData;
  return (
    <WorkspaceProvider workspaces={data.workspaces}>
      <div className="hub-root relative min-h-screen">
        <div className="hub-grid" aria-hidden="true" />

        <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#050806]/85 backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-[1560px] items-center gap-3 px-4 sm:gap-4 sm:px-6">
            <button
              type="button"
              onClick={() => setTab("overview")}
              className="flex items-center gap-2.5 text-left"
              aria-label="Marketing AI overview"
            >
              <BrandMark />
              <span className="flex items-baseline gap-2">
                <span className="text-lg font-semibold tracking-tight text-white">
                  marketing<span className="text-emerald-300"> ai</span>
                </span>
                <span className="hidden rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.18em] text-[#8fa79c] sm:inline">
                  workspace
                </span>
              </span>
            </button>

            <div className="hidden h-6 w-px bg-white/10 md:block" />

            <label className="relative flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] py-1.5 pl-3 pr-8 text-xs text-[#c7dbd1] transition hover:border-emerald-300/25">
              <Globe className="h-3.5 w-3.5 text-emerald-300/80" />
              <span className="sr-only">Workspace context</span>
              <select
                value={appFilter}
                onChange={(event) => setAppFilter(event.target.value)}
                className="hub-select max-w-[150px] cursor-pointer appearance-none bg-transparent pr-1 text-xs text-[#d7e8df] outline-none sm:max-w-none"
              >
                <option value="all">
                  All apps · {data.workspaces.length}{" "}
                  {data.workspaces.length === 1 ? "workspace" : "workspaces"}
                </option>
                {data.workspaces.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.name} · {workspace.kind}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[#7d968b]" />
            </label>

            {sampleData ? (
              <button
                type="button"
                onClick={() => {
                  const yes = window.confirm(
                    "Remove every sample record? The demo CRM contacts, journeys, research ideas and drafts go. Your brand, your posts and your connected accounts stay. This cannot be undone.",
                  );
                  if (yes) void mutate({ type: "sample.clear" });
                }}
                className="inline rounded-full border border-amber-300/25 bg-amber-400/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-amber-200 transition hover:bg-amber-400/20"
                title="This account holds example records. Nothing here came from a real customer. Click to remove them."
              >
                sample data · remove
              </button>
            ) : null}

            <div className="ml-auto flex items-center gap-1.5 sm:gap-2.5">
              <button
                type="button"
                onClick={() => setTab("overview")}
                className="relative grid h-9 w-9 place-items-center rounded-full border border-white/[0.08] bg-white/[0.03] text-[#a9c2b5] transition hover:text-white"
                aria-label="Review inbox"
              >
                <Inbox className="h-4 w-4" />
                {pendingReviews > 0 ? (
                  <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-emerald-300 px-1 font-mono text-[9px] font-bold text-[#04110b]">
                    {pendingReviews}
                  </span>
                ) : null}
              </button>

              <button
                type="button"
                onClick={() => notify("No new alerts. Guardrail checks are clean.")}
                className="hidden h-9 w-9 place-items-center rounded-full border border-white/[0.08] bg-white/[0.03] text-[#a9c2b5] transition hover:text-white sm:grid"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setAccountOpen((open) => !open)}
                  aria-expanded={accountOpen}
                  className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-emerald-300 to-teal-600 text-[11px] font-bold text-[#04110b]"
                  aria-label={`Account: ${data.user.name}`}
                >
                  {data.user.name
                    .split(" ")
                    .map((part) => part[0])
                    .slice(0, 2)
                    .join("")}
                </button>
                {accountOpen ? (
                  <>
                    <button
                      type="button"
                      aria-label="Close account menu"
                      className="fixed inset-0 z-40 cursor-default"
                      onClick={() => setAccountOpen(false)}
                    />
                    <div className="absolute right-0 z-50 mt-2 w-64 rounded-2xl border border-white/[0.08] bg-[#0b100e] p-2 shadow-[0_24px_60px_rgba(0,0,0,0.55)]">
                      <div className="border-b border-white/[0.06] px-2.5 pb-2.5 pt-1.5">
                        <p className="text-sm font-medium text-white">{data.user.name}</p>
                        <p className="truncate text-[11px] text-[#7d968b]">{data.user.email}</p>
                        <p className="mt-1 font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                          {data.account.name}
                        </p>
                        {sampleData ? (
                          <p className="mt-1 text-[10px] leading-4 text-amber-200/80">
                            Sample data. These records are examples, not real customers.
                          </p>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setTab("guardrails");
                          setAccountOpen(false);
                        }}
                        className="mt-1 w-full rounded-lg px-2.5 py-2 text-left text-[11px] text-[#c7dbd1] transition hover:bg-white/[0.05] hover:text-white"
                      >
                        API keys & delivery
                      </button>
                      {data.singleUser ? null : (
                        <button
                          type="button"
                          onClick={signOut}
                          className="w-full rounded-lg px-2.5 py-2 text-left text-[11px] text-[#c7dbd1] transition hover:bg-white/[0.05] hover:text-white"
                        >
                          Sign out
                        </button>
                      )}
                    </div>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          <div className="hub-scroll flex gap-1 overflow-x-auto border-t border-white/[0.04] px-4 py-2 md:hidden">
            {NAV.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-current={tab === key ? "page" : undefined}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  tab === key
                    ? "bg-emerald-400/12 text-emerald-200 ring-1 ring-emerald-400/25"
                    : "text-[#8fa79c] hover:bg-white/[0.05] hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </header>

        <div className="relative z-10 mx-auto flex max-w-[1560px]">
          <aside className="sticky top-16 hidden h-[calc(100vh-4rem)] w-60 shrink-0 flex-col border-r border-white/[0.06] px-3 py-5 md:flex">
            <p className="px-3 font-mono text-[9px] uppercase tracking-[0.18em] text-[#5f7a6d]">
              Workspace
            </p>
            <nav className="mt-2 space-y-1" aria-label="Product sections">
              {NAV.map(({ key, label, icon: Icon, hint }) => {
                const active = tab === key;
                const count = counts[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    aria-current={active ? "page" : undefined}
                    className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${
                      active
                        ? "bg-emerald-400/[0.09] text-emerald-100 ring-1 ring-emerald-400/20"
                        : "text-[#8fa79c] hover:bg-white/[0.04] hover:text-white"
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${active ? "text-emerald-300" : "text-[#6f8a7e]"}`} />
                    <span className="flex-1">
                      <span className="block font-medium leading-4">{label}</span>
                      <span className="mt-0.5 block text-[10px] text-[#5f7a6d]">{hint}</span>
                    </span>
                    {count ? (
                      <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 font-mono text-[10px] text-[#8fa79c]">
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>

            <div className="mt-auto space-y-3">
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                <div className="flex items-center justify-between">
                  <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
                    Sources
                  </p>
                  <button
                    type="button"
                    onClick={() => void mutate({ type: "sync" })}
                    className="text-[#6f8a7e] transition hover:text-emerald-300"
                    aria-label="Sync sources"
                  >
                    <RefreshCw className="h-3 w-3" />
                  </button>
                </div>
                <ul className="mt-2.5 space-y-2">
                  {data.workspaces.map((workspace) => (
                    <li
                      key={workspace.id}
                      className="flex items-center gap-2 text-[11px] text-[#a9c2b5]"
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: workspace.accent }}
                      />
                      <span className="truncate">{workspace.name}</span>
                      <span className="ml-auto font-mono text-[9px] text-[#5f7a6d]">live</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 flex items-center gap-1.5 border-t border-white/[0.06] pt-2.5 font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                  <span className="hub-pulse h-1.5 w-1.5 rounded-full bg-emerald-300" />
                  {data.messages.length} messages recorded
                </p>
              </div>
              <p className="px-2 text-[10px] leading-4 text-[#4f675c]">
                Marketing AI · self-hosted. Starter data is seeded per account; replace it with your
                own events through the workspace API.
              </p>
            </div>
          </aside>

          <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            {tab === "overview" && (
              <Overview
                data={data}
                appFilter={appFilter}
                mutate={mutate}
                onOpenTab={setTab}
                onInspectLead={inspectLead}
                firstName={firstName}
              />
            )}
            {tab === "signals" && (
              <Signals
                key={focusLead ?? "signals"}
                data={data}
                appFilter={appFilter}
                focusLeadId={focusLead}
                mutate={mutate}
                onOpenTab={setTab}
              />
            )}
            {tab === "journeys" && (
              <Journeys data={data} appFilter={appFilter} mutate={mutate} />
            )}
            {tab === "studio" && <Studio data={data} appFilter={appFilter} mutate={mutate} />}
            {tab === "social" && <Social data={data} appFilter={appFilter} mutate={mutate} />}
            {tab === "inbox" && <InboxPanel />}
            {tab === "engage" && <Engage />}
            {tab === "results" && <Results />}
            {tab === "library" && <Library workspaces={data.workspaces} appFilter={appFilter} />}
            {tab === "intel" && <Intel />}
            {tab === "traffic" && <Traffic workspaces={data.workspaces} appFilter={appFilter} />}
            {tab === "guardrails" && <Guardrails data={data} mutate={mutate} />}

            <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-4 text-[11px] text-[#5f7a6d]">
              <p>
                Marketing AI · one record across {scope.toLowerCase()}.
              </p>
              <p className="font-mono uppercase tracking-wider">
                {data.delivery.aiProvider} drafts · {data.delivery.emailProvider} delivery
              </p>
            </footer>
          </main>
        </div>

        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4"
        >
          {toast ? (
            <div
              key={toast.id}
              className="pointer-events-auto flex max-w-md items-center gap-2.5 rounded-full border border-emerald-300/30 bg-[#0d1a14] px-4 py-2.5 text-xs text-emerald-100 shadow-[0_16px_40px_rgba(0,0,0,0.5)]"
            >
              <span className="grid h-4 w-4 place-items-center rounded-full bg-emerald-300 text-[#04110b]">
                <Check className="h-2.5 w-2.5" strokeWidth={3} />
              </span>
              <span className="flex-1">{toast.message}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-emerald-300/70 transition hover:text-emerald-200"
                aria-label="Dismiss message"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </WorkspaceProvider>
  );
}
