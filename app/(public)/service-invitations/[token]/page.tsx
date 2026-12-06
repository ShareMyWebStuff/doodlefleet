import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";

import { AcceptServiceInvitationForm } from "@/components/auth/accept-service-invitation-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignOutButton } from "@/components/sign-out-button";
import { getAuth } from "@/lib/auth";
import { ServiceDeskError } from "@/lib/service-desk/access";
import { getServiceDeskService } from "@/lib/service-desk/runtime";

export const metadata = {
  title: "Service invitation | DoodleFleet", robots: { index: false, follow: false }, referrer: "no-referrer" as const,
};

async function ServiceInvitation({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const service = getServiceDeskService();
  const invitation = await service.previewInvitation(token);
  const linkClass = "font-medium text-primary underline underline-offset-4";
  if (!invitation) return <p role="alert">This invitation is invalid or has been replaced. Contact DoodleFleet for a new invitation.</p>;
  if (invitation.status === "accepted") return <div className="space-y-4"><p>This service invitation has already been accepted.</p><Link href="/dashboard" className={linkClass}>Open your Home</Link></div>;
  if (invitation.status !== "pending") return <p role="alert">This invitation is {invitation.status}. Contact DoodleFleet for a new invitation.</p>;

  const session = await getAuth().api.getSession({ headers: await headers(), query: { disableCookieCache: true } });
  const returnQuery = `returnTo=${encodeURIComponent(`/service-invitations/${token}`)}`;
  const emailMatches = session?.user.email.trim().toLowerCase() === invitation.email.toLowerCase();
  let workspace: { id: string; name: string } | null = null;
  if (session && emailMatches && session.user.emailVerified && !session.user.banned && session.user.role === "seller") {
    try { workspace = await service.merchantWorkspace(session.user); }
    catch (error) {
      if (error instanceof ServiceDeskError) return <p role="alert">{error.message}</p>;
      throw error;
    }
  }

  return <div className="space-y-5">
    <p className="text-xl font-semibold [overflow-wrap:anywhere]">{invitation.merchantName}</p>
    <p className="[overflow-wrap:anywhere]">Invitation for <strong>{invitation.email}</strong>.</p>
    <section aria-labelledby="service-proposal-heading" className="rounded-lg border bg-muted p-4">
      <h2 id="service-proposal-heading" className="font-semibold">Your service proposal</h2>
      <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{invitation.proposalSummary}</p>
    </section>
    <p className="text-sm text-muted-foreground">Expires <time dateTime={invitation.expiresAt.toISOString()}>{invitation.expiresAt.toISOString().replace("T", " ").slice(0, 16)} UTC</time>.</p>
    {!session ? <div className="space-y-3">
      <p>Sign in with the invited email, or create an account and verify it, then return here to accept and link your workspace.</p>
      <p><Link href={`/sign-in?${returnQuery}`} prefetch={false} className={linkClass}>Sign in</Link> · <Link href={`/sign-up?${returnQuery}`} prefetch={false} className={linkClass}>Create account</Link></p>
    </div> : !emailMatches ? <div className="space-y-3">
      <p role="alert" className="[overflow-wrap:anywhere]">You are signed in as {session.user.email}. Sign out, then reopen this invitation and sign in with {invitation.email}.</p>
      <SignOutButton />
    </div> : session.user.banned ? <p role="alert">This account cannot accept service invitations.</p>
      : session.user.role !== "seller" ? <div className="space-y-3"><p role="alert">Use a seller account with the invited email to link your merchant workspace.</p><SignOutButton /></div>
        : !session.user.emailVerified ? <p>Verify your email before accepting. <Link href={`/verify-email?${returnQuery}`} prefetch={false} className={linkClass}>Send verification email</Link></p>
          : <AcceptServiceInvitationForm token={token} workspace={workspace} />}
  </div>;
}

export default function ServiceInvitationPage({ params }: { params: Promise<{ token: string }> }) {
  return <AuthShell title="Your service invitation" description="Review the proposal and link your DoodleFleet workspace when you are ready."><Suspense fallback={<p role="status">Loading service invitation…</p>}><ServiceInvitation params={params} /></Suspense></AuthShell>;
}
