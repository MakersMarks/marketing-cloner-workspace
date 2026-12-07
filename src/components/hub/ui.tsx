import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { useWorkspace } from "./WorkspaceContext";

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-white/[0.07] bg-[#0b100e]/90 ${className}`}>
      {children}
    </section>
  );
}

export function SectionHead({
  eyebrow,
  title,
  note,
  action,
}: {
  eyebrow: string;
  title: string;
  note?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-emerald-300/80">{eyebrow}</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">{title}</h1>
        {note ? <p className="mt-1 max-w-2xl text-sm leading-6 text-[#8fa79c]">{note}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function AppBadge({ app, className = "" }: { app: string; className?: string }) {
  const workspace = useWorkspace(app);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-[#c7dbd1] ${className}`}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: workspace?.accent ?? "#34f5a5" }}
      />
      {workspace?.name ?? "Workspace"}
    </span>
  );
}

export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  const initials = name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("");
  const sizes = {
    sm: "h-7 w-7 text-[10px]",
    md: "h-9 w-9 text-xs",
    lg: "h-12 w-12 text-sm",
  } as const;
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-emerald-300 to-teal-600 font-semibold text-[#04110b] ring-1 ring-emerald-200/20 ${sizes[size]}`}
    >
      {initials}
    </span>
  );
}

export function Meter({ value, className = "" }: { value: number; className?: string }) {
  const width = Math.min(100, Math.max(0, value));
  return (
    <span
      className={`block h-1.5 overflow-hidden rounded-full bg-white/[0.08] ${className}`}
      role="presentation"
    >
      <span
        className="block h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-300"
        style={{ width: `${width}%` }}
      />
    </span>
  );
}

export function Sparkline({ values, className = "" }: { values: number[]; className?: string }) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const points = values
    .map((value, index) => {
      const x = (index / Math.max(1, values.length - 1)) * 100;
      const y = 28 - ((value - min) / span) * 24;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true" className={className}>
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition ${
        checked ? "border-emerald-300/40 bg-emerald-400/30" : "border-white/10 bg-white/[0.06]"
      }`}
    >
      <span
        className={`absolute h-3.5 w-3.5 rounded-full transition ${
          checked ? "left-[18px] bg-emerald-300" : "left-[3px] bg-[#7d968b]"
        }`}
      />
    </button>
  );
}

export function CheckLine({ label, note }: { label: string; note: string }) {
  return (
    <div className="flex gap-2">
      <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-emerald-300">
        <Check className="h-2.5 w-2.5" strokeWidth={3} />
      </span>
      <span>
        <span className="block text-xs font-medium text-[#d7e8df]">{label}</span>
        <span className="block text-[11px] leading-4 text-[#7d968b]">{note}</span>
      </span>
    </div>
  );
}
