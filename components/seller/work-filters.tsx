import Link from "next/link";
import { Button } from "@/components/ui/button";
import { TASK_STATUSES, TASK_STATUS_LABELS, taskQueryString, type TaskFilters, type TaskView } from "@/lib/workspaces/task-policy";

const views: { id: TaskView; label: string }[] = [
  { id: "all", label: "All work" }, { id: "mine", label: "Assigned to me" }, { id: "unassigned", label: "Unassigned" },
  { id: "overdue", label: "Overdue" }, { id: "waiting", label: "Waiting on client" },
];

export function WorkViewTabs({ workspaceId, filters }: { workspaceId: string; filters: TaskFilters }) {
  return <nav aria-label="Work views" className="my-5"><ul className="flex flex-wrap gap-2">{views.map((view) => {
    const query = taskQueryString({ ...filters, view: view.id });
    return <li key={view.id}><Link prefetch={false} href={`/workspaces/${workspaceId}/work${query ? `?${query}` : ""}`} aria-current={filters.view === view.id ? "page" : undefined} className="inline-flex min-h-11 items-center rounded-lg border px-3 py-2 text-sm hover:bg-accent aria-[current]:border-primary aria-[current]:bg-accent">{view.label}</Link></li>;
  })}</ul></nav>;
}

export function WorkFilterForm({ workspaceId, filters, assignees }: { workspaceId: string; filters: TaskFilters; assignees: { id: string; name: string }[] }) {
  const input = "mt-2 min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-base";
  return <form action={`/workspaces/${workspaceId}/work`} method="get" className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2 lg:grid-cols-5">
    <input type="hidden" name="view" value={filters.view} />
    <label className="text-sm font-medium">Assignee<select name="assignee" defaultValue={filters.assignee ?? ""} className={input}>
      <option value="">All assignees</option>
      {filters.assignee && !assignees.some((person) => person.id === filters.assignee) && <option value={filters.assignee}>Selected assignee (access unavailable)</option>}
      {assignees.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
    </select></label>
    <label className="text-sm font-medium">Status<select name="status" defaultValue={filters.status ?? ""} className={input}><option value="">All statuses</option>{TASK_STATUSES.map((status) => <option key={status} value={status}>{TASK_STATUS_LABELS[status]}</option>)}</select></label>
    <label className="text-sm font-medium">Due from<input type="date" name="dueFrom" defaultValue={filters.dueFrom ?? ""} className={input} /></label>
    <label className="text-sm font-medium">Due through<input type="date" name="dueTo" defaultValue={filters.dueTo ?? ""} className={input} /></label>
    <div className="flex flex-wrap items-end gap-3"><Button type="submit" variant="outline" className="min-h-11">Apply filters</Button><Link href={`/workspaces/${workspaceId}/work`} className="inline-flex min-h-11 items-center text-sm text-primary underline underline-offset-4">Clear</Link></div>
  </form>;
}

export function WorkFilterError({ workspaceId, message }: { workspaceId: string; message: string }) {
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
    <h1 className="text-3xl font-semibold">Check your work filters</h1><p role="alert" className="mt-4 text-destructive">{message}</p>
    <Link href={`/workspaces/${workspaceId}/work`} className="mt-4 inline-flex min-h-11 items-center text-primary underline underline-offset-4">Open all work</Link>
  </main>;
}
