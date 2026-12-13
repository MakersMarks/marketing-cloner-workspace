import Link from "next/link";
import { InvitePanel } from "@/components/auth/InvitePanel";
import { inviteByToken } from "@/lib/server/team";
import "../../hub/hub.css";

export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = inviteByToken(token);

  return (
    <main className="hub-root relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-10">
      <div className="hub-grid" aria-hidden="true" />
      <section className="relative z-10 w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#0a0f0c]/90 p-6 shadow-[0_30px_80px_rgba(0,0,0,0.45)] backdrop-blur-xl sm:p-7">
        <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-emerald-300/80">
          Marketing AI · invite
        </p>
        {invite.ok ? (
          <InvitePanel token={invite.token} email={invite.email} />
        ) : (
          <div className="mt-3">
            <h1 className="text-xl font-semibold tracking-tight text-white">This link cannot be used</h1>
            <p className="mt-2 text-sm leading-6 text-[#c7dbd1]">{invite.reason}</p>
            <Link
              href="/login"
              className="mt-5 inline-flex rounded-lg bg-emerald-300 px-3.5 py-2 text-xs font-semibold text-[#04110b] transition hover:bg-emerald-200"
            >
              Go to sign in
            </Link>
          </div>
        )}
      </section>
    </main>
  );
}
