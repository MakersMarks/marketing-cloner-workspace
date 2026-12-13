"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ShieldCheck } from "lucide-react";

/**
 * The invited person sets a name and a password here. The account, email and editor role come
 * from the invite row on the server, never from this form.
 */
export function InvitePanel({ token, email }: { token: string; email: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/api/team/accept", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, name, password }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!response.ok || !result.ok) {
        setError(result.error ?? "That did not work. Try again.");
        setLoading(false);
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("Network error. Try again.");
      setLoading(false);
    }
  }

  return (
    <div>
      <h1 className="mt-3 text-xl font-semibold tracking-tight text-white">Join the workspace</h1>
      <p className="mt-1 text-[11px] leading-4 text-[#7d968b]">
        You were invited as an editor with <span className="text-[#c7dbd1]">{email}</span>. Editors
        write, draft and schedule. The owner manages connections, keys and people.
      </p>

      <form
        className="mt-5 space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="block">
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
            Your name
          </span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            autoComplete="name"
            placeholder="Your name"
            className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5 text-sm text-white outline-none transition placeholder:text-[#4f675c] focus:border-emerald-300/40"
          />
        </label>
        <label className="block">
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
            Password
          </span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
            placeholder="At least 8 characters"
            className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5 text-sm text-white outline-none transition placeholder:text-[#4f675c] focus:border-emerald-300/40"
          />
        </label>

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-rose-400/25 bg-rose-400/[0.08] px-3 py-2 text-[11px] text-rose-200"
          >
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-300 px-3 py-2.5 text-xs font-semibold text-[#04110b] transition hover:bg-emerald-200 disabled:cursor-default disabled:opacity-60"
        >
          {loading ? "Joining…" : "Join the workspace"}
          {!loading ? <ArrowRight className="h-3.5 w-3.5" /> : null}
        </button>
      </form>

      <p className="mt-4 flex items-center gap-1.5 text-[9px] leading-4 text-[#4f675c]">
        <ShieldCheck className="h-3 w-3" />
        The link works once and expires seven days after the owner made it.
      </p>
    </div>
  );
}
