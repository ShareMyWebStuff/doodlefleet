import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OwnerApprovalNotifications } from "@/components/seller/approval-notifications";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { getDatabase } from "@/lib/db";
import { getWorkspaceAccess, listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { createApprovalRepository } from "@/lib/workspaces/approvals";
import { APPROVAL_STATUS_LABELS as approvalStatusLabel } from "@/lib/workspaces/approval-policy";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Approvals | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<{ view?: string | string[] }> };
const views = [{ value: "mine", label: "Awaiting my decision" }, { value: "history", label: "Decision history" }, { value: "all", label: "All requests" }];

async function Approvals({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId } = await params;
  const database = getDatabase();
  const data = await (async () => {
    try {
      const access = await getWorkspaceAccess(database, user, workspaceId);
      const search = await searchParams;
      const view = search.view ?? (access.role === "operator" ? "all" : "mine");
      if (typeof view !== "string" || !views.some((candidate) => candidate.value === view)) return { ok: false as const, message: "Choose a valid approval view." };
      const result = await createApprovalRepository(database).list(user, workspaceId, { view });
      const workspaces = await listAccessibleWorkspaces(database, user);
      return { ok: true as const, access, view, requests: result.requests, workspaces };
    } catch (error) {
      if (error instanceof WorkspaceAccessError && error.status === 400) return { ok: false as const, message: error.message };
      if (error instanceof WorkspaceAccessError) notFound();
      throw error;
    }
  })();
  if (!data.ok) return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8"><p role="alert">{data.message}</p><Link href={`/workspaces/${workspaceId}/approvals`} className="mt-4 inline-block text-primary underline">Open approvals</Link></main>;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
    <p className="text-sm font-medium text-primary">Work</p><h1 className="mt-3 text-3xl font-semibold">Approvals</h1>
    <p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p>
    <p className="mt-2 text-sm text-muted-foreground">Review exact submitted titles, personalisation policies, sample spend, supplier quality evidence, SKU pricing and calendar creative.</p>
    <WorkspacePicker workspaces={data.workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="approvals" />
    <div className="flex flex-wrap gap-5"><Link href={`/workspaces/${workspaceId}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Workspace drafts</Link>{data.access.role !== "reviewer" && <Link href={`/workspaces/${workspaceId}/work`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">My work</Link>}</div>
    <nav aria-label="Approval views" className="my-5"><ul className="flex flex-wrap gap-2">{views.map((view) => <li key={view.value}><Link href={`/workspaces/${workspaceId}/approvals?view=${view.value}`} prefetch={false} aria-current={view.value === data.view ? "page" : undefined} className="inline-flex min-h-11 items-center rounded-lg border px-3 py-2 text-sm hover:bg-accent aria-[current]:border-primary aria-[current]:bg-accent">{view.label}</Link></li>)}</ul></nav>
    {data.access.role === "owner" && <OwnerApprovalNotifications workspaceId={workspaceId} />}
    <section className="rounded-xl border bg-card p-5" aria-labelledby="requests-heading"><h2 id="requests-heading" className="text-xl font-semibold">{views.find((view) => view.value === data.view)?.label}</h2>
      {!data.requests.length ? <p className="mt-4 text-muted-foreground">{data.view === "mine" ? "No requests are awaiting your decision." : "No approval requests in this view."}</p> : <ul className="mt-4 divide-y">{data.requests.map((request) => <li key={request.id} className="space-y-3 py-5">
        <Link prefetch={false} href={`/workspaces/${workspaceId}/approvals/${request.id}?view=${data.view}`} className="inline-block py-2 font-semibold text-primary underline underline-offset-4 [overflow-wrap:anywhere]">{request.submittedTitle} · {request.paidCampaign ? `Paid plan revision ${request.titleVersion}` : request.marketingEmail ? `Email revision ${request.titleVersion}` : request.campaignEntry ? `Calendar creative revision ${request.titleVersion}` : request.customerReplacement ? `Replacement revision ${request.titleVersion}` : request.subjectKind === "listing_publication" ? "Publication sign-off" : request.pricing ? `Pricing revision ${request.pricing.revision}` : request.supplier ? `${request.subjectKind === "supplier_spend" ? "Sample spend" : "Quality inspection"} revision ${request.supplier.revision}` : request.personalisation ? `Design and policy revision ${request.personalisation.revision}` : `Version ${request.titleVersion}`}</Link>
        <p className="text-sm">{approvalStatusLabel[request.status] ?? request.status} · Requested by {request.requester.name} · Approver: {request.approver.name}</p>
        <p className="text-sm text-muted-foreground">Due <time dateTime={request.dueDate}>{request.dueDate}</time></p>
        {request.decision?.reason && <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{request.decision.reason}</p>}
      </li>)}</ul>}
    </section>
  </main>;
}

export default function ApprovalsPage(props: Props) {
  return <Suspense fallback={<p role="status" className="p-6">Loading approvals…</p>}><Approvals {...props} /></Suspense>;
}
