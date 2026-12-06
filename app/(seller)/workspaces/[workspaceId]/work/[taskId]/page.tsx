import { Suspense } from "react";
import { ServiceDeskReturn } from "@/components/assigned-client-work/return-link";
import { withDeskReturnTo } from "@/lib/assigned-client-work/links";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CompleteTaskForm, EditTaskForm, ReopenTaskForm } from "@/components/seller/task-forms";
import { WorkFilterError } from "@/components/seller/work-filters";
import { getDatabase } from "@/lib/db";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { CHECKLIST_ITEMS, parseTaskFilters, taskQueryString, TaskPolicyError, TASK_STATUS_LABELS } from "@/lib/workspaces/task-policy";
import { createTaskRepository } from "@/lib/workspaces/tasks";
import { workspaceHomeHref } from "@/lib/workspaces/home-links";

export const metadata = { title: "Work task | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; taskId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const eventLabels: Record<string, string> = { created: "Task created", updated: "Task updated", assigned: "Assignment updated", status_changed: "Status updated", completed: "Task completed", reopened: "Task reopened" };

async function WorkTask({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId, taskId } = await params;
  const repository = createTaskRepository(getDatabase());
  const data = await (async () => {
    try {
      const options = await repository.options(user, workspaceId, taskId);
      const task = await repository.get(user, workspaceId, taskId);
      const { deskReturnTo, ...workFilters } = await searchParams;
      const query = taskQueryString(parseTaskFilters(workFilters));
      return { ok: true as const, options, task, query, deskReturnTo };
    } catch (error) {
      if (error instanceof TaskPolicyError) return { ok: false as const, error: error.message };
      if (error instanceof WorkspaceAccessError) notFound();
      throw error;
    }
  })();
  if (!data.ok) return <WorkFilterError workspaceId={workspaceId} message={data.error} />;
  const { options, task, query, deskReturnTo } = data;
    if (task.approvalRequest?.subjectKind === "paid_campaign") redirect(withDeskReturnTo(`/workspaces/${workspaceId}/approvals/${task.approvalRequest.id}`, deskReturnTo));
    if (task.approvalRequest?.subjectKind === "marketing_email") redirect(withDeskReturnTo(`/workspaces/${workspaceId}/approvals/${task.approvalRequest.id}`, deskReturnTo));
    if (task.approvalRequest?.subjectKind === "order_refund") redirect(withDeskReturnTo(`/workspaces/${workspaceId}/approvals/${task.approvalRequest.id}`, deskReturnTo));
    if (task.kind === "customer_case") {
      if (!task.customerCase) notFound();
      redirect(withDeskReturnTo(task.customerCase.href, deskReturnTo));
    }
    if (task.kind === "order_hold") {
      if (!task.orderHold) notFound();
      redirect(withDeskReturnTo(task.orderHold.href, deskReturnTo));
    }
    if (task.kind === "launch_checklist") {
      if (!task.launchChecklist) notFound();
      redirect(`${task.launchChecklist.href}${task.approvalRequest?.subjectKind === "launch_spend" ? "#spend" : task.approvalRequest?.subjectKind === "launch_signoff" ? "#sign-off" : "#defects"}`);
    }
    const approvalTask = task.kind === "approval";
    const suffix = query ? `?${query}` : "";
    const taskPath = `/workspaces/${workspaceId}/work/${task.id}${suffix}`;
    const source = CHECKLIST_ITEMS.find((item) => item.id === task.checklistSourceId);
    return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
      <ServiceDeskReturn workspaceId={workspaceId} merchantName={options.access.name} returnTo={deskReturnTo} />
      <div className="flex flex-wrap gap-5">
        {options.access.role === "cover" ? <Link href={`/workspaces/${workspaceId}/service-cover`} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Cover handover and procedures</Link> : <Link href={workspaceHomeHref(workspaceId, options.access.ownerId, user.id)} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Return to Home</Link>}
        <Link href={`/workspaces/${workspaceId}/work${suffix}`} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Back to My work</Link>
        {task.storefrontPilot && <Link href={task.storefrontPilot.href} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Open owned storefront checks and the next action</Link>}
        {task.ebayPilot && <Link href={task.ebayPilot.href} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Open the shop&apos;s eBay pilot and reconciliation action</Link>}
        {task.briefIssue && <Link href={`/workspaces/${workspaceId}/brand-range/${task.briefIssue.briefId}`} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Return to brief: {task.briefIssue.brief.title}</Link>}
      </div>
      <p className="mt-4 text-sm font-medium text-primary">{approvalTask ? "Approval work item" : task.kind === "social_comment" ? "Social response task" : `${task.checklistSourceId} · ${source?.title ?? "Checklist task"}`}</p>
      <h1 className="mt-3 text-3xl font-semibold [overflow-wrap:anywhere]">{task.title}</h1>
      <p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {options.access.name}</p>
      <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-4 text-sm">
        <div><dt className="text-muted-foreground">Status</dt><dd className="mt-1 font-medium">{TASK_STATUS_LABELS[task.status]}</dd></div>
        <div><dt className="text-muted-foreground">Assignee</dt><dd className="mt-1 font-medium">{task.assignee?.name ?? "Unassigned"}</dd></div>
        <div><dt className="text-muted-foreground">Due date</dt><dd className="mt-1 font-medium">{task.dueDate ?? "No due date"}</dd></div>
        <div><dt className="text-muted-foreground">Created by</dt><dd className="mt-1 font-medium">{task.creator.name}</dd></div>
      </dl>
      {task.needsReassignment && <p role="status" className="mt-4 rounded-lg border border-destructive/40 p-4 text-sm">The previous assignee no longer has task access. This outstanding task also appears in Unassigned so it can be reassigned.</p>}
      {task.socialPost && <Link href={task.socialPost.href} prefetch={false} className="mt-5 inline-flex min-h-11 scroll-m-6 items-center font-medium text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Open the post and comment for this response</Link>}
      {task.nextAction && <p className="mt-5 max-w-prose whitespace-pre-wrap rounded-lg bg-muted p-4 [overflow-wrap:anywhere]"><strong>Needed next: </strong>{task.nextAction}</p>}
      {task.brandGuideReview && <section className="mt-5 rounded-xl border bg-card p-5" aria-labelledby="task-brand-guide-heading"><h2 id="task-brand-guide-heading" className="text-xl font-semibold">Review against the new brand guide</h2><p className="mt-3 text-sm">Inspect the exact guide assigned to this task, then compare the draft. Completing this task preserves the draft and its existing approval history.</p><Link href={`/workspaces/${workspaceId}/brand-range/guide/${task.brandGuideReview.guideVersionId}`} prefetch={false} className="mt-3 inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Open guide version {task.brandGuideReview.guideVersion.number}: {task.brandGuideReview.guideVersion.title}</Link></section>}
      <p className="mt-5 [overflow-wrap:anywhere]">Related record: {task.serviceQuality ? <Link href={withDeskReturnTo(task.serviceQuality.href, deskReturnTo)} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Dated quality finding and procedure</Link> : task.paidCampaign ? <Link href={withDeskReturnTo(task.paidCampaign.href, deskReturnTo)} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Paid campaign budget and performance review</Link> : task.socialPost ? <Link href={task.socialPost.href} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Social post and comment</Link> : task.catalogueImpact ? <Link prefetch={false} href={task.catalogueImpact.href} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Catalogue change: open the affected record</Link> : task.listing ? <Link prefetch={false} href={`/workspaces/${workspaceId}/listings/${task.listing.id}?returnTo=${encodeURIComponent(taskPath)}`} className="font-medium text-primary underline underline-offset-4">{task.listing.title}</Link> : task.approvalRequest?.supplierSample ? <Link prefetch={false} href={`/workspaces/${workspaceId}/suppliers/options/${task.approvalRequest.supplierSample.optionId}/samples/${task.approvalRequest.supplierSample.id}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Supplier sample: {task.approvalRequest.supplierSample.option.name}</Link> : task.approvalRequest ? <Link prefetch={false} href={`/workspaces/${workspaceId}/approvals/${task.approvalRequest.id}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Related approval</Link> : options.access.role === "cover" ? "This cover grant includes the task and its evidence only." : "Draft unavailable"}</p>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <section className="min-w-0 rounded-xl border bg-card p-6" aria-labelledby="progress-heading">
          <h2 id="progress-heading" className="text-xl font-semibold">{approvalTask ? "Approval decision" : task.status === "completed" ? "Completed work" : "Assignment and progress"}</h2>
          {approvalTask ? <div className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">Resolve this work item through the linked approval. Completing a task does not grant approval.</p>
            {task.approvalRequest ? <Link href={`/workspaces/${workspaceId}/approvals/${task.approvalRequest.id}`} prefetch={false} className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4">Open approval request</Link>
              : <p role="status" className="text-sm text-muted-foreground">The linked approval request is unavailable.</p>}
          </div> : task.kind === "paid_review" && task.status === "completed" ? <p className="mt-3 text-sm">This campaign review was closed by its source workflow. Follow the campaign link to recheck the current thresholds.</p> : options.access.role === "cover" && task.status === "completed" ? <p className="mt-3 text-sm">This selected task is completed. Reopening requires an independent operator grant.</p> : task.status === "completed" ? <><p className="mt-3 text-sm text-muted-foreground">Reopen this task to make changes. Previous completion evidence will be retained.</p><ReopenTaskForm workspaceName={options.access.name} key={`${task.id}:${task.version}`} workspaceId={workspaceId} task={task} /></> : <EditTaskForm key={`${task.id}:${task.version}`} workspaceId={workspaceId} workspaceName={options.access.name} task={task} assignees={options.assignees} coverRestricted={options.access.role === "cover"} />}
        </section>
        <section className="min-w-0 rounded-xl border bg-card p-6" aria-labelledby="evidence-heading">
          <h2 id="evidence-heading" className="text-xl font-semibold">Expected evidence</h2>
          <p className="mt-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{task.expectedEvidence}</p>
          <p className="mt-3 text-sm text-muted-foreground">{approvalTask ? "The decision and its evidence are recorded through the linked approval request." : task.evidenceRequired ? "Evidence is required before this task can be completed." : "Evidence is optional for this task."}</p>
          {task.storefrontPilot && <p className="mt-3 text-sm">Resolve the linked storefront check and re-evaluate its source evidence. Ordinary task completion cannot confirm payment, dispatch or merchant acceptance.</p>}
          {task.ebayPilot && <p className="mt-3 text-sm">Reconcile the underlying evidence in the linked pilot and recheck it there. Task completion cannot confirm a financial charge, clear a source hold or authorise eBay rollout.</p>}
          {task.kind === "paid_review" && <p className="mt-3 text-sm">The campaign workflow closes this review when the underlying condition is resolved. Assignment and progress can be recorded here; task completion cannot clear a financial breach or pause an advert.</p>}
          {!approvalTask && task.kind !== "paid_review" && task.kind !== "ebay_pilot" && task.kind !== "storefront_pilot" && task.status !== "completed" && <CompleteTaskForm workspaceName={options.access.name} key={`${task.id}:${task.version}`} workspaceId={workspaceId} task={task} />}
          {task.completions.length > 0 && <div className="mt-6 border-t pt-5"><h3 className="font-semibold">Completion evidence history</h3><ul className="mt-4 space-y-5">{task.completions.map((completion) => <li key={completion.id} className="rounded-lg bg-muted p-4">
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{completion.evidence || "Completed without evidence (optional task)."}</p>
            <p className="mt-3 text-sm text-muted-foreground">Recorded by {completion.actorName} · <time dateTime={completion.createdAt.toISOString()}>{completion.createdAt.toISOString().replace("T", " ").slice(0, 19)} UTC</time></p>
          </li>)}</ul></div>}
        </section>
      </div>
      <section className="mt-6 rounded-xl border bg-card p-6" aria-labelledby="history-heading"><h2 id="history-heading" className="text-xl font-semibold">Task history</h2>
        <ul className="mt-4 space-y-3 text-sm">{task.events.map((event) => <li key={event.id}>{eventLabels[event.event] ?? "Task changed"} · {event.actorName} · <time dateTime={event.createdAt.toISOString()}>{event.createdAt.toISOString().replace("T", " ").slice(0, 19)} UTC</time></li>)}</ul>
      </section>
    </main>;
}

export default function WorkTaskPage(props: Props) {
  return <Suspense fallback={<p role="status" className="p-6">Loading task…</p>}><WorkTask {...props} /></Suspense>;
}
