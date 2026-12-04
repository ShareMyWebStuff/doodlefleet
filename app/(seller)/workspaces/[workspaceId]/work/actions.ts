"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AuthError, requireSession } from "@/lib/auth/session";
import { getDatabase } from "@/lib/db";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { createTaskRepository } from "@/lib/workspaces/tasks";
import { safeWorkReturnTo } from "@/lib/workspaces/work-links";

export type TaskFormState = { error?: string; success?: string };

function taskFormError(error: unknown): TaskFormState {
  if (error instanceof WorkspaceAccessError || error instanceof AuthError) return { error: error.message };
  return { error: "The task could not be saved. Please try again." };
}

function refreshTask(workspaceId: string, id: string) {
  revalidatePath("/service/assigned-work");
  revalidatePath(`/workspaces/${workspaceId}/work`);
  revalidatePath(`/workspaces/${workspaceId}/work/${id}`);
}

type TaskContext = { workspaceId: string; id: string };
function matchesTaskContext(context: TaskContext, data: FormData) {
  return data.get("workspaceId") === context.workspaceId && data.get("id") === context.id;
}
export async function saveTaskInContext(context: TaskContext, previous: TaskFormState, data: FormData): Promise<TaskFormState> {
  if (!matchesTaskContext(context, data)) return { error: "The task does not match the merchant displayed on this form. Reopen the correct work item." };
  return saveTask(previous, data);
}
export async function completeTaskInContext(context: TaskContext, previous: TaskFormState, data: FormData): Promise<TaskFormState> {
  if (!matchesTaskContext(context, data)) return { error: "The task does not match the merchant displayed on this form. Reopen the correct work item." };
  return completeTask(previous, data);
}
export async function reopenTaskInContext(context: TaskContext, previous: TaskFormState, data: FormData): Promise<TaskFormState> {
  if (!matchesTaskContext(context, data)) return { error: "The task does not match the merchant displayed on this form. Reopen the correct work item." };
  return reopenTask(previous, data);
}

export async function createChecklistTask(_previous: TaskFormState, data: FormData): Promise<TaskFormState> {
  const workspaceId = String(data.get("workspaceId") ?? "");
  let id: string;
  try {
    const { user } = await requireSession();
    const task = await createTaskRepository(getDatabase()).create(user, workspaceId, {
      checklistSourceId: data.get("checklistSourceId"),
      listingId: data.get("listingId"),
      title: data.get("title"),
      expectedEvidence: data.get("expectedEvidence"),
      evidenceRequired: data.get("evidenceRequired") === "on",
      dueDate: data.get("dueDate") || null,
      assigneeId: data.get("assigneeId") || null,
    });
    id = task.id;
  } catch (error) { return taskFormError(error); }
  refreshTask(workspaceId, id);
  const returnTo = safeWorkReturnTo(data.get("returnTo"), workspaceId);
  const query = new URL(returnTo, "http://work.local").search;
  redirect(`/workspaces/${workspaceId}/work/${id}${query}`);
}

export async function saveTask(_previous: TaskFormState, data: FormData): Promise<TaskFormState> {
  const workspaceId = String(data.get("workspaceId") ?? "");
  const id = String(data.get("id") ?? "");
  try {
    const { user } = await requireSession();
    await createTaskRepository(getDatabase()).update(user, workspaceId, id, {
      version: Number(data.get("version")),
      ...(data.has("title") ? { title: data.get("title"),
      expectedEvidence: data.get("expectedEvidence"),
      evidenceRequired: data.get("evidenceRequired") === "on",
      assigneeId: data.get("assigneeId") || null,
      dueDate: data.get("dueDate") || null } : {}),
      status: data.get("status"),
      nextAction: data.get("nextAction") || null,
    });
  } catch (error) { return taskFormError(error); }
  refreshTask(workspaceId, id);
  return { success: "Task updated." };
}

export async function completeTask(_previous: TaskFormState, data: FormData): Promise<TaskFormState> {
  const workspaceId = String(data.get("workspaceId") ?? "");
  const id = String(data.get("id") ?? "");
  try {
    const { user } = await requireSession();
    await createTaskRepository(getDatabase()).complete(user, workspaceId, id, {
      version: Number(data.get("version")), evidence: data.get("evidence"),
    });
  } catch (error) { return taskFormError(error); }
  refreshTask(workspaceId, id);
  return { success: "Task completed. Your evidence has been recorded." };
}

export async function reopenTask(_previous: TaskFormState, data: FormData): Promise<TaskFormState> {
  const workspaceId = String(data.get("workspaceId") ?? "");
  const id = String(data.get("id") ?? "");
  try {
    const { user } = await requireSession();
    await createTaskRepository(getDatabase()).reopen(user, workspaceId, id, { version: Number(data.get("version")) });
  } catch (error) { return taskFormError(error); }
  refreshTask(workspaceId, id);
  return { success: "Task reopened. Previous completion evidence is retained below." };
}
