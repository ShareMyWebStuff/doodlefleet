import Link from "next/link";
import { RequestApprovalForm } from "@/components/seller/approval-forms";
import { getDatabase } from "@/lib/db";
import { getWorkspaceAccess } from "@/lib/workspaces/access";
import { createApprovalRepository } from "@/lib/workspaces/approvals";
import { APPROVAL_STATUS_LABELS as approvalStatusLabel } from "@/lib/workspaces/approval-policy";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export async function ApprovalDraftPanel({ workspaceId, listingId }: { workspaceId: string; listingId: string }) {
  const { user } = await requireWorkspacePageSession();
  const database = getDatabase();
  const access = await getWorkspaceAccess(database, user, workspaceId);
  if (access.role === "reviewer") return <section className="mt-6 rounded-xl border bg-card p-6">
    <h2 className="text-xl font-semibold">Title approvals</h2>
    <p className="mt-3 text-sm text-muted-foreground">You can decide a title version only when the owner explicitly authorises you for that request.</p>
    <Link prefetch={false} href={`/workspaces/${workspaceId}/approvals`} className="mt-3 inline-flex min-h-11 items-center text-primary underline underline-offset-4">Open your approval requests</Link>
  </section>;
  const options = await createApprovalRepository(database).options(user, workspaceId, listingId);
  const current = options.currentRequest;
  return <section className="mt-6 rounded-xl border bg-card p-6" aria-labelledby="title-approval-heading">
    <h2 id="title-approval-heading" className="text-xl font-semibold">Title approval · Version {options.listing.titleVersion}</h2>
    <p className="mt-3 font-medium">{approvalStatusLabel[options.currentStatus] ?? options.currentStatus}</p>
    <p className="mt-3 [overflow-wrap:anywhere]">Current wording: <strong>{options.listing.title}</strong></p>
    <p className="mt-3 text-sm text-muted-foreground">Approval records consent to a specific title version. It does not publish a listing or contact a marketplace.</p>
    {current && <p className="mt-4"><Link prefetch={false} href={`/workspaces/${workspaceId}/approvals/${current.id}`} className="text-primary underline underline-offset-4">Open version {current.titleVersion} request</Link></p>}
    {options.currentStatus === "changes_requested" && <p className="mt-4 text-sm">Read the correction reason, revise and save the title, then request approval of the new version.</p>}
    {options.currentStatus === "superseded" && <p className="mt-4 text-sm">This request is no longer active. Revise and save the draft title to submit a new version.</p>}
    {options.currentStatus === "needs_review" && <RequestApprovalForm key={`${listingId}:${options.listing.titleVersion}`} workspaceId={workspaceId} listingId={listingId} titleVersion={options.listing.titleVersion} approvers={options.approvers} ownerId={access.ownerId} isOwner={access.role === "owner"} />}
    <Link prefetch={false} href={`/workspaces/${workspaceId}/approvals?view=history`} className="mt-4 inline-flex min-h-11 items-center text-primary underline underline-offset-4">Decision history</Link>
  </section>;
}
