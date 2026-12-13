"use client";

import { useState } from "react";
import { ArrowRight, Check, ChevronRight, Search, Sparkles } from "lucide-react";
import type { Bootstrap, Contact, ContactStage, HubTab, Mutate } from "@/lib/types";
import { AppBadge, Avatar, Meter, Panel, SectionHead } from "./ui";

type Props = {
  data: Bootstrap;
  appFilter: string;
  focusLeadId: string | null;
  mutate: Mutate;
  onOpenTab: (tab: HubTab) => void;
};

const STAGES: ("All" | "New" | "Qualified" | "At risk")[] = ["All", "New", "Qualified", "At risk"];

const STAGE_TONE: Record<ContactStage, string> = {
  New: "bg-sky-400/10 text-sky-200",
  Qualified: "bg-emerald-400/10 text-emerald-200",
  "In journey": "bg-emerald-400/10 text-emerald-200",
  "At risk": "bg-amber-400/10 text-amber-200",
  Customer: "bg-white/10 text-white",
};

export function Signals({ data, appFilter, focusLeadId, mutate, onOpenTab }: Props) {
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<(typeof STAGES)[number]>("All");
  const [selectedId, setSelectedId] = useState<string | null>(focusLeadId ?? data.contacts[0]?.id ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [added, setAdded] = useState<Record<string, boolean>>({});

  const scoped = data.contacts.filter(
    (contact) => appFilter === "all" || contact.workspaceId === appFilter,
  );
  const searched = scoped.filter((contact) => {
    const haystack =
      `${contact.name} ${contact.company} ${contact.role} ${contact.signal} ${contact.email}`.toLowerCase();
    return haystack.includes(query.trim().toLowerCase());
  });
  const visible = stage === "All" ? searched : searched.filter((contact) => contact.stage === stage);
  const selected: Contact | null =
    visible.find((contact) => contact.id === selectedId) ?? visible[0] ?? null;

  const highIntent = scoped.filter((contact) => contact.intent >= 80).length;
  const missingEnrichment = scoped.filter((contact) => !contact.enriched).length;

  async function enrich(contact: Contact) {
    setBusy(`enrich-${contact.id}`);
    await mutate({ type: "enrich", contactId: contact.id });
    setBusy(null);
  }

  async function enroll(contact: Contact) {
    setBusy(`enroll-${contact.id}`);
    const result = await mutate({ type: "enroll", contactId: contact.id });
    if (result?.ok) setAdded((prev) => ({ ...prev, [contact.id]: true }));
    setBusy(null);
  }

  async function outreach(contact: Contact) {
    setBusy(`outreach-${contact.id}`);
    const result = await mutate({ type: "outreach", contactId: contact.id });
    setBusy(null);
    if (result?.ok) onOpenTab("studio");
  }

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="Signal layer"
        title="Every signal, one record."
        note="Buyer intent, enrichment and ownership are deduplicated across every workspace. Nothing here belongs to a single app."
        action={
          <button
            type="button"
            onClick={() => void mutate({ type: "sync" })}
            className="rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-400/20"
          >
            Sync sources
          </button>
        }
      />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#5f7a6d]">
        <span className="text-[#a9c2b5]">{scoped.length} records</span>
        <span>{highIntent} high intent</span>
        <span className={missingEnrichment > 0 ? "text-amber-200/90" : ""}>
          {missingEnrichment} need enrichment
        </span>
        <span>
          {data.workspaces.length} {data.workspaces.length === 1 ? "workspace" : "workspaces"} merged
        </span>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-3">
          <Panel className="overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-white/[0.06] p-3 sm:flex-row sm:items-center">
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2">
                <Search className="h-3.5 w-3.5 text-[#6f8a7e]" />
                <span className="sr-only">Search records</span>
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search name, company or signal"
                  className="w-full bg-transparent text-xs text-white outline-none placeholder:text-[#5f7a6d]"
                />
              </label>
              <div className="hub-scroll flex gap-1 overflow-x-auto">
                {STAGES.map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setStage(option)}
                    className={`shrink-0 rounded-full px-2.5 py-1.5 text-[11px] font-medium transition ${
                      stage === option
                        ? "bg-emerald-400/12 text-emerald-200 ring-1 ring-emerald-400/25"
                        : "text-[#8fa79c] hover:bg-white/[0.05] hover:text-white"
                    }`}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>

            <div className="hub-scroll overflow-x-auto">
              <table className="hub-table w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] font-mono text-[9px] uppercase tracking-[0.14em] text-[#5f7a6d]">
                    <th className="px-4 py-2.5 font-medium">Contact</th>
                    <th className="px-3 py-2.5 font-medium">Source</th>
                    <th className="px-3 py-2.5 font-medium">Latest signal</th>
                    <th className="px-3 py-2.5 font-medium">Intent</th>
                    <th className="px-3 py-2.5 font-medium">Stage</th>
                    <th className="px-3 py-2.5 font-medium">Record</th>
                    <th className="w-10 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {visible.map((contact) => (
                    <tr
                      key={contact.id}
                      onClick={() => setSelectedId(contact.id)}
                      aria-selected={selected?.id === contact.id}
                      className={selected?.id === contact.id ? "bg-emerald-400/[0.06]" : ""}
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <Avatar name={contact.name} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-white">{contact.name}</p>
                            <p className="truncate text-[10px] text-[#7d968b]">
                              {contact.role} · {contact.company}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <AppBadge app={contact.workspaceId} />
                      </td>
                      <td className="max-w-[240px] px-3 py-2.5">
                        <p className="truncate text-[11px] text-[#a9c2b5]">{contact.signal}</p>
                        <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                          {contact.firstSeen}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-white">{contact.intent}</span>
                          <Meter value={contact.intent} className="w-12" />
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${STAGE_TONE[contact.stage]}`}
                        >
                          {contact.stage}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {contact.enriched ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300">
                            <Check className="h-3 w-3" /> Matched
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busy === `enrich-${contact.id}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              void enrich(contact);
                            }}
                            className="inline-flex items-center gap-1 rounded-full border border-amber-300/25 bg-amber-400/10 px-2 py-0.5 text-[10px] font-medium text-amber-200 transition hover:bg-amber-400/20 disabled:opacity-50"
                          >
                            <Sparkles className="h-2.5 w-2.5" />
                            {busy === `enrich-${contact.id}` ? "…" : "Enrich"}
                          </button>
                        )}
                      </td>
                      <td className="px-2 py-2.5">
                        <button
                          type="button"
                          onClick={() => setSelectedId(contact.id)}
                          aria-label={`Inspect ${contact.name}`}
                          className="grid h-7 w-7 place-items-center rounded-full text-[#5f7a6d] transition hover:bg-white/[0.06] hover:text-emerald-300"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {visible.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <p className="text-sm text-[#c7dbd1]">No records match this view.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setStage("All");
                    }}
                    className="mt-2 text-[11px] text-emerald-300 underline decoration-dotted"
                  >
                    Clear filters
                  </button>
                </div>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2.5 text-[10px] text-[#5f7a6d]">
              <span>
                Showing {visible.length} of {scoped.length} records
              </span>
              <span className="font-mono uppercase tracking-wider">
                {data.messages.length} messages recorded
              </span>
            </div>
          </Panel>
        </div>

        <div className="lg:sticky lg:top-20 lg:self-start">
          {selected ? (
            <Panel className="overflow-hidden">
              <div className="border-b border-white/[0.06] p-4">
                <div className="flex items-start gap-3">
                  <Avatar name={selected.name} size="lg" />
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold leading-5 text-white">{selected.name}</p>
                    <p className="mt-0.5 text-[11px] text-[#8fa79c]">
                      {selected.role} · {selected.company}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <AppBadge app={selected.workspaceId} />
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${STAGE_TONE[selected.stage]}`}
                      >
                        {selected.stage}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="mt-4 flex items-end justify-between">
                  <div>
                    <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
                      Intent score
                    </p>
                    <p className="text-2xl font-semibold text-white">
                      {selected.intent}
                      <span className="ml-1 text-[11px] font-normal text-[#5f7a6d]">/ 100</span>
                    </p>
                  </div>
                  <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                    {selected.tags[0] ?? "unscored"}
                  </span>
                </div>
                <Meter value={selected.intent} className="mt-2" />
              </div>

              <div className="space-y-4 p-4">
                <div className="border-l-2 border-emerald-300/50 pl-3">
                  <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
                    Why now
                  </p>
                  <p className="mt-1 text-[12px] leading-5 text-[#c7dbd1]">{selected.signal}</p>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { label: "Email", value: selected.email },
                    { label: "Fit score", value: `${selected.fit}%` },
                    { label: "Region", value: selected.region || "Unknown" },
                    { label: "Owner", value: selected.owner },
                    { label: "First seen", value: selected.firstSeen },
                    { label: "Deal value", value: selected.value },
                  ].map((field) => (
                    <div
                      key={field.label}
                      className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5"
                    >
                      <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                        {field.label}
                      </p>
                      <p className="mt-1 truncate text-[11px] text-[#d7e8df]">{field.value}</p>
                    </div>
                  ))}
                </div>

                <div>
                  <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
                    Recent activity
                  </p>
                  <ol className="mt-2 space-y-2.5">
                    {selected.timeline.map((event, index) => (
                      <li key={`${event.label}-${index}`} className="flex gap-2.5">
                        <span className="mt-1 flex flex-col items-center">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${index === 0 ? "bg-emerald-300" : "bg-[#3d5449]"}`}
                          />
                          {index < selected.timeline.length - 1 ? (
                            <span className="mt-1 h-full w-px bg-white/[0.07]" />
                          ) : null}
                        </span>
                        <span className="min-w-0 flex-1 pb-0.5">
                          <span className="block text-[11px] leading-4 text-[#c7dbd1]">
                            {event.label}
                          </span>
                          <span className="block font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                            {event.when}
                          </span>
                        </span>
                      </li>
                    ))}
                    {selected.timeline.length === 0 ? (
                      <li className="text-[11px] text-[#7d968b]">No events recorded yet.</li>
                    ) : null}
                  </ol>
                </div>

                <div className="space-y-2 border-t border-white/[0.06] pt-3">
                  <button
                    type="button"
                    disabled={added[selected.id] || busy === `enroll-${selected.id}`}
                    onClick={() => void enroll(selected)}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-300 px-3 py-2 text-[11px] font-semibold text-[#04110b] transition hover:bg-emerald-200 disabled:cursor-default disabled:opacity-60"
                  >
                    {added[selected.id] ? "Added to journey" : busy === `enroll-${selected.id}` ? "Adding…" : "Add to journey"}
                    {added[selected.id] ? <Check className="h-3 w-3" /> : <ArrowRight className="h-3 w-3" />}
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busy === `outreach-${selected.id}`}
                      onClick={() => void outreach(selected)}
                      className="rounded-lg border border-white/10 px-2 py-2 text-[11px] font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white disabled:opacity-50"
                    >
                      {busy === `outreach-${selected.id}` ? "Drafting…" : "Draft outreach"}
                    </button>
                    <button
                      type="button"
                      disabled={selected.enriched || busy === `enrich-${selected.id}`}
                      onClick={() => void enrich(selected)}
                      className="rounded-lg border border-white/10 px-2 py-2 text-[11px] font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white disabled:cursor-default disabled:opacity-50"
                    >
                      {selected.enriched ? "Enriched" : "Run enrichment"}
                    </button>
                  </div>
                </div>
              </div>
            </Panel>
          ) : (
            <Panel className="grid min-h-[260px] place-items-center p-6 text-center">
              <div>
                <p className="text-sm text-[#c7dbd1]">Select a record</p>
                <p className="mt-1 text-[11px] text-[#7d968b]">
                  Details, timeline and next actions appear here.
                </p>
              </div>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
