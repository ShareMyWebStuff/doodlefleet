import { RecordedBrandGuide } from "@/components/brand-guides/context";
import { ServiceDeskReturn } from "@/components/assigned-client-work/return-link";
import { withDeskReturnTo } from "@/lib/assigned-client-work/links";
import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApprovalDecisionForm, AuthoriseApproverForm } from "@/components/seller/approval-forms";
import { PricingApprovalReview } from "@/components/pricing/approval-review";
import { getPricingService } from "@/lib/pricing/runtime";
import { SupplierApprovalReview } from "@/components/suppliers/approval-review";
import { getSupplierService } from "@/lib/suppliers/runtime";
import { PersonalisationApprovalReview } from "@/components/personalisation/approval-review";
import { getPersonalisationService } from "@/lib/personalisation/runtime";
import { getDatabase } from "@/lib/db";
import { getWorkspaceAccess, WorkspaceAccessError } from "@/lib/workspaces/access";
import { createApprovalRepository } from "@/lib/workspaces/approvals";
import { APPROVAL_STATUS_LABELS as approvalStatusLabel, isLaunchApprovalSubject } from "@/lib/workspaces/approval-policy";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { workspaceHomeHref } from "@/lib/workspaces/home-links";

export const metadata = { title: "Review an approval | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; requestId: string }>; searchParams: Promise<{ view?: string | string[]; deskReturnTo?: string | string[] }> };

async function Review({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId, requestId } = await params;
  const query = await searchParams;
  const repository = createApprovalRepository(getDatabase());
  const data = await (async () => {
    try {
      const access = await getWorkspaceAccess(getDatabase(), user, workspaceId);
      const view = query.view ?? (access.role === "operator" ? "all" : "mine");
      if (typeof view !== "string" || !["all", "mine", "history"].includes(view)) throw new WorkspaceAccessError(400, "Choose a valid approval view.");
      const request = await repository.get(user, workspaceId, requestId);
      const options = request.paidCampaign || request.marketingEmail || request.campaignEntry || request.customerReplacement || request.orderRefund ? null : request.canAuthorize ? request.pricing ? await getPricingService().options(user, workspaceId) : request.supplier ? await getSupplierService().options(user, workspaceId) : request.subjectKind === "personalisation" ? await getPersonalisationService().options(user, workspaceId, { listingId: request.listingId ?? undefined }) : await repository.options(user, workspaceId, request.listingId ?? "") : null;
      return { access, request, options, view };
    } catch (error) {
      if (error instanceof WorkspaceAccessError) notFound();
      throw error;
    }
  })();
  const { access, request, options, view } = data;
  if (request.paidCampaign) redirect(withDeskReturnTo(request.paidCampaign.href, query.deskReturnTo));
  if (request.marketingEmail) redirect(withDeskReturnTo(request.marketingEmail.href, query.deskReturnTo));
  if (request.campaignEntry) redirect(withDeskReturnTo(request.campaignEntry.href, query.deskReturnTo));
  if (request.customerReplacement) redirect(withDeskReturnTo(request.customerReplacement.href, query.deskReturnTo));
  if (request.orderRefund) redirect(withDeskReturnTo(request.orderRefund.href, query.deskReturnTo));
  if (isLaunchApprovalSubject(request.subjectKind)) {
    if (!request.launch) notFound();
    redirect(`${request.launch.href}${request.subjectKind === "launch_spend" ? "#spend" : "#sign-off"}`);
  }
  if (request.subjectKind === "listing_publication" && request.listingId) redirect(withDeskReturnTo(`/workspaces/${workspaceId}/listings/${request.listingId}/publication/history/${request.id}`, query.deskReturnTo));
  if (request.pricing) return <PricingApprovalReview deskReturnTo={query.deskReturnTo} workspaceId={workspaceId} request={request} access={access} view={view} approvers={options?.approvers ?? []} />;
  if (request.supplier) return <SupplierApprovalReview deskReturnTo={query.deskReturnTo} workspaceId={workspaceId} request={request} access={access} view={view} approvers={options?.approvers ?? []} />;
  if (request.subjectKind === "personalisation" && request.personalisation) return <PersonalisationApprovalReview deskReturnTo={query.deskReturnTo} workspaceId={workspaceId} userId={user.id} access={access} request={request} view={view} approvers={options?.approvers ?? []} />;
  const isCurrent = request.currentTitleVersion === request.titleVersion;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
    <ServiceDeskReturn workspaceId={workspaceId} merchantName={access.name} returnTo={query.deskReturnTo} />
    <div className="flex flex-wrap gap-5">
      <Link href={workspaceHomeHref(workspaceId, access.ownerId, user.id)} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Return to Home</Link>
      <Link href={`/workspaces/${workspaceId}/approvals?view=${view}`} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Back to Approvals</Link>
    </div>
    <p className="mt-4 text-sm font-medium text-primary">{access.name} · Listing title approval</p>
    <h1 className="mt-3 text-3xl font-semibold">Review version {request.titleVersion}</h1>
    <p className="mt-3 font-medium">{approvalStatusLabel[request.status] ?? request.status}</p>
    {!isCurrent && <p role="status" className="mt-4 rounded-lg border bg-muted p-4">This is a historical version. The live title has changed to version {request.currentTitleVersion}; this request does not approve the new wording.</p>}
    <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-4 text-sm"><div><dt className="text-muted-foreground">Requested by</dt><dd className="mt-1 font-medium">{request.requester.name}</dd></div><div><dt className="text-muted-foreground">Named approver</dt><dd className="mt-1 font-medium">{request.approver.name}</dd></div><div><dt className="text-muted-foreground">Due date</dt><dd className="mt-1 font-medium"><time dateTime={request.dueDate}>{request.dueDate}</time></dd></div></dl>
    <RecordedBrandGuide guide={request.brandGuide} />
    <section className="mt-6 rounded-xl border bg-card p-6" aria-labelledby="summary-heading"><h2 id="summary-heading" className="text-xl font-semibold">Change summary</h2><p className="mt-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{request.changeSummary}</p></section>
    <div className="mt-6 grid gap-5 md:grid-cols-2">
      <section className="rounded-xl border bg-card p-6" aria-labelledby="previous-heading"><h2 id="previous-heading" className="text-lg font-semibold">Previous wording</h2><p className="mt-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{request.previousTitle ?? "No earlier wording was recorded."}</p></section>
      <section className="rounded-xl border border-primary bg-card p-6" aria-labelledby="proposed-heading"><h2 id="proposed-heading" className="text-lg font-semibold">Submitted wording · Version {request.titleVersion}</h2><p className="mt-3 whitespace-pre-wrap text-xl font-medium [overflow-wrap:anywhere]">{request.submittedTitle}</p></section>
    </div>
    <p className="mt-5 text-sm text-muted-foreground">This snapshot stays unchanged when the live draft is edited. A decision records consent to this wording and makes no marketplace call.</p>
    <div className="mt-5 flex flex-wrap gap-5">{request.currentTitle !== null ? <Link prefetch={false} href={`/workspaces/${workspaceId}/listings/${request.listingId}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Open the live draft</Link> : <span className="inline-flex min-h-11 items-center text-muted-foreground">Live draft unavailable</span>}{access.role !== "reviewer" && <Link prefetch={false} href={`/workspaces/${workspaceId}/work/${request.taskId}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Linked work item</Link>}</div>
    {request.status === "changes_requested" && isCurrent && <p className="mt-4 rounded-lg bg-muted p-4">Next action for {request.requester.name}: revise the live draft using the correction reason, save it and request approval of the new version.</p>}
    {request.decision && <section className="mt-6 rounded-xl border bg-card p-6" aria-labelledby="decision-heading"><h2 id="decision-heading" className="text-xl font-semibold">Recorded decision</h2><p className="mt-3 font-medium">{approvalStatusLabel[request.decision.decision]} · Version {request.titleVersion}</p><p className="mt-2 text-sm">{request.decision.actorName} · <time dateTime={request.decision.createdAt.toISOString()}>{request.decision.createdAt.toISOString().replace("T", " ").slice(0, 19)} UTC</time></p><p className="mt-4 whitespace-pre-wrap [overflow-wrap:anywhere]">{request.decision.reason || "No approval note supplied."}</p></section>}
    {request.canDecide && <section className="mt-6 max-w-2xl rounded-xl border bg-card p-6" aria-labelledby="save-decision-heading"><h2 id="save-decision-heading" className="text-xl font-semibold">Decide this version</h2><ApprovalDecisionForm key={`${request.id}:${request.approver.id}`} workspaceId={workspaceId} workspaceName={access.name} requestId={request.id} titleVersion={request.titleVersion} proposedTitle={request.submittedTitle} /></section>}
    {options && request.canAuthorize && <section className="mt-6 max-w-2xl rounded-xl border bg-card p-6" aria-labelledby="authority-heading"><h2 id="authority-heading" className="text-xl font-semibold">Authorise the named approver</h2><AuthoriseApproverForm key={`${request.id}:${request.approver.id}`} workspaceId={workspaceId} workspaceName={access.name} requestId={request.id} approverId={request.approver.id} approvers={options.approvers} /></section>}
    {request.events.length > 0 && <section className="mt-6 rounded-xl border bg-card p-6" aria-labelledby="history-heading"><h2 id="history-heading" className="text-xl font-semibold">Request history</h2><ul className="mt-4 space-y-3 text-sm">{request.events.map((event) => <li key={event.id}>{event.event.replaceAll("_", " ")} · {event.actorName} · <time dateTime={event.createdAt.toISOString()}>{event.createdAt.toISOString().replace("T", " ").slice(0, 19)} UTC</time></li>)}</ul></section>}
  </main>;
}

export default function ApprovalReviewPage(props: Props) {
  return <Suspense fallback={<p role="status" className="p-6">Loading submitted version…</p>}><Review {...props} /></Suspense>;
}
