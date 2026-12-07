"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, ShieldCheck, Sparkles } from "lucide-react";

type Props = { mode: "login" | "signup" };

function Mark() {
  return (
    <span className="relative grid h-10 w-10 place-items-center rounded-xl border border-emerald-300/30 bg-gradient-to-br from-emerald-400/20 to-emerald-900/40 shadow-[0_0_30px_rgba(52,245,165,0.18)]">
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

export function AuthPanel({ mode }: Props) {
  const router = useRouter();
  const isSignup = mode === "signup";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(nextEmail = email, nextPassword = password) {
    setError("");
    setLoading(true);
    try {
      const response = await fetch(isSignup ? "/api/auth/signup" : "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          isSignup ? { name, email: nextEmail, password: nextPassword } : { email: nextEmail, password: nextPassword },
        ),
      });
      const result = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) {
        setError(result.error ?? "That did not work. Try again.");
        setLoading(false);
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Network error. Try again.");
      setLoading(false);
    }
  }

  return (
    <main className="hub-root relative flex min-h-screen flex-col overflow-hidden">
      <div className="hub-grid" aria-hidden="true" />

      <header className="relative z-10 flex items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <Mark />
          <span className="text-lg font-semibold tracking-tight text-white">
            marketing<span className="text-emerald-300"> ai</span>
          </span>
        </Link>
        <Link
          href={isSignup ? "/login" : "/signup"}
          className="rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 text-xs font-medium text-[#c7dbd1] transition hover:border-emerald-300/30 hover:text-white"
        >
          {isSignup ? "Sign in" : "Create account"}
        </Link>
      </header>

      <div className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-5 py-8 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
        <section className="hidden lg:block">
          <p className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-400/[0.06] px-3 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-emerald-200">
            <Sparkles className="h-3 w-3" />
            Multi-app signal engine
          </p>
          <h1 className="mt-6 max-w-xl text-5xl font-semibold leading-[1.05] tracking-tight text-white">
            Every signal.
            <br />
            <span className="text-emerald-300">One record.</span>
          </h1>
          <p className="mt-5 max-w-md text-sm leading-6 text-[#8fa79c]">
            Marketing AI unifies intent signals, visual trigger journeys and brand-voice drafting
            across every site and app. Real database, real sessions, real delivery.
          </p>
          <ul className="mt-8 space-y-3">
            {[
              "One deduplicated contact record across workspaces",
              "Drafts grounded in voice, banned phrases and approved knowledge",
              "Server-enforced budgets, review gates and a durable audit trail",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-[12px] text-[#c7dbd1]">
                <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-emerald-400/12 text-emerald-300">
                  <Check className="h-2.5 w-2.5" strokeWidth={3} />
                </span>
                {item}
              </li>
            ))}
          </ul>
          <div className="mt-10 flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.16em] text-[#4f675c]">
            <ShieldCheck className="h-3 w-3" />
            SQLite · scrypt sessions · server-side actions
          </div>
        </section>

        <section className="w-full max-w-md justify-self-center lg:justify-self-end">
          <div className="rounded-2xl border border-white/[0.08] bg-[#0a0f0c]/90 p-6 shadow-[0_30px_80px_rgba(0,0,0,0.45)] backdrop-blur-xl sm:p-7">
            <div className="lg:hidden">
              <Mark />
            </div>
            <h2 className="mt-4 text-xl font-semibold tracking-tight text-white lg:mt-0">
              {isSignup ? "Create your workspace" : "Sign in to your workspace"}
            </h2>
            <p className="mt-1 text-[11px] leading-4 text-[#7d968b]">
              {isSignup
                ? "New accounts start with starter journeys, contacts and 1,240 credits."
                : "Use the demo account or your own credentials."}
            </p>

            <form
              className="mt-5 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              {isSignup ? (
                <label className="block">
                  <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
                    Name
                  </span>
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                    autoComplete="name"
                    placeholder="Maya Chen"
                    className="mt-1 w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2.5 text-sm text-white outline-none transition placeholder:text-[#4f675c] focus:border-emerald-300/40"
                  />
                </label>
              ) : null}
              <label className="block">
                <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
                  Email
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  autoComplete="email"
                  placeholder="you@company.com"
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
                  minLength={isSignup ? 8 : undefined}
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  placeholder={isSignup ? "At least 8 characters" : "Your password"}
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
                {loading ? "Working…" : isSignup ? "Create account" : "Sign in"}
                {!loading ? <ArrowRight className="h-3.5 w-3.5" /> : null}
              </button>
            </form>

            {!isSignup ? (
              <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#5f7a6d]">
                  Demo workspace
                </p>
                <p className="mt-1 text-[10px] leading-4 text-[#8fa79c]">
                  maya@marketing.ai · demo1234
                </p>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setEmail("maya@marketing.ai");
                    setPassword("demo1234");
                    void submit("maya@marketing.ai", "demo1234");
                  }}
                  className="mt-2 w-full rounded-lg border border-emerald-300/20 px-3 py-1.5 text-[10px] font-medium text-emerald-200 transition hover:bg-emerald-400/[0.08] disabled:opacity-50"
                >
                  Open the demo workspace
                </button>
              </div>
            ) : null}

            <p className="mt-4 text-center text-[10px] text-[#5f7a6d]">
              {isSignup ? (
                <>
                  Already have an account?{" "}
                  <Link href="/login" className="text-emerald-300 hover:text-emerald-200">
                    Sign in
                  </Link>
                </>
              ) : (
                <>
                  No account yet?{" "}
                  <Link href="/signup" className="text-emerald-300 hover:text-emerald-200">
                    Create one
                  </Link>
                </>
              )}
            </p>
          </div>
          <p className="mt-4 text-center text-[9px] leading-4 text-[#4f675c]">
            Marketing AI is self-hosted. Data stays in this deployment’s SQLite file until you add a
            production database.
          </p>
        </section>
      </div>
    </main>
  );
}
