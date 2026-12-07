"use client";

import { useState } from "react";
import { ArrowRight, Check, Clock, PenLine, Play, Plus, Sparkles, Workflow } from "lucide-react";
import type {
  Bootstrap,
  FlowNode,
  FlowNodeType,
  Journey,
  Mutate,
  StepConfig,
} from "@/lib/types";
import { AppBadge, Panel, SectionHead } from "./ui";

type Props = {
  data: Bootstrap;
  appFilter: string;
  mutate: Mutate;
};

const NODE_POS: Record<string, { x: number; y: number }> = {
  "t-1": { x: 44, y: 70 },
  "p-1": { x: 300, y: 70 },
  "p-2": { x: 300, y: 210 },
  "p-3": { x: 300, y: 350 },
  "p-4": { x: 300, y: 490 },
  "l-1": { x: 60, y: 80 },
  "l-2": { x: 300, y: 80 },
  "l-3": { x: 300, y: 220 },
  "l-4": { x: 560, y: 220 },
  "l-5": { x: 300, y: 380 },
  "l-6": { x: 560, y: 380 },
  "s-1": { x: 100, y: 100 },
  "s-2": { x: 340, y: 220 },
  "s-3": { x: 580, y: 340 },
  "s-4": { x: 340, y: 470 },
  "s-5": { x: 580, y: 580 },
};

const NODE_DOT: Record<FlowNodeType, string> = {
  trigger: "bg-emerald-300",
  wait: "bg-sky-300",
  rule: "bg-sky-300",
  branch: "bg-sky-300",
  send: "bg-amber-300",
  agent: "bg-emerald-300",
  review: "bg-amber-300",
  goal: "bg-emerald-300",
};

const NODE_CARD: Record<FlowNodeType, string> = {
  trigger: "border-emerald-300/40 bg-emerald-400/[0.07]",
  wait: "border-white/10 bg-white/[0.03]",
  rule: "border-white/10 bg-white/[0.03]",
  branch: "border-white/10 bg-white/[0.03]",
  send: "border-amber-300/25 bg-amber-400/[0.04]",
  agent: "border-emerald-300/25 bg-emerald-400/[0.04]",
  review: "border-amber-300/30 bg-amber-400/[0.05]",
  goal: "border-emerald-300/35 bg-emerald-400/[0.07]",
};

const ADD_TYPES: { type: FlowNodeType; label: string }[] = [
  { type: "wait", label: "Wait" },
  { type: "send", label: "Send" },
  { type: "agent", label: "Agent" },
  { type: "review", label: "Review" },
  { type: "rule", label: "Rule" },
];

function flatten(steps: FlowNode[]): FlowNode[] {
  return steps.flatMap((step) => [step, ...(step.paths?.flatMap((path) => flatten(path.nodes)) ?? [])]);
}

function JourneyCanvas({
  journey,
  selectedId,
  onSelect,
}: {
  journey: Journey;
  selectedId: string | null;
  onSelect: (node: FlowNode) => void;
}) {
  const nodes = flatten(journey.steps);
  const positions = nodes.map((node, index) => ({
    node,
    ...(NODE_POS[node.id] ?? {
      x: 60 + (index % 2) * 240,
      y: 620 + Math.floor(index / 2) * 130,
    }),
  }));

  return (
    <div className="hub-scroll relative min-h-[300px] overflow-x-auto rounded-xl border border-white/[0.06] bg-[#070b09]">
      <div className="relative h-[700px] min-w-[780px]">
        <div className="absolute inset-0 hub-dots opacity-[0.18]" aria-hidden="true" />
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
          {positions.map((point, index) => {
            if (index === 0) return null;
            const previous = positions[index - 1];
            const x1 = previous.x + 105;
            const y1 = previous.y + 34;
            const x2 = point.x + 105;
            const y2 = point.y + 34;
            const mid = (y1 + y2) / 2;
            return (
              <path
                key={`edge-${point.node.id}`}
                d={`M ${x1} ${y1} C ${x1} ${mid} ${x2} ${mid} ${x2} ${y2}`}
                fill="none"
                stroke={index === 1 ? "rgba(52,245,165,0.4)" : "rgba(255,255,255,0.12)"}
                strokeWidth="1.25"
                strokeDasharray={point.node.type === "wait" ? "4 5" : undefined}
              />
            );
          })}
        </svg>
        {positions.map(({ node, x, y }) => (
          <button
            key={node.id}
            type="button"
            onClick={() => onSelect(node)}
            style={{ left: x, top: y }}
            className={`absolute w-[210px] rounded-xl border px-3 py-2.5 text-left transition hover:border-emerald-300/40 ${
              selectedId === node.id
                ? "border-emerald-300/60 bg-emerald-400/10 ring-2 ring-emerald-300/20"
                : NODE_CARD[node.type]
            }`}
          >
            <span className="flex items-center gap-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${NODE_DOT[node.type]}`} />
              <span className="font-mono text-[8px] uppercase tracking-[0.16em] text-[#7d968b]">
                {node.type}
              </span>
              {node.meta ? (
                <span className="ml-auto font-mono text-[8px] text-[#5f7a6d]">{node.meta}</span>
              ) : null}
            </span>
            <span className="mt-1.5 block text-[12px] font-medium leading-4 text-white">
              {node.title}
            </span>
            <span className="mt-0.5 line-clamp-2 block text-[10px] leading-3.5 text-[#8fa79c]">
              {node.detail}
            </span>
            {selectedId === node.id ? (
              <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-emerald-300 text-[#04110b]">
                <Check className="h-2.5 w-2.5" strokeWidth={3} />
              </span>
            ) : null}
          </button>
        ))}
        {nodes.length === 0 ? (
          <div className="absolute inset-0 grid place-items-center text-xs text-[#7d968b]">
            This journey has no steps yet.
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function Journeys({ data, appFilter, mutate }: Props) {
  const scoped = data.journeys.filter(
    (journey) => appFilter === "all" || journey.workspaceId === appFilter,
  );
  const [selectedJourneyId, setSelectedJourneyId] = useState(scoped[0]?.id ?? "");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    scoped[0]?.steps[0]?.id ?? null,
  );
  const [editing, setEditing] = useState<{
    stepId: string;
    title: string;
    detail: string;
    hours: string;
    channel: "email" | "sms";
    subject: string;
    body: string;
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const journey = scoped.find((item) => item.id === selectedJourneyId) ?? scoped[0] ?? null;
  const nodes = journey ? flatten(journey.steps) : [];
  const node = nodes.find((item) => item.id === selectedNodeId) ?? nodes[0] ?? null;
  const activeEditing = editing && node && editing.stepId === node.id ? editing : null;

  function selectNode(next: FlowNode) {
    setSelectedNodeId(next.id);
    setEditing(null);
  }

  function startEdit(target: FlowNode) {
    setEditing({
      stepId: target.id,
      title: target.title,
      detail: target.detail,
      hours: String(target.config?.hours ?? 24),
      channel: target.config?.channel ?? "email",
      subject: target.config?.subject ?? "",
      body: target.config?.body ?? "",
    });
  }

  async function saveStep(target: FlowNode) {
    if (!activeEditing) return;
    const payload: Record<string, unknown> = {
      type: "step.update",
      stepId: target.id,
      title: activeEditing.title,
      detail: activeEditing.detail,
    };
    if (target.type === "wait") {
      payload.config = { ...target.config, hours: Number(activeEditing.hours) || 1 } as StepConfig;
    } else if (target.type === "send") {
      payload.config = {
        ...target.config,
        channel: activeEditing.channel,
        subject: activeEditing.subject,
        body: activeEditing.body,
      } as StepConfig;
    }
    setBusy("save");
    await mutate(payload);
    setBusy(null);
    setEditing(null);
  }

  async function addStep(type: FlowNodeType) {
    if (!journey) return;
    setBusy(`add-${type}`);
    await mutate({ type: "step.add", journeyId: journey.id, nodeType: type });
    setBusy(null);
  }

  async function createJourney() {
    const workspaceId = appFilter !== "all" ? appFilter : data.workspaces[0]?.id;
    if (!workspaceId) return;
    setBusy("create");
    await mutate({ type: "journey.create", workspaceId });
    setSelectedJourneyId("");
    setBusy(null);
  }

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="Orchestration"
        title="Journeys that read the whole record."
        note="Triggers, waits and agent steps run on the server. Sends hit your configured provider, while test runs only simulate delivery."
        action={
          <button
            type="button"
            onClick={() => void createJourney()}
            disabled={busy === "create"}
            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-300 px-3.5 py-2 text-xs font-semibold text-[#04110b] transition hover:bg-emerald-200 disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" /> New journey
          </button>
        }
      />

      {journey ? (
        <>
          <div className="hub-scroll flex gap-2 overflow-x-auto pb-1">
            {scoped.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedJourneyId(item.id);
                  setSelectedNodeId(item.steps[0]?.id ?? null);
                  setEditing(null);
                }}
                className={`flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] transition ${
                  item.id === journey.id
                    ? "border-emerald-300/40 bg-emerald-400/10 text-emerald-100"
                    : "border-white/10 bg-white/[0.03] text-[#a9c2b5] hover:border-white/20 hover:text-white"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    item.status === "live"
                      ? "bg-emerald-300"
                      : item.status === "paused"
                        ? "bg-amber-300"
                        : "bg-[#5f7a6d]"
                  }`}
                />
                {item.name}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <AppBadge app={journey.workspaceId} />
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                journey.status === "live"
                  ? "bg-emerald-400/10 text-emerald-200"
                  : journey.status === "paused"
                    ? "bg-amber-400/10 text-amber-200"
                    : "bg-white/[0.06] text-[#a9c2b5]"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  journey.status === "live"
                    ? "hub-pulse bg-emerald-300"
                    : journey.status === "paused"
                      ? "bg-amber-300"
                      : "bg-[#5f7a6d]"
                }`}
              />
              {journey.status === "live" ? "Live" : journey.status === "paused" ? "Paused" : "Draft"}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#5f7a6d]">
              {journey.trigger}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => void mutate({ type: "journey.test", journeyId: journey.id })}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-[11px] font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white"
              >
                <Play className="h-3 w-3" /> Test run
              </button>
              <button
                type="button"
                onClick={() =>
                  void mutate({
                    type: "journey.status",
                    journeyId: journey.id,
                    status: journey.status === "live" ? "paused" : "live",
                  })
                }
                className="rounded-full border border-emerald-300/25 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-400/20"
              >
                {journey.status === "live" ? "Pause" : "Set live"}
              </button>
            </div>
          </div>

          <Panel className="p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-white">{journey.name}</h2>
                <p className="mt-0.5 text-xs text-[#8fa79c]">{journey.goal}</p>
              </div>
              <div className="flex items-center gap-5 text-right">
                <div>
                  <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                    Enrolled
                  </p>
                  <p className="text-lg font-semibold text-white">{journey.enrolled}</p>
                </div>
                <div>
                  <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                    Completion
                  </p>
                  <p className="text-lg font-semibold text-emerald-300">{journey.completion}%</p>
                </div>
                <div>
                  <p className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                    Influenced
                  </p>
                  <p className="text-lg font-semibold text-white">{journey.influenced}</p>
                </div>
              </div>
            </div>
          </Panel>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-3">
              <JourneyCanvas journey={journey} selectedId={node?.id ?? null} onSelect={selectNode} />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                  Add block
                </span>
                {ADD_TYPES.map((option) => (
                  <button
                    key={option.type}
                    type="button"
                    disabled={busy === `add-${option.type}`}
                    onClick={() => void addStep(option.type)}
                    className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] font-medium text-[#c7dbd1] transition hover:border-emerald-300/30 hover:text-white disabled:opacity-50"
                  >
                    + {option.label}
                  </button>
                ))}
                <span className="ml-auto flex items-center gap-3 font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> logic
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-300" /> human touch
                  </span>
                </span>
              </div>
            </div>

            <div className="lg:sticky lg:top-20 lg:self-start">
              <Panel className="p-4">
                {node ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
                          {node.type} step
                        </p>
                        <h3 className="mt-1 text-sm font-semibold leading-5 text-white">
                          {node.title}
                        </h3>
                      </div>
                      <span className={`mt-1 h-2 w-2 rounded-full ${NODE_DOT[node.type]}`} />
                    </div>

                    {activeEditing ? (
                      <div className="mt-4 space-y-3">
                        <label className="block">
                          <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                            Title
                          </span>
                          <input
                            value={activeEditing.title}
                            onChange={(event) =>
                              setEditing({ ...activeEditing, title: event.target.value })
                            }
                            className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-300/40"
                          />
                        </label>
                        <label className="block">
                          <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                            Description
                          </span>
                          <textarea
                            value={activeEditing.detail}
                            onChange={(event) =>
                              setEditing({ ...activeEditing, detail: event.target.value })
                            }
                            rows={2}
                            className="mt-1 w-full resize-none rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-300/40"
                          />
                        </label>
                        {node.type === "wait" ? (
                          <label className="block">
                            <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                              Wait (hours)
                            </span>
                            <input
                              type="number"
                              min={1}
                              value={activeEditing.hours}
                              onChange={(event) =>
                                setEditing({ ...activeEditing, hours: event.target.value })
                              }
                              className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-300/40"
                            />
                          </label>
                        ) : null}
                        {node.type === "send" ? (
                          <>
                            <label className="block">
                              <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                                Channel
                              </span>
                              <select
                                value={activeEditing.channel}
                                onChange={(event) =>
                                  setEditing({
                                    ...activeEditing,
                                    channel: event.target.value === "sms" ? "sms" : "email",
                                  })
                                }
                                className="hub-select mt-1 w-full rounded-lg border border-white/10 bg-[#0b100e] px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-300/40"
                              >
                                <option value="email">Email</option>
                                <option value="sms">SMS</option>
                              </select>
                            </label>
                            <label className="block">
                              <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                                Subject
                              </span>
                              <input
                                value={activeEditing.subject}
                                onChange={(event) =>
                                  setEditing({ ...activeEditing, subject: event.target.value })
                                }
                                className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-300/40"
                              />
                            </label>
                            <label className="block">
                              <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                                Body
                              </span>
                              <textarea
                                value={activeEditing.body}
                                onChange={(event) =>
                                  setEditing({ ...activeEditing, body: event.target.value })
                                }
                                rows={5}
                                className="mt-1 w-full resize-none rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-xs leading-5 text-white outline-none focus:border-emerald-300/40"
                              />
                            </label>
                          </>
                        ) : null}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void saveStep(node)}
                            disabled={busy === "save"}
                            className="flex-1 rounded-lg bg-emerald-300 px-3 py-2 text-[11px] font-semibold text-[#04110b] transition hover:bg-emerald-200 disabled:opacity-60"
                          >
                            {busy === "save" ? "Saving…" : "Save step"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditing(null)}
                            className="rounded-lg border border-white/10 px-3 py-2 text-[11px] text-[#c7dbd1] transition hover:text-white"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-4">
                        <p className="text-[12px] leading-5 text-[#c7dbd1]">{node.detail}</p>
                        {node.config?.hours ? (
                          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-[#8fa79c]">
                            <Clock className="h-3 w-3 text-sky-300" />
                            Waits {node.config.hours} hours before continuing
                          </p>
                        ) : null}
                        {node.config?.channel ? (
                          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-[#8fa79c]">
                            <PenLine className="h-3 w-3 text-amber-300" />
                            {node.config.channel === "sms" ? "SMS" : "Email"} ·{" "}
                            {node.config.subject || "No subject"}
                          </p>
                        ) : null}
                        {node.meta ? (
                          <p className="mt-3 font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                            {node.meta}
                          </p>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => startEdit(node)}
                          className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-[11px] font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white"
                        >
                          Edit step <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    )}

                    <div className="mt-4 border-t border-white/[0.06] pt-3">
                      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
                        Steps in this journey
                      </p>
                      <ol className="mt-2 space-y-1.5">
                        {nodes.map((item, index) => (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => selectNode(item)}
                              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition ${
                                item.id === node.id
                                  ? "bg-emerald-400/[0.08] text-emerald-100"
                                  : "text-[#8fa79c] hover:bg-white/[0.04] hover:text-white"
                              }`}
                            >
                              <span className="font-mono text-[9px] text-[#5f7a6d]">
                                {String(index + 1).padStart(2, "0")}
                              </span>
                              <span className="truncate">{item.title}</span>
                              <span className={`ml-auto h-1.5 w-1.5 rounded-full ${NODE_DOT[item.type]}`} />
                            </button>
                          </li>
                        ))}
                      </ol>
                    </div>
                  </>
                ) : (
                  <div className="grid min-h-[200px] place-items-center text-center">
                    <div>
                      <Workflow className="mx-auto h-6 w-6 text-[#3d5449]" />
                      <p className="mt-2 text-sm text-[#c7dbd1]">Select a step</p>
                      <p className="mt-1 text-[11px] text-[#7d968b]">
                        Inspect and edit it without leaving the canvas.
                      </p>
                    </div>
                  </div>
                )}
              </Panel>
            </div>
          </div>
        </>
      ) : (
        <Panel className="grid min-h-[320px] place-items-center p-8 text-center">
          <div>
            <span className="mx-auto grid h-10 w-10 place-items-center rounded-full border border-emerald-300/20 bg-emerald-400/[0.06] text-emerald-300">
              <Sparkles className="h-4 w-4" />
            </span>
            <p className="mt-3 text-sm font-medium text-white">No journeys in this workspace yet.</p>
            <p className="mx-auto mt-1 max-w-sm text-[11px] leading-4 text-[#7d968b]">
              Start with a trigger, a wait and a reviewed send. Every run is logged and can be tested
              without contacting anyone.
            </p>
            <button
              type="button"
              onClick={() => void createJourney()}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-300 px-3.5 py-2 text-xs font-semibold text-[#04110b]"
            >
              <Plus className="h-3.5 w-3.5" /> Create journey
            </button>
          </div>
        </Panel>
      )}
    </div>
  );
}
