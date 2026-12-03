import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { ORDER_HOLD_TASK_KIND, readOrderHoldWorkContext } from "@/lib/workspaces/task-policy";

type HoldTaskInput = { taskId?: string | null; holdId: string; orderId: string; lineId: string; listingId: string | null; title: string; expectedEvidence: string; nextAction: string; status: "blocked" | "completed"; assigneeId: string | null; at: Date };
function text(value: string, maximum: number) { if (typeof value !== "string" || !value.trim() || value.length > maximum || /[\u0000-\u001f\u007f]/u.test(value)) throw new WorkspaceAccessError(400, "Use a short, non-sensitive readiness task description."); return value.trim(); }

/** Mirrors a canonical readiness hold. The caller holds the workspace lock;
 * changing this task can never grant release permission or clear a blocker. */
export async function ensureOrderHoldTaskInTransaction(tx: Prisma.TransactionClient, actor: WorkspaceActor, supplied: WorkspaceAccess, input: HoldTaskInput): Promise<{ taskId: string }> {
  const access = await getWorkspaceAccess(tx, actor, supplied.id);
  if (access.role !== "owner" || access.ownerId !== actor.id || access.ownerId !== supplied.ownerId) throw new WorkspaceAccessError(403, "Only the verified owner can manage private order readiness holds.");
  const context = readOrderHoldWorkContext(input, access.id);
  if (!context || !["blocked", "completed"].includes(input.status) || !(input.at instanceof Date) || !Number.isFinite(input.at.getTime())) throw new WorkspaceAccessError(400, "Open the current order hold before changing its work item.");
  const line = await tx.etsyOrderTransaction.findFirst({ where: { id: input.lineId, workspaceId: access.id, receipt: { orderId: input.orderId } }, select: { listingId: true } });
  if (!line || line.listingId !== input.listingId) throw new WorkspaceAccessError(404, "This order line is unavailable in the active workspace.");
  if (input.listingId && !await tx.listing.findFirst({ where: { id: input.listingId, workspaceId: access.id }, select: { id: true } })) throw new WorkspaceAccessError(404, "The related listing is unavailable in the active workspace.");

  const person = await getVerifiedWorkspaceActor(tx, actor), title = text(input.title, 200), expectedEvidence = text(input.expectedEvidence, 2000), nextAction = input.status === "completed" ? null : text(input.nextAction, 2000), at = input.at;
  const safeContext = { orderId: context.orderId, lineId: context.lineId, holdId: context.holdId };
  const event = (taskId: string, name: string, details: Prisma.InputJsonObject) => tx.workspaceTaskEvent.create({ data: { taskId, event: name, actorId: person.id, actorName: person.name, details: { source: "order_readiness", readinessDerivedFromTask: false, ...details }, createdAt: at } });
  let task = await tx.workspaceTask.findFirst({ where: { workspaceId: access.id, approvalRequest: null, ...(input.taskId ? { id: input.taskId } : { kind: ORDER_HOLD_TASK_KIND, events: { some: { event: "created", details: { path: ["orderHoldContext"], equals: safeContext } } } }) }, include: { events: { where: { event: "created" }, orderBy: { sequence: "asc" }, take: 1 } } });
  if (input.assigneeId !== null && (!task || task.assigneeId !== input.assigneeId) && !await tx.user.findFirst({ where: { id: input.assigneeId, emailVerified: true, banned: false, OR: [{ id: access.ownerId, role: "seller" }, { role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId: access.id, role: "operator" } } }] }, select: { id: true } })) throw new WorkspaceAccessError(400, "Assign follow-up to the current owner or a verified active Operator. Assignment grants no buyer-data access.");
  if (input.taskId && !task) throw new WorkspaceAccessError(404, "Readiness work item not found.");
  if (task) {
    const prior = readOrderHoldWorkContext((task.events[0]?.details as Record<string, unknown> | undefined)?.orderHoldContext, access.id);
    if (task.kind !== ORDER_HOLD_TASK_KIND || prior?.holdId !== input.holdId || prior.orderId !== input.orderId || prior.lineId !== input.lineId) throw new WorkspaceAccessError(409, "This work item belongs to a different order hold.");
    if (task.listingId && !await tx.listing.findFirst({ where: { id: task.listingId, workspaceId: access.id }, select: { id: true } })) throw new WorkspaceAccessError(409, "The work item's historical listing is unavailable in this workspace.");
  } else {
    // The stable order-line context is authoritative. A later catalogue match
    // must not relink or replace this work item or its retained history.
    task = await tx.workspaceTask.create({ data: { workspaceId: access.id, listingId: null, creatorId: person.id, assigneeId: input.assigneeId, kind: ORDER_HOLD_TASK_KIND, checklistSourceId: "PP032", title, expectedEvidence, evidenceRequired: true, status: "blocked", nextAction: nextAction ?? "Inspect the linked order readiness checks.", createdAt: at, updatedAt: at }, include: { events: true } });
    await event(task.id, "created", { orderHoldContext: safeContext, assignmentGrantsBuyerAccess: false });
  }
  if (task.title === title && task.expectedEvidence === expectedEvidence && task.status === input.status && task.nextAction === nextAction && task.assigneeId === input.assigneeId) return { taskId: task.id };
  const version = task.version + 1;
  await tx.workspaceTask.update({ where: { id: task.id }, data: { title, expectedEvidence, status: input.status, nextAction, assigneeId: input.assigneeId, version, updatedAt: at } });
  if (task.assigneeId !== input.assigneeId) await event(task.id, "assigned", { from: task.assigneeId, to: input.assigneeId, assignmentGrantsBuyerAccess: false });
  await event(task.id, task.status === input.status ? "updated" : input.status === "completed" ? "completed" : task.status === "completed" ? "reopened" : "status_changed", { from: task.status, to: input.status, orderHoldContext: safeContext });
  if (task.status !== "completed" && input.status === "completed") await tx.workspaceTaskCompletion.create({ data: { taskId: task.id, taskVersion: version, actorId: person.id, actorName: person.name, evidence: "The linked order condition was re-evaluated by the verified owner. Task completion alone never clears a readiness hold or authorises production.", createdAt: at } });
  return { taskId: task.id };
}
