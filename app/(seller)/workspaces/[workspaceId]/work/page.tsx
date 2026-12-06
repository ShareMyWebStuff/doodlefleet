import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CreateTaskForm } from "@/components/seller/task-forms";
import { WorkFilterError, WorkFilterForm, WorkViewTabs } from "@/components/seller/work-filters";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { OwnerApprovalNotifications } from "@/components/seller/approval-notifications";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { isTaskOverdue, parseTaskFilters, taskQueryString, TaskPolicyError, TASK_STATUS_LABELS } from "@/lib/workspaces/task-policy";
import { createTaskRepository } from "@/lib/workspaces/tasks";
import { getServicePlanService } from "@/lib/service-plans/runtime";

export const metadata = { title: "My work | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

async function MyWork({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId } = await params;
  const database = getDatabase();
  const repository = createTaskRepository(database);
  const data = await (async () => {
    try {
      const options = await repository.options(user, workspaceId);
      const filters = parseTaskFilters(await searchParams);
      const result = await repository.list(user, workspaceId, filters);
      const workspaces = (await listAccessibleWorkspaces(database, user, { includeCover: true })).filter((workspace) => workspace.role !== "reviewer");
      const servicePlanAccess = await getServicePlanService().navigation(user);
      return { ok: true as const, options, filters, result, workspaces, servicePlanAccess };
    } catch (error) {
      if (error instanceof TaskPolicyError) return { ok: false as const, error: error.message };
      if (error instanceof WorkspaceAccessError) notFound();
      throw error;
    }
  })();
  if (!data.ok) return <WorkFilterError workspaceId={workspaceId} message={data.error} />;
  const { options, filters, result, workspaces, servicePlanAccess } = data;
    const servicePlanHref = servicePlanAccess.hasPlans && (servicePlanAccess.isRepresentative || servicePlanAccess.workspaceIds.includes(workspaceId))
      ? `/work/service-plan${servicePlanAccess.isRepresentative ? "" : `?workspace=${encodeURIComponent(workspaceId)}`}` : null;
    const query = taskQueryString(filters);
    const suffix = query ? `?${query}` : "";
    const queuePath = `/workspaces/${workspaceId}/work${suffix}`;
    const assignees = [...new Map([...options.assignees, ...result.tasks.flatMap((task) => task.assignee ? [task.assignee] : [])].map((person) => [person.id, person])).values()];
    const now = new Date();
    return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
      <p className="text-sm font-medium text-primary">Work</p><h1 className="mt-3 text-3xl font-semibold">My work</h1>
      <p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {options.access.name}</p>
      <p className="mt-2 text-sm text-muted-foreground">Workspace owner: {options.assignees.find((person) => person.id === options.access.ownerId)?.name ?? "Owner"}. Each task has its own assignee.</p>
      <WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="work" />
      <div className="flex flex-wrap gap-5">{options.access.role === "owner" && <Link prefetch={false} href={`/workspaces/${workspaceId}/shops`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Shops</Link>}{options.access.role === "owner" && <Link prefetch={false} href={`/workspaces/${workspaceId}/shop-checklists`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Shop checks</Link>}{options.access.role !== "cover" && <><Link prefetch={false} href={`/workspaces/${workspaceId}/brand-range`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Brand and range</Link><Link href={`/workspaces/${workspaceId}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Workspace drafts</Link><Link prefetch={false} href={`/workspaces/${workspaceId}/approvals`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Approvals</Link>{servicePlanHref && <Link prefetch={false} href={servicePlanHref} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Service plan</Link>}<a href="#create-task" className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Create from a checklist</a></>}{(options.access.role === "owner" || options.access.role === "cover" || servicePlanAccess.isRepresentative) && <Link href={`/workspaces/${workspaceId}/service-cover`} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Service cover and handover</Link>}</div>
      {options.access.role !== "cover" && <OwnerApprovalNotifications workspaceId={workspaceId} />}
      <WorkViewTabs workspaceId={workspaceId} filters={filters} />
      <WorkFilterForm key={`${workspaceId}:${query}`} workspaceId={workspaceId} filters={filters} assignees={assignees} />
      <p className="mt-3 text-sm text-muted-foreground">Dates follow Europe/London. A task due today becomes overdue tomorrow; completed tasks are excluded.</p>
      <section className="mt-6 rounded-xl border bg-card p-4 sm:p-6" aria-labelledby="work-heading">
        <h2 id="work-heading" className="text-xl font-semibold">{result.filteredCount} {result.filteredCount === 1 ? "task" : "tasks"}</h2>
        {result.totalCount === 0 ? <p className="mt-4 text-muted-foreground">{options.access.role === "cover" ? "No work is currently included in your cover assignment." : "Your work queue is empty. Select a checklist item and a draft below to create your first task."}</p>
          : result.filteredCount === 0 ? <p className="mt-4 text-muted-foreground">No tasks match these filters. <Link href={`/workspaces/${workspaceId}/work`} className="text-primary underline underline-offset-4">Show all work</Link>.</p>
          : <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[45rem] text-left text-sm">
            <caption className="sr-only">Tasks in {options.access.name}</caption>
            <thead><tr className="border-b">{["Task", "Assignee", "Due date", "Status / next action", "Related item"].map((heading) => <th scope="col" key={heading} className="px-3 py-3 font-semibold">{heading}</th>)}</tr></thead>
            <tbody>{result.tasks.map((task) => <tr key={task.id} className="border-b last:border-0">
              <th scope="row" className="max-w-xs px-3 py-4 font-medium [overflow-wrap:anywhere]"><Link prefetch={false} href={`/workspaces/${workspaceId}/work/${task.id}${suffix}`} className="inline-block py-2 text-primary underline underline-offset-4">{task.title}</Link><p className="mt-1 text-xs text-muted-foreground">{task.kind === "customer_case" ? "Customer case follow-up" : task.kind === "approval" ? "Approval request" : `Checklist ${task.checklistSourceId}`}</p></th>
              <td className="px-3 py-4">{task.assignee?.name ?? "Unassigned"}{task.needsReassignment && <p className="mt-1 text-sm text-destructive">Access unavailable — needs reassignment</p>}</td>
              <td className="whitespace-nowrap px-3 py-4">{task.dueDate ? <time dateTime={task.dueDate}>{task.dueDate}</time> : "No due date"}{isTaskOverdue(task, now) && <p className="mt-1 text-destructive">Overdue</p>}</td>
              <td className="max-w-xs px-3 py-4 [overflow-wrap:anywhere]">{TASK_STATUS_LABELS[task.status]}{task.nextAction && <p className="mt-2 text-muted-foreground">Next: {task.nextAction}</p>}</td>
              <td className="max-w-xs px-3 py-4 [overflow-wrap:anywhere]">{task.serviceQuality ? <Link prefetch={false} href={task.serviceQuality.href} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Quality finding and operating procedure</Link> : task.customerCase ? <Link prefetch={false} href={task.customerCase.href} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Private customer case</Link> : task.catalogueImpact ? <Link prefetch={false} href={task.catalogueImpact.href} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Catalogue change: open the affected record</Link> : task.listing ? <Link prefetch={false} href={`/workspaces/${workspaceId}/listings/${task.listing.id}?returnTo=${encodeURIComponent(queuePath)}`} className="inline-block py-2 text-primary underline underline-offset-4">{task.listing.title}</Link> : task.approvalRequest?.supplierSample ? <Link prefetch={false} href={`/workspaces/${workspaceId}/suppliers/options/${task.approvalRequest.supplierSample.optionId}/samples/${task.approvalRequest.supplierSample.id}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Supplier sample: {task.approvalRequest.supplierSample.option.name}</Link> : task.approvalRequest ? <Link prefetch={false} href={`/workspaces/${workspaceId}/approvals/${task.approvalRequest.id}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Related approval</Link> : options.access.role === "cover" ? "Covered task only" : "Draft unavailable"}</td>
            </tr>)}</tbody>
          </table></div>}
      </section>
      {options.access.role !== "cover" && <section id="create-task" tabIndex={-1} className="mt-6 max-w-2xl scroll-mt-6 rounded-xl border bg-card p-6" aria-labelledby="create-task-heading">
        <h2 id="create-task-heading" className="text-xl font-semibold">Create a checklist task</h2>
        <p className="mt-2 text-sm text-muted-foreground">Choose a checklist item to start. Tasks are created only when you submit this form.</p>
        {options.drafts.length ? <CreateTaskForm key={workspaceId} workspaceId={workspaceId} workspaceName={options.access.name} assignees={options.assignees} drafts={options.drafts} returnTo={queuePath} /> : <p className="mt-4">Create a draft in <Link href={`/workspaces/${workspaceId}`} className="text-primary underline underline-offset-4">this workspace</Link> first.</p>}
      </section>}
    </main>;
}

export default function MyWorkPage(props: Props) {
  return <Suspense fallback={<p role="status" className="p-6">Loading your work…</p>}><MyWork {...props} /></Suspense>;
}
