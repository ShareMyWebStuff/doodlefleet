import { Suspense } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { getHandoverService } from "@/lib/handover/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignOutButton } from "@/components/sign-out-button";
import { artworkLink } from "@/components/artwork/presentation";

export const metadata = { title: "Private handover | DoodleFleet", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
async function Recipient({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const session = await getAuth().api.getSession({ headers: await headers(), query: { disableCookieCache: true } });
  const returnQuery = `returnTo=${encodeURIComponent(`/handover/${token}`)}`;
  if (!session) return <div className="space-y-4"><p>Sign in using the verified account named for this handover, then return here to download it.</p><Link href={`/sign-in?${returnQuery}`} prefetch={false} className={artworkLink}>Sign in to the handover</Link></div>;
  if (!session.user.emailVerified) return <p>Verify your account before downloading. <Link href={`/verify-email?${returnQuery}`} prefetch={false} className={artworkLink}>Verify email</Link></p>;
  const data = await (async () => {
    try { return await getHandoverService().recipient(session.user, token); }
    catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404, 409, 410].includes(error.status)) return null; throw error; }
  })();
  if (!data) return <div className="space-y-4"><p role="alert">This handover is unavailable to this account, expired or closed. Use the named recipient&apos;s verified account or ask the workspace owner for a current link.</p><SignOutButton /></div>;
  return <div className="space-y-4"><h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{data.title}</h2><p className="font-medium">Workspace: {data.workspaceName}</p><p>Private package: {data.byteSize} bytes. Link expires {data.expiresAt.toISOString()}.</p><p className="text-sm [overflow-wrap:anywhere]">Package SHA-256: {data.sha256}</p><p className="text-sm">The archive includes its record-to-file manifest and checksums. Downloading does not close the handover.</p><a href={`/api/handover/download?token=${encodeURIComponent(token)}`} className={artworkLink}>Download private handover package</a></div>;
}
export default function HandoverRecipientPage({ params }: { params: Promise<{ token: string }> }) {
  return <AuthShell title="Your private handover" description="Only the named verified account can download this workspace package."><Suspense fallback={<p role="status">Checking the private handover...</p>}><Recipient params={params} /></Suspense></AuthShell>;
}
