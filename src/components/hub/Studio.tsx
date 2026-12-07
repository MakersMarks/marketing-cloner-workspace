"use client";

import { useState } from "react";
import {
  Check,
  Clock,
  Copy,
  PenLine,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { Bootstrap, Draft, Mutate } from "@/lib/types";
import { AppBadge, Panel, SectionHead } from "./ui";

type Props = {
  data: Bootstrap;
  appFilter: string;
  mutate: Mutate;
};

const CHANNELS: { value: "email" | "landing" | "social"; label: string }[] = [
  { value: "email", label: "Email" },
  { value: "landing", label: "Landing page" },
  { value: "social", label: "Social" },
];

const TONES = ["Warm", "Direct", "Playful", "Formal"] as const;

const DEFAULT_BRIEF =
  "Write a re-engagement email for operations leads who stalled after a trial. Reference their live signal, offer one concrete next step, and do not invent a discount.";

function statusLabel(draft: Draft) {
  if (draft.status === "approved") return "Approved";
  if (draft.status === "changes_requested") return "Changes requested";
  return "Held for review";
}

function statusTone(draft: Draft) {
  if (draft.status === "approved") return "bg-emerald-400/10 text-emerald-200";
  if (draft.status === "changes_requested") return "bg-amber-400/10 text-amber-200";
  return "bg-sky-400/10 text-sky-200";
}

function checkIcon(state: "pass" | "warn" | "pending") {
  if (state === "pass") return <Check className="h-3 w-3 text-emerald-300" />;
  if (state === "warn") return <ShieldCheck className="h-3 w-3 text-amber-300" />;
  return <Clock className="h-3 w-3 text-sky-300" />;
}

export function Studio({ data, appFilter, mutate }: Props) {
  const profile = data.studio.profile;
  const targetWorkspace =
    appFilter !== "all"
      ? data.workspaces.find((workspace) => workspace.id === appFilter)
      : data.workspaces[0];
  const drafts = data.studio.drafts.filter(
    (draft) => appFilter === "all" || draft.workspaceId === appFilter,
  );

  const [selectedDraftId, setSelectedDraftId] = useState("");
  const [brief, setBrief] = useState(DEFAULT_BRIEF);
  const [channel, setChannel] = useState<"email" | "landing" | "social">("email");
  const [tone, setTone] = useState<string>("Warm");
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [tones, setTones] = useState<Record<string, number>>(profile.tones);
  const [banned, setBanned] = useState<string[]>(profile.banned);
  const [phrase, setPhrase] = useState("");
  const [knowledgeTitle, setKnowledgeTitle] = useState("");
  const [knowledgeBody, setKnowledgeBody] = useState("");

  const draft = drafts.find((item) => item.id === selectedDraftId) ?? drafts[0] ?? null;
  const words = draft
    ? [draft.subject, ...draft.paragraphs, draft.cta].join(" ").split(/\s+/).filter(Boolean).length
    : 0;
  const warnChecks = draft ? draft.checks.filter((check) => check.state !== "pass").length : 0;

  function chooseDraft(id: string) {
    const next = drafts.find((item) => item.id === id);
    setSelectedDraftId(id);
    if (next) {
      setBrief(next.brief);
      setChannel(next.channel);
      setTone((TONES as readonly string[]).includes(next.tone) ? next.tone : "Warm");
    }
  }

  async function generate() {
    if (!targetWorkspace || brief.trim().length < 10) return;
    setBusy("generate");
    await mutate({
      type: "draft.generate",
      workspaceId: targetWorkspace.id,
      brief,
      channel,
      tone,
    });
    setBusy(null);
    setSelectedDraftId("");
  }

  async function decide(decision: "approved" | "changes") {
    if (!draft) return;
    setBusy(`decide-${decision}`);
    await mutate({ type: "draft.decision", draftId: draft.id, decision });
    setBusy(null);
  }

  async function repurpose() {
    if (!draft) return;
    setBusy("repurpose");
    await mutate({ type: "draft.repurpose", draftId: draft.id });
    setBusy(null);
  }

  async function saveVoice() {
    setBusy("voice");
    await mutate({
      type: "voice",
      tones,
      banned,
      readingLevel: profile.readingLevel,
    });
    setBusy(null);
  }

  async function addKnowledge() {
    if (!knowledgeTitle.trim() || !knowledgeBody.trim()) return;
    setBusy("knowledge");
    await mutate({ type: "knowledge", title: knowledgeTitle, content: knowledgeBody });
    setBusy(null);
    setKnowledgeTitle("");
    setKnowledgeBody("");
  }

  async function copyDraft() {
    if (!draft) return;
    await navigator.clipboard.writeText(
      `${draft.subject}\n\n${draft.paragraphs.join("\n\n")}\n\n${draft.cta}`,
    );
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="Generation layer"
        title="Drafts that know your voice."
        note="Briefs are grounded in brand voice, banned phrases and approved knowledge. Generation, checks and credits all happen on the server."
        action={
          <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wider text-[#8fa79c]">
            {data.delivery.aiProvider}
          </span>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Panel className="p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Compose</h2>
              <AppBadge app={targetWorkspace?.id ?? ""} />
            </div>
            <label className="mt-3 block">
              <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#5f7a6d]">
                Brief
              </span>
              <textarea
                value={brief}
                onChange={(event) => setBrief(event.target.value)}
                rows={4}
                className="mt-1 w-full resize-none rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs leading-5 text-white outline-none transition placeholder:text-[#5f7a6d] focus:border-emerald-300/40"
              />
            </label>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="block">
                <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#5f7a6d]">
                  Channel
                </span>
                <select
                  value={channel}
                  onChange={(event) =>
                    setChannel(event.target.value === "landing" ? "landing" : event.target.value === "social" ? "social" : "email")
                  }
                  className="hub-select mt-1 w-full rounded-lg border border-white/10 bg-[#0b100e] px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-300/40"
                >
                  {CHANNELS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#5f7a6d]">
                  Tone
                </span>
                <select
                  value={tone}
                  onChange={(event) => setTone(event.target.value)}
                  className="hub-select mt-1 w-full rounded-lg border border-white/10 bg-[#0b100e] px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-300/40"
                >
                  {TONES.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              type="button"
              onClick={() => void generate()}
              disabled={busy === "generate" || brief.trim().length < 10 || !targetWorkspace}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-300 px-3 py-2.5 text-[11px] font-semibold text-[#04110b] transition hover:bg-emerald-200 disabled:cursor-default disabled:opacity-50"
            >
              {busy === "generate" ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Generating…
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" /> Generate draft · 6 credits
                </>
              )}
            </button>
            <p className="mt-2 text-[10px] leading-4 text-[#5f7a6d]">
              {data.delivery.aiConfigured
                ? "A model provider is configured. Checks still run after generation."
                : "No model key is configured, so the local deterministic generator is used."}
            </p>
          </Panel>

          <Panel className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">Voice profile</h2>
                <p className="text-[10px] text-[#7d968b]">{profile.name} · shared across apps</p>
              </div>
              <PenLine className="h-3.5 w-3.5 text-[#5f7a6d]" />
            </div>
            <div className="mt-3 space-y-2.5">
              {Object.entries(tones).map(([key, value]) => (
                <label key={key} className="block">
                  <span className="flex items-center justify-between text-[10px]">
                    <span className="capitalize text-[#c7dbd1]">{key}</span>
                    <span className="font-mono text-[#5f7a6d]">{value}</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={value}
                    onChange={(event) =>
                      setTones((prev) => ({ ...prev, [key]: Number(event.target.value) }))
                    }
                    className="hub-range mt-1 w-full"
                  />
                </label>
              ))}
            </div>
            <div className="mt-3 border-t border-white/[0.06] pt-3">
              <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#5f7a6d]">
                Always avoid
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {banned.map((word) => (
                  <span
                    key={word}
                    className="inline-flex items-center gap-1 rounded-full border border-amber-300/20 bg-amber-400/[0.07] px-2 py-0.5 text-[10px] text-amber-200"
                  >
                    {word}
                    <button
                      type="button"
                      onClick={() => setBanned((prev) => prev.filter((item) => item !== word))}
                      aria-label={`Remove ${word}`}
                      className="text-amber-300/60 transition hover:text-amber-200"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
                {banned.length === 0 ? (
                  <span className="text-[10px] text-[#5f7a6d]">No banned phrases yet.</span>
                ) : null}
              </div>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const next = phrase.trim().toLowerCase();
                  if (!next || banned.includes(next)) return;
                  setBanned((prev) => [...prev, next]);
                  setPhrase("");
                }}
                className="mt-2 flex gap-1.5"
              >
                <input
                  value={phrase}
                  onChange={(event) => setPhrase(event.target.value)}
                  placeholder="Add a phrase"
                  className="min-w-0 flex-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-[10px] text-white outline-none placeholder:text-[#5f7a6d] focus:border-emerald-300/40"
                />
                <button
                  type="submit"
                  className="grid h-7 w-7 place-items-center rounded-lg border border-white/10 text-[#a9c2b5] transition hover:text-white"
                  aria-label="Add banned phrase"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </form>
            </div>
            <button
              type="button"
              onClick={() => void saveVoice()}
              disabled={busy === "voice"}
              className="mt-3 w-full rounded-lg border border-white/10 px-3 py-2 text-[10px] font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white disabled:opacity-50"
            >
              {busy === "voice" ? "Saving…" : "Save voice profile"}
            </button>
            <p className="mt-2 text-[9px] leading-3.5 text-[#5f7a6d]">
              Reading level: {profile.readingLevel}. Changes apply to the next generation.
            </p>
          </Panel>

          <Panel className="p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Knowledge</h2>
              <span className="font-mono text-[9px] text-[#5f7a6d]">
                {data.studio.knowledge.length} approved
              </span>
            </div>
            <ul className="mt-2 space-y-2">
              {data.studio.knowledge.map((item) => (
                <li
                  key={item.id}
                  className="rounded-lg border border-white/[0.06] bg-white/[0.02] p-2.5"
                >
                  <p className="text-[11px] font-medium text-[#d7e8df]">{item.title}</p>
                  <p className="mt-0.5 line-clamp-3 text-[10px] leading-4 text-[#7d968b]">
                    {item.content}
                  </p>
                </li>
              ))}
            </ul>
            <div className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-3">
              <input
                value={knowledgeTitle}
                onChange={(event) => setKnowledgeTitle(event.target.value)}
                placeholder="Knowledge title"
                className="w-full rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[10px] text-white outline-none placeholder:text-[#5f7a6d] focus:border-emerald-300/40"
              />
              <textarea
                value={knowledgeBody}
                onChange={(event) => setKnowledgeBody(event.target.value)}
                placeholder="Approved facts the model may use"
                rows={2}
                className="w-full resize-none rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[10px] leading-4 text-white outline-none placeholder:text-[#5f7a6d] focus:border-emerald-300/40"
              />
              <button
                type="button"
                onClick={() => void addKnowledge()}
                disabled={busy === "knowledge" || !knowledgeTitle.trim() || !knowledgeBody.trim()}
                className="w-full rounded-lg border border-emerald-300/20 bg-emerald-400/[0.06] px-3 py-1.5 text-[10px] font-medium text-emerald-200 transition hover:bg-emerald-400/10 disabled:opacity-50"
              >
                {busy === "knowledge" ? "Adding…" : "Add to knowledge"}
              </button>
            </div>
          </Panel>
        </div>

        <div className="min-w-0">
          {draft ? (
            <Panel className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-4 py-3">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${statusTone(draft)}`}
                >
                  {statusLabel(draft)}
                </span>
                <AppBadge app={draft.workspaceId} />
                <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                  {draft.channel} · {draft.tone} · {words} words
                </span>
                <div className="ml-auto flex items-center gap-1.5">
                  {drafts.length > 1 ? (
                    <select
                      value={selectedDraftId || draft.id}
                      onChange={(event) => chooseDraft(event.target.value)}
                      className="hub-select max-w-[170px] rounded-full border border-white/10 bg-[#0b100e] px-2 py-1 text-[10px] text-[#c7dbd1] outline-none"
                      aria-label="Recent drafts"
                    >
                      {drafts.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.subject.slice(0, 34)}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void copyDraft()}
                    className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2.5 py-1 text-[10px] text-[#c7dbd1] transition hover:border-emerald-300/30 hover:text-white"
                  >
                    {copied ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>

              {draft.status === "pending_review" ? (
                <div className="flex items-start gap-2 border-b border-amber-300/15 bg-amber-400/[0.05] px-4 py-2.5">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <p className="text-[10px] leading-4 text-amber-100/90">
                    Held by the human checkpoint. Approving clears it and unlocks repurposing;{" "}
                    {warnChecks} other check{warnChecks === 1 ? "" : "s"} stay visible in the audit
                    trail.
                  </p>
                </div>
              ) : null}

              <div className="p-5 sm:p-6">
                <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-[#5f7a6d]">
                  Subject
                </p>
                <h2 className="mt-1 text-xl font-semibold leading-7 tracking-tight text-white">
                  {draft.subject}
                </h2>
                <div className="mt-4 space-y-3">
                  {draft.paragraphs.map((paragraph, index) => (
                    <p key={index} className="text-[13px] leading-6 text-[#c7dbd1]">
                      {paragraph}
                    </p>
                  ))}
                </div>
                <div className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-300 px-4 py-2 text-xs font-semibold text-[#04110b]">
                  {draft.cta}
                  <Send className="h-3 w-3" />
                </div>

                {draft.assets ? (
                  <div className="mt-5 space-y-2 border-t border-white/[0.06] pt-4">
                    <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
                      Repurposed variants
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {draft.assets.subjects.map((subject) => (
                        <p
                          key={subject}
                          className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-[11px] text-[#c7dbd1]"
                        >
                          {subject}
                        </p>
                      ))}
                      {draft.assets.posts.map((post) => (
                        <p
                          key={post}
                          className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-[11px] leading-4 text-[#c7dbd1]"
                        >
                          {post}
                        </p>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="grid gap-3 border-t border-white/[0.06] p-4 sm:grid-cols-2">
                <div>
                  <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
                    Server checks
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {draft.checks.map((check) => (
                      <li key={check.label} className="flex items-start gap-2">
                        <span className="mt-0.5">{checkIcon(check.state)}</span>
                        <span>
                          <span className="block text-[10px] font-medium text-[#d7e8df]">
                            {check.label}
                          </span>
                          <span className="block text-[9px] leading-3.5 text-[#7d968b]">
                            {check.note}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex flex-col justify-end gap-2">
                  <button
                    type="button"
                    disabled={draft.status === "approved" || busy === "decide-approved"}
                    onClick={() => void decide("approved")}
                    className="flex items-center justify-center gap-1.5 rounded-lg bg-emerald-300 px-3 py-2 text-[11px] font-semibold text-[#04110b] transition hover:bg-emerald-200 disabled:opacity-50"
                  >
                    <Check className="h-3 w-3" /> Approve draft
                  </button>
                  <button
                    type="button"
                    disabled={busy === "decide-changes"}
                    onClick={() => void decide("changes")}
                    className="rounded-lg border border-white/10 px-3 py-2 text-[11px] font-medium text-[#c7dbd1] transition hover:border-amber-300/40 hover:text-amber-200 disabled:opacity-50"
                  >
                    Request changes
                  </button>
                  {draft.assets ? (
                    <button
                      type="button"
                      disabled={busy === "repurpose"}
                      onClick={() => void repurpose()}
                      className="rounded-lg border border-emerald-300/25 bg-emerald-400/[0.06] px-3 py-2 text-[10px] font-medium text-emerald-200 transition hover:bg-emerald-400/10 disabled:opacity-50"
                    >
                      {busy === "repurpose" ? "Repurposing…" : "Repurpose again · 6 credits"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={draft.status !== "approved" || busy === "repurpose"}
                      onClick={() => void repurpose()}
                      className="rounded-lg border border-emerald-300/25 bg-emerald-400/[0.06] px-3 py-2 text-[10px] font-medium text-emerald-200 transition hover:bg-emerald-400/10 disabled:cursor-default disabled:opacity-40"
                    >
                      Repurpose · 6 credits
                    </button>
                  )}
                  <p className="text-center font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                    {draft.provider} · {draft.credits} credits ·{" "}
                    {new Date(draft.createdAt).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })}
                  </p>
                </div>
              </div>
            </Panel>
          ) : (
            <Panel className="grid min-h-[420px] place-items-center p-8 text-center">
              <div>
                <span className="mx-auto grid h-11 w-11 place-items-center rounded-full border border-emerald-300/20 bg-emerald-400/[0.06] text-emerald-300">
                  <Sparkles className="h-5 w-5" />
                </span>
                <p className="mt-3 text-sm font-medium text-white">No drafts in this workspace.</p>
                <p className="mx-auto mt-1 max-w-sm text-[11px] leading-4 text-[#7d968b]">
                  Write a brief on the left. The draft arrives with claim, phrasing and human checks
                  attached, and spends six credits.
                </p>
              </div>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
