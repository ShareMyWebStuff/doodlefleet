import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { taskToday } from "@/lib/workspaces/task-policy";
import { requireEbayPilotAccess, type EbayPilotAccess } from "./access";
import { ebayHash, ebayPilotHref } from "./data";
import type { EbayPilotRolloutAssessment } from "./policy";

export const EBAY_PILOT_TASK_KIND = "ebay_pilot";
export async function ebayPilotTaskAssignees(tx: Prisma.TransactionClient, workspaceId: string, taskId: string) {
  const issue = await tx.ebayPilotDiscrepancy.findFirst({ where: { workspaceId, taskId }, include: { pilot: { include: { configurations: { orderBy: { number: "desc" }, take: 1 } } } } });
  if (!issue) throw new WorkspaceAccessError(404, "eBay pilot work item not found.");
  const workspace = await tx.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { ownerId: true } }), config = issue.pilot.configurations[0]?.content as { responsibleId?: string } | undefined;
  return tx.user.findMany({ where: { emailVerified: true, banned: false, OR: [{ id: workspace.ownerId, role: "seller" }, { id: config?.responsibleId ?? "", role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId, role: "operator" } } }] }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
}
export async function assertEbayPilotTaskAccess(tx: Prisma.TransactionClient, workspaceId: string, actor: WorkspaceActor, taskId: string) {
  const issue = await tx.ebayPilotDiscrepancy.findFirst({ where: { workspaceId, taskId }, include: { pilot: { select: { shopId: true } } } });
  if (!issue) throw new WorkspaceAccessError(404, "eBay pilot work item not found.");
  return requireEbayPilotAccess(tx, actor, await getWorkspaceAccess(tx, actor, workspaceId), issue.pilot.shopId);
}
export async function visibleEbayPilotTaskIds(tx: Prisma.TransactionClient, workspaceId: string, actor: WorkspaceActor) {
  const present = (await tx.$queryRaw<{ available: boolean }[]>`SELECT to_regclass('public.ebay_pilot_discrepancies') IS NOT NULL AS available`)[0]?.available;
  if (!present) return [];
  const access = await getWorkspaceAccess(tx, actor, workspaceId);
  if (access.role === "reviewer" || access.role === "cover") return [];
  const pilots = await tx.ebayPilot.findMany({ where: { workspaceId }, select: { id: true, shopId: true } }), ids: string[] = [];
  for (const pilot of pilots) {
    try { await requireEbayPilotAccess(tx, actor, access, pilot.shopId); ids.push(...(await tx.ebayPilotDiscrepancy.findMany({ where: { workspaceId, pilotId: pilot.id }, select: { taskId: true } })).map(row => row.taskId)); }
    catch (error) { if (!(error instanceof WorkspaceAccessError) || error.status !== 403) throw error; }
  }
  return ids;
}
export async function reconcileEbayPilotDiscrepanciesInTransaction(tx: Prisma.TransactionClient, scope: EbayPilotAccess, assessment: EbayPilotRolloutAssessment, at: Date) {
  if (!scope.pilot) return;
  const workspaceId = scope.access.id, pilotId = scope.pilot.id, person = scope.actor;
  const responsible = scope.config.responsibleId ? await tx.user.findFirst({ where: { id: scope.config.responsibleId, emailVerified: true, banned: false, OR: [{ id: scope.access.ownerId, role: "seller" }, { workspaceMemberships: { some: { workspaceId, role: "operator" } }, role: { in: ["seller", "admin"] } }] }, select: { id: true } }) : null;
  const assigneeId = responsible?.id ?? scope.access.ownerId;
  const wanted = new Map(assessment.blockers.filter(issue => !issue.field.startsWith("live.") && !["origin", "rollout"].includes(issue.field)).map(issue => issue.field.startsWith("cost.unallocated") ? { field: "cost.unallocated", message: "The merchant owner must reconcile outstanding supplier charges before this pilot's actual costs can be confirmed.", nextAction: "Ask the owner to review Transactions and reconciliation and match each original charge to the correct order. Pilot assignment grants no access to unrelated finance records." } : issue).map(issue => [ebayHash({ field: issue.field }), issue]));
  const previous = await tx.ebayPilotDiscrepancy.findMany({ where: { workspaceId, pilotId } });
  for (const [key, issue] of wanted) {
    const prior = previous.find(row => row.key === key), href = ebayPilotHref(workspaceId, scope.shop.id);
    if (prior) {
      const task = await tx.workspaceTask.findUniqueOrThrow({ where: { id: prior.taskId } }), reopening = prior.status === "resolved";
      const currentAssignee = task.assigneeId && (task.assigneeId === scope.access.ownerId || task.assigneeId === responsible?.id) ? task.assigneeId : assigneeId;
      await tx.ebayPilotDiscrepancy.update({ where: { id: prior.id }, data: { status: "open", reason: issue.message, nextAction: issue.nextAction, assigneeId: currentAssignee, lastObservedAt: at, resolvedAt: null } });
      if (reopening || task.status === "completed" || task.assigneeId !== currentAssignee || task.nextAction !== issue.nextAction) {
        await tx.workspaceTask.update({ where: { id: task.id }, data: { assigneeId: currentAssignee, nextAction: issue.nextAction, ...(reopening || task.status === "completed" ? { status: "blocked" } : {}), version: { increment: 1 }, updatedAt: at } });
        await tx.workspaceTaskEvent.create({ data: { taskId: task.id, event: reopening ? "reopened" : "updated", actorId: person.id, actorName: person.name, details: { source: "ebay_pilot", discrepancyId: prior.id, condition: issue.field }, createdAt: at } });
      }
    } else {
      const id = randomUUID(), taskId = randomUUID();
      await tx.workspaceTask.create({ data: { id: taskId, workspaceId, listingId: null, creatorId: person.id, assigneeId, kind: EBAY_PILOT_TASK_KIND, checklistSourceId: "16.03", title: `Reconcile eBay pilot: ${scope.shop.name}`.slice(0, 200), expectedEvidence: "Recheck the exact pilot source and record the missing confirmed outcome or reconciliation. Ordinary task completion cannot approve rollout or issue a channel update.", evidenceRequired: true, status: "blocked", nextAction: issue.nextAction, dueDate: new Date(taskToday(at) + "T00:00:00Z"), createdAt: at, updatedAt: at } });
      await tx.ebayPilotDiscrepancy.create({ data: { id, workspaceId, pilotId, key, status: "open", reason: issue.message, nextAction: issue.nextAction, assigneeId, taskId, openedAt: at, lastObservedAt: at } });
      await tx.workspaceTaskEvent.create({ data: { taskId, event: "created", actorId: person.id, actorName: person.name, details: { ebayPilotContext: { pilotId, shopId: scope.shop.id, discrepancyId: id, href } }, createdAt: at } });
    }
  }
  for (const prior of previous.filter(row => row.status === "open" && !wanted.has(row.key))) {
    const task = await tx.workspaceTask.findUniqueOrThrow({ where: { id: prior.taskId } });
    await tx.ebayPilotDiscrepancy.update({ where: { id: prior.id }, data: { status: "resolved", resolvedAt: at, lastObservedAt: at } });
    if (task.status !== "completed") {
      const version = task.version + 1;
      await tx.workspaceTask.update({ where: { id: task.id }, data: { status: "completed", nextAction: null, version, updatedAt: at } });
      await tx.workspaceTaskCompletion.create({ data: { taskId: task.id, taskVersion: version, actorId: person.id, actorName: person.name, evidence: "The exact eBay pilot source condition cleared on a fresh reconciliation. No marketplace write, spend or rollout was authorised by completing this work item.", createdAt: at } });
      await tx.workspaceTaskEvent.create({ data: { taskId: task.id, event: "completed", actorId: person.id, actorName: person.name, details: { source: "ebay_pilot", discrepancyId: prior.id, conditionCleared: true }, createdAt: at } });
    }
  }
}
