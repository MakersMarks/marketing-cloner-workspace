"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Crown, PenLine, RefreshCw, Trash2, UserPlus } from "lucide-react";
import { Avatar, Panel, SectionHead } from "./ui";

type TeamRole = "owner" | "editor";

type Member = {
  id: string;
  name: string;
  email: string;
  role: TeamRole;
  createdAt: string;
};

type Invite = {
  token: string;
  email: string;
  role: TeamRole;
  createdAt: string;
  expiresAt: string;
  link: string;
};

type Reply = {
  ok: boolean;
  error?: string;
  message?: string;
  role?: TeamRole;
  members?: Member[];
  invites?: Invite[];
  invite?: Invite;
};

function day(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/**
 * People and roles. Every invite link is a real single-use token made by the server; this panel
 * only displays it and copies it. Editors see the list read-only.
 */
export function Team() {
  const [role, setRole] = useState<TeamRole>("editor");
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  const apply = useCallback((reply: Reply) => {
    if (reply.role) setRole(reply.role);
    if (reply.members) setMembers(reply.members);
    if (reply.invites) setInvites(reply.invites);
  }, []);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/team", { cache: "no-store" });
      const reply = (await response.json().catch(() => ({ ok: false }))) as Reply;
      if (!response.ok || !reply.ok) {
        setError(reply.error ?? "Could not read the team.");
        return;
      }
      apply(reply);
      setError("");
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setLoading(false);
    }
  }, [apply]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/team", { cache: "no-store" });
        const reply = (await response.json().catch(() => ({ ok: false }))) as Reply;
        if (cancelled) return;
        if (!response.ok || !reply.ok) {
          setError(reply.error ?? "Could not read the team.");
          return;
        }
        apply(reply);
        setError("");
      } catch {
        if (!cancelled) setError("Could not reach the server. Try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apply]);

  async function send(payload: Record<string, unknown>, key: string): Promise<Reply | null> {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/team", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const reply = (await response.json().catch(() => ({ ok: false }))) as Reply;
      if (!response.ok || !reply.ok) {
        setError(reply.error ?? "That did not work. Nothing changed.");
        return null;
      }
      apply(reply);
      setNotice(reply.message ?? "Saved.");
      return reply;
    } catch {
      setError("Network error. Nothing changed.");
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function invite() {
    if (!email.trim()) return;
    const reply = await send({ type: "invite", email: email.trim(), role: "editor" }, "invite");
    if (reply) setEmail("");
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      setError("Your browser blocked the clipboard. Select the link and copy it by hand.");
    }
  }

  const owners = members.filter((member) => member.role === "owner").length;
  const isOwner = role === "owner";

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="Access layer"
        title="People and roles."
        note="Two roles only. The owner connects accounts, edits keys and invites people. An editor writes, drafts and schedules."
        action={
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void load();
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-[#d7e8df] transition hover:border-emerald-300/30 hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      {error ? (
        <p role="alert" className="rounded-xl border border-rose-400/25 bg-rose-400/[0.08] px-3 py-2 text-[11px] text-rose-200">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="rounded-xl border border-emerald-300/25 bg-emerald-400/[0.07] px-3 py-2 text-[11px] text-emerald-100">
          {notice}
        </p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Members</h2>
              <p className="text-[11px] text-[#7d968b]">
                {members.length} {members.length === 1 ? "person" : "people"} on this account
              </p>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#5f7a6d]">
              {owners} owner{owners === 1 ? "" : "s"}
            </span>
          </div>

          {loading && members.length === 0 ? (
            <p className="px-4 py-6 text-xs text-[#7d968b]">Reading the team…</p>
          ) : (
            <ul className="divide-y divide-white/[0.05]">
              {members.map((member) => (
                <li key={member.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <Avatar name={member.name} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-white">{member.name}</p>
                    <p className="truncate text-[10px] text-[#7d968b]">{member.email}</p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      member.role === "owner"
                        ? "bg-emerald-400/10 text-emerald-200"
                        : "bg-sky-400/10 text-sky-200"
                    }`}
                  >
                    {member.role === "owner" ? (
                      <Crown className="h-2.5 w-2.5" />
                    ) : (
                      <PenLine className="h-2.5 w-2.5" />
                    )}
                    {member.role}
                  </span>
                  <span className="hidden font-mono text-[9px] text-[#5f7a6d] sm:block">
                    joined {day(member.createdAt)}
                  </span>
                  {isOwner && member.role === "owner" && owners > 1 ? (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        void send({ type: "role", memberId: member.id, role: "editor" }, `role-${member.id}`)
                      }
                      className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] text-[#c7dbd1] transition hover:border-amber-300/30 hover:text-amber-200 disabled:opacity-50"
                    >
                      Make editor
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div className="space-y-4">
          <Panel className="p-4">
            <h2 className="text-sm font-semibold text-white">Invite an editor</h2>
            <p className="mt-1 text-[11px] leading-4 text-[#7d968b]">
              We make a single-use link. Send it yourself. It expires in seven days.
            </p>
            {isOwner ? (
              <form
                className="mt-3 space-y-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void invite();
                }}
              >
                <label className="block">
                  <span className="sr-only">Email address</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    placeholder="teammate@company.com"
                    className="w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white outline-none transition placeholder:text-[#4f675c] focus:border-emerald-300/40"
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-300 px-3 py-2 text-xs font-semibold text-[#04110b] transition hover:bg-emerald-200 disabled:opacity-60"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {busy === "invite" ? "Making link…" : "Make invite link"}
                </button>
              </form>
            ) : (
              <p className="mt-3 rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-[11px] text-[#8fa79c]">
                Only the owner can invite people. You can read the list.
              </p>
            )}
          </Panel>

          <Panel className="overflow-hidden">
            <div className="border-b border-white/[0.06] px-4 py-3">
              <h2 className="text-sm font-semibold text-white">Pending invites</h2>
              <p className="text-[11px] text-[#7d968b]">Unused links that have not expired.</p>
            </div>
            {invites.length === 0 ? (
              <p className="px-4 py-5 text-[11px] text-[#7d968b]">
                {isOwner ? "No pending invites." : "Only the owner sees invite links."}
              </p>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {invites.map((invite) => (
                  <li key={invite.token} className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <p className="min-w-0 flex-1 truncate text-[12px] text-white">{invite.email}</p>
                      <span className="font-mono text-[9px] uppercase tracking-wider text-[#5f7a6d]">
                        expires {day(invite.expiresAt)}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-mono text-[9px] text-[#5f7a6d]">{invite.link}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void copy(invite.link)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[10px] text-[#c7dbd1] transition hover:border-emerald-300/30 hover:text-white"
                      >
                        {copied === invite.link ? (
                          <Check className="h-3 w-3 text-emerald-300" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copied === invite.link ? "Copied" : "Copy link"}
                      </button>
                      {isOwner ? (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void send({ type: "revoke", token: invite.token }, `revoke-${invite.token}`)}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[10px] text-[#8fa79c] transition hover:border-rose-400/30 hover:text-rose-200 disabled:opacity-50"
                        >
                          <Trash2 className="h-3 w-3" />
                          Revoke
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
