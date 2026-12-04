"use client";

import { useActionState, useState } from "react";
import { createChecklistTask, saveTaskInContext, completeTaskInContext, reopenTaskInContext, type TaskFormState } from "@/app/(seller)/workspaces/[workspaceId]/work/actions";
import { Button } from "@/components/ui/button";
import { CHECKLIST_ITEMS, TASK_STATUSES, TASK_STATUS_LABELS } from "@/lib/workspaces/task-policy";

const inputClass = "mt-2 min-h-12 w-full rounded-lg border border-input bg-background px-3 py-2 text-base disabled:opacity-60";
type Assignee = { id: string; name: string };
type TaskValues = { title: string; expectedEvidence: string; evidenceRequired: boolean; assigneeId: string; dueDate: string };

function Feedback({ state }: { state: TaskFormState }) {
  return <>{state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}{state.success && <p role="status" className="text-sm text-muted-foreground">{state.success}</p>}</>;
}

function AssigneeField({ assignees, selected, onChange }: { assignees: Assignee[]; selected: string; onChange: (value: string) => void }) {
  return <label className="block text-sm font-medium">Assignee
    <select name="assigneeId" value={assignees.some((person) => person.id === selected) ? selected : ""} onChange={(event) => onChange(event.target.value)} className={inputClass}>
      <option value="">Unassigned</option>
      {assignees.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
    </select>
  </label>;
}

export function CreateTaskForm({ workspaceId, workspaceName, assignees, drafts, returnTo }: {
  workspaceId: string; workspaceName: string; assignees: Assignee[]; drafts: { id: string; title: string }[]; returnTo: string;
}) {
  const [state, action, pending] = useActionState(createChecklistTask, {});
  const [sourceId, setSourceId] = useState<string>(CHECKLIST_ITEMS[0].id);
  const [values, setValues] = useState<TaskValues & { listingId: string }>({
    title: CHECKLIST_ITEMS[0].taskTitle, expectedEvidence: CHECKLIST_ITEMS[0].expectedEvidence,
    evidenceRequired: true, assigneeId: "", dueDate: "", listingId: "",
  });

  function selectSource(id: string) {
    const source = CHECKLIST_ITEMS.find((item) => item.id === id);
    if (!source) return;
    setSourceId(source.id);
    setValues((current) => ({ ...current, title: source.taskTitle, expectedEvidence: source.expectedEvidence }));
  }

  return <form action={action} className="mt-5 space-y-4">
    <input type="hidden" name="workspaceId" value={workspaceId} />
    <input type="hidden" name="returnTo" value={returnTo} />
    <p className="text-sm text-muted-foreground">Creating work in {workspaceName}</p>
    <fieldset disabled={pending} className="space-y-4">
      <label className="block text-sm font-medium">Checklist item
        <select name="checklistSourceId" value={sourceId} onChange={(event) => selectSource(event.target.value)} className={inputClass}>{CHECKLIST_ITEMS.map((item) => <option key={item.id} value={item.id}>{item.id} — {item.title}</option>)}</select>
      </label>
      <div className="space-y-4">
        <label className="block text-sm font-medium">Task title<input name="title" required maxLength={200} value={values.title} onChange={(event) => setValues((current) => ({ ...current, title: event.target.value }))} className={inputClass} /></label>
        <label className="block text-sm font-medium">Expected evidence<textarea name="expectedEvidence" required maxLength={2000} rows={3} value={values.expectedEvidence} onChange={(event) => setValues((current) => ({ ...current, expectedEvidence: event.target.value }))} className={inputClass} /></label>
      </div>
      <label className="block text-sm font-medium">Related draft
        <select name="listingId" required className={inputClass} value={values.listingId} onChange={(event) => setValues((current) => ({ ...current, listingId: event.target.value }))}><option value="" disabled>Select a draft listing</option>{drafts.map((draft) => <option key={draft.id} value={draft.id}>{draft.title}</option>)}</select>
      </label>
      <AssigneeField assignees={assignees} selected={values.assigneeId} onChange={(assigneeId) => setValues((current) => ({ ...current, assigneeId }))} />
      <label className="block text-sm font-medium">Due date<input type="date" name="dueDate" value={values.dueDate} onChange={(event) => setValues((current) => ({ ...current, dueDate: event.target.value }))} className={inputClass} /></label>
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" name="evidenceRequired" checked={values.evidenceRequired} onChange={(event) => setValues((current) => ({ ...current, evidenceRequired: event.target.checked }))} className="size-4" />Require evidence before completion</label>
      <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-11">{pending ? "Creating…" : "Create checklist task"}</Button>
    </fieldset>
    <Feedback state={state} />
  </form>;
}

type EditableTask = {
  id: string; version: number; title: string; expectedEvidence: string; evidenceRequired: boolean;
  dueDate: string | null; status: string; nextAction: string | null; assignee: Assignee | null;
};

function TaskIdentity({ workspaceId, task }: { workspaceId: string; task: { id: string; version: number } }) {
  return <><input type="hidden" name="workspaceId" value={workspaceId} /><input type="hidden" name="id" value={task.id} /><input type="hidden" name="version" value={task.version} /></>;
}

export function EditTaskForm({ workspaceId, workspaceName, task, assignees, coverRestricted = false }: { workspaceId: string; workspaceName: string; task: EditableTask; assignees: Assignee[]; coverRestricted?: boolean }) {
  const [state, action, pending] = useActionState(saveTaskInContext.bind(null, { workspaceId, id: task.id }), {});
  const [values, setValues] = useState<TaskValues & { status: string; nextAction: string }>({
    title: task.title, expectedEvidence: task.expectedEvidence, evidenceRequired: task.evidenceRequired,
    assigneeId: assignees.some((person) => person.id === task.assignee?.id) ? task.assignee!.id : "",
    dueDate: task.dueDate ?? "", status: task.status, nextAction: task.nextAction ?? "",
  });
  return <form action={action} className="mt-5 space-y-4">
    <TaskIdentity workspaceId={workspaceId} task={task} />
    <p className="text-sm text-muted-foreground">Saving in {workspaceName}</p>
    <fieldset disabled={pending} className="space-y-4">
      {!coverRestricted && <><label className="block text-sm font-medium">Task title<input name="title" required maxLength={200} value={values.title} onChange={(event) => setValues((current) => ({ ...current, title: event.target.value }))} className={inputClass} /></label>
      <AssigneeField assignees={assignees} selected={values.assigneeId} onChange={(assigneeId) => setValues((current) => ({ ...current, assigneeId }))} />
      <label className="block text-sm font-medium">Due date<input type="date" name="dueDate" value={values.dueDate} onChange={(event) => setValues((current) => ({ ...current, dueDate: event.target.value }))} className={inputClass} /></label></>}
      <label className="block text-sm font-medium">Status<select name="status" value={values.status} onChange={(event) => setValues((current) => ({ ...current, status: event.target.value }))} className={inputClass}>{TASK_STATUSES.filter((status) => status !== "completed").map((status) => <option key={status} value={status}>{TASK_STATUS_LABELS[status]}</option>)}</select></label>
      <label className="block text-sm font-medium">What is needed next?<textarea name="nextAction" maxLength={2000} value={values.nextAction} onChange={(event) => setValues((current) => ({ ...current, nextAction: event.target.value }))} rows={3} className={inputClass} /></label>
      <p className="text-sm text-muted-foreground">Required when waiting on the client or blocked.</p>
      {!coverRestricted && <><label className="block text-sm font-medium">Expected evidence<textarea name="expectedEvidence" required maxLength={2000} value={values.expectedEvidence} onChange={(event) => setValues((current) => ({ ...current, expectedEvidence: event.target.value }))} rows={3} className={inputClass} /></label>
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" name="evidenceRequired" checked={values.evidenceRequired} onChange={(event) => setValues((current) => ({ ...current, evidenceRequired: event.target.checked }))} className="size-4" />Require evidence before completion</label></>}
      {coverRestricted && <p className="text-sm">Temporary cover allows status and next-action updates for this selected task. Assignment, deadlines and scope stay with the service lead.</p>}
      <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-11">{pending ? "Saving…" : "Save task"}</Button>
    </fieldset>
    <Feedback state={state} />
  </form>;
}

export function CompleteTaskForm({ workspaceId, workspaceName, task }: { workspaceId: string; workspaceName?: string; task: { id: string; version: number; evidenceRequired: boolean } }) {
  const [state, action, pending] = useActionState(completeTaskInContext.bind(null, { workspaceId, id: task.id }), {});
  const [evidence, setEvidence] = useState("");
  return <form action={action} className="mt-4 space-y-4">
    <TaskIdentity workspaceId={workspaceId} task={task} />
    <p className="text-sm font-medium [overflow-wrap:anywhere]">Completing work for {workspaceName ?? workspaceId}</p>
    <label className="block text-sm font-medium">Completion evidence{task.evidenceRequired ? " (required)" : " (optional)"}
      <textarea name="evidence" required={task.evidenceRequired} maxLength={4000} rows={4} value={evidence} onChange={(event) => setEvidence(event.target.value)} disabled={pending} className={inputClass} placeholder="Identify the asset received or reference an existing file." />
    </label>
    <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-11">{pending ? "Completing…" : "Complete task"}</Button>
    <Feedback state={state} />
  </form>;
}

export function ReopenTaskForm({ workspaceId, workspaceName, task }: { workspaceId: string; workspaceName?: string; task: { id: string; version: number } }) {
  const [state, action, pending] = useActionState(reopenTaskInContext.bind(null, { workspaceId, id: task.id }), {});
  return <form action={action} className="mt-4 space-y-3">
    <TaskIdentity workspaceId={workspaceId} task={task} />
    <p className="text-sm font-medium [overflow-wrap:anywhere]">Reopening work for {workspaceName ?? workspaceId}</p>
    <Button type="submit" variant="outline" disabled={pending} aria-busy={pending} className="min-h-11">{pending ? "Reopening…" : "Reopen task"}</Button>
    <Feedback state={state} />
  </form>;
}
