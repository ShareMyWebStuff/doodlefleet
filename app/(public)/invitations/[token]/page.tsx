import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { AuthShell } from "@/components/auth/auth-shell";
import { AcceptInvitationForm } from "@/components/auth/accept-invitation-form";
import { getInvitationService } from "@/lib/workspaces/runtime";
import { SignOutButton } from "@/components/sign-out-button";

export const metadata = { title: "Workspace invitation | DoodleFleet", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

async function Invitation({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invitation = await getInvitationService().preview(token);
  if (!invitation) return <p role="alert">This invitation is invalid or has been replaced. Ask the workspace owner for a new link.</p>;
  if (invitation.status !== "pending") return <p role="alert">This invitation is {invitation.status}. Ask the workspace owner for a new invitation if you need access.</p>;
  const session = await getAuth().api.getSession({ headers: await headers(), query: { disableCookieCache: true } });
  const returnQuery = `returnTo=${encodeURIComponent(`/invitations/${token}`)}`;
  const linkClass = "font-medium text-primary underline underline-offset-4";
  const emailMatches = session?.user.email.trim().toLowerCase() === invitation.email;
  return <div className="space-y-5">
    <p className="text-xl font-semibold [overflow-wrap:anywhere]">{invitation.workspaceName}</p>
    <p className="[overflow-wrap:anywhere]">Invitation for <strong>{invitation.email}</strong> as {invitation.role}.</p>
    <p className="text-sm leading-relaxed text-muted-foreground">{invitation.role === "operator" ? "You may view, create and edit draft listings." : "You may view draft listings."} This invitation does not grant publishing, member management, spending, refunds, credentials or buyer/order access.</p>
    <p className="text-sm text-muted-foreground">Expires {invitation.expiresAt.toISOString().replace("T", " ").slice(0, 16)} UTC.</p>
    {!session ? <div className="space-y-3"><p>Sign in with the invited email, or create an account and verify it, then return here to accept.</p><p><Link prefetch={false} href={`/sign-in?${returnQuery}`} className={linkClass}>Sign in</Link> · <Link prefetch={false} href={`/sign-up?${returnQuery}`} className={linkClass}>Create account</Link></p></div>
      : !emailMatches ? <div className="space-y-3"><p role="alert">You are signed in as {session.user.email}. Sign out, then reopen this link and sign in with {invitation.email}.</p><SignOutButton /></div>
      : !session.user.emailVerified ? <p>Verify your email before accepting. <Link prefetch={false} href={`/verify-email?${returnQuery}`} className={linkClass}>Send verification email</Link></p>
      : session.user.banned ? <p role="alert">This account cannot accept invitations.</p>
      : <><p className="text-sm">Signed in as {session.user.email}. Choose Accept invitation to join this workspace.</p><AcceptInvitationForm token={token} /></>}
  </div>;
}

export default function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  return <AuthShell title="You’re invited" description="Review this workspace invitation before accepting."><Suspense fallback={<p role="status">Loading invitation…</p>}><Invitation params={params} /></Suspense></AuthShell>;
}
