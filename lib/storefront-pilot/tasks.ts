import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { StorefrontAccess } from "./access";
import { storefrontHash, storefrontHref } from "./data";
import type { StorefrontReadiness } from "./policy";
export { visibleStorefrontTaskIds, assertStorefrontTaskAccess, storefrontTaskAssignees } from "./access";
/** A new merchant agreement retires the previous scope's work, without
 * claiming that any unresolved check passed. Draft edits leave it untouched. */
export async function supersedeStorefrontIssues(tx: Prisma.TransactionClient, scope: StorefrontAccess, revisionId: string, at: Date) {
 if (!scope.pilot || scope.pilot.agreedRevisionId !== revisionId) return;
 const previous = await tx.storefrontIssue.findMany({ where: { pilotId: scope.pilot.id, revisionId: { not: revisionId }, status: "open" } });
 for (const issue of previous) {
  await tx.storefrontIssue.update({ where: { id: issue.id }, data: { status: "resolved", resolvedAt: at, lastObservedAt: at } });
  const task = await tx.workspaceTask.findUniqueOrThrow({ where: { id: issue.taskId } });
  if (task.status === "completed") continue;
  const version = task.version + 1;
  await tx.workspaceTask.update({ where: { id: task.id }, data: { status: "completed", nextAction: null, version, updatedAt: at } });
  await tx.workspaceTaskCompletion.create({ data: { taskId: task.id, taskVersion: version, actorId: scope.actor.id, actorName: scope.actor.name, evidence: "Superseded by a newly merchant-agreed storefront scope. The previous unresolved check did not pass; its findings and assignment remain in history. The new exact scope has independent readiness checks and work items.", createdAt: at } });
  await tx.workspaceTaskEvent.create({ data: { taskId: task.id, event: "completed", actorId: scope.actor.id, actorName: scope.actor.name, details: { source: "storefront_pilot", issueId: issue.id, supersededByRevisionId: revisionId }, createdAt: at } });
 }
}
export async function reconcileStorefrontIssues(tx: Prisma.TransactionClient, scope: StorefrontAccess, readiness: StorefrontReadiness, at: Date) {
 if (!scope.pilot?.agreedRevisionId) return;
 const pilot = scope.pilot, revisionId = scope.pilot.agreedRevisionId, responsible = await tx.user.findFirst({ where: { id: pilot.responsibleId, emailVerified: true, banned: false, OR: [{ id: scope.access.ownerId, role: "seller" }, { role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId: scope.access.id, role: "operator" } } }] }, select: { id: true } }), defaultOwner = responsible?.id ?? scope.access.ownerId;
 const checks = await tx.storefrontCheck.findMany({ where: { pilotId: pilot.id, revisionId }, orderBy: { sequence: "desc" }, select: { kind: true, ownerId: true } });
 const wanted = new Map(readiness.blockers.map(row => [storefrontHash(row.field), row])), previous = await tx.storefrontIssue.findMany({ where: { pilotId: pilot.id, revisionId } });
 for (const [key, blocker] of wanted) {
  const namedOwner = checks.find(row => row.kind === blocker.field)?.ownerId; const ownerId: string = typeof namedOwner === "string" && (namedOwner === scope.access.ownerId || namedOwner === responsible?.id) ? namedOwner : defaultOwner;
  const old = previous.find(row => row.key === key); if (old) { const task = await tx.workspaceTask.findUniqueOrThrow({ where: { id: old.taskId } }), validAssignee = task.assigneeId && (task.assigneeId === scope.access.ownerId || task.assigneeId === responsible?.id), assigneeId = old.ownerId === ownerId && validAssignee ? task.assigneeId! : ownerId; await tx.storefrontIssue.update({ where: { id: old.id }, data: { status: "open", reason: blocker.message, nextAction: blocker.nextAction, ownerId, lastObservedAt: at, resolvedAt: null } }); if (task.status === "completed" || task.assigneeId !== assigneeId || task.nextAction !== blocker.nextAction) { await tx.workspaceTask.update({ where: { id: task.id }, data: { status: "blocked", assigneeId, nextAction: blocker.nextAction, version: { increment: 1 }, updatedAt: at } }); await tx.workspaceTaskEvent.create({ data: { taskId: task.id, event: "updated", actorId: scope.actor.id, actorName: scope.actor.name, details: { source: "storefront_pilot", issueId: old.id, condition: blocker.field }, createdAt: at } }); } continue; }
  const id = randomUUID(), taskId = randomUUID(); await tx.workspaceTask.create({ data: { id: taskId, workspaceId: scope.access.id, creatorId: scope.actor.id, assigneeId: ownerId, listingId: null, kind: "storefront_pilot", checklistSourceId: "16.03", title: `Storefront pilot: ${scope.shop.name}`.slice(0, 200), expectedEvidence: "Resolve the exact storefront pilot condition and record its check or native order evidence. Completing a task cannot agree scope, authorise a charge or accept a handover.", evidenceRequired: true, status: "blocked", nextAction: blocker.nextAction, createdAt: at, updatedAt: at } }); await tx.storefrontIssue.create({ data: { id, workspaceId: scope.access.id, pilotId: pilot.id, revisionId, key, status: "open", reason: blocker.message, nextAction: blocker.nextAction, ownerId, taskId, openedAt: at, lastObservedAt: at } }); await tx.workspaceTaskEvent.create({ data: { taskId, event: "created", actorId: scope.actor.id, actorName: scope.actor.name, details: { storefrontPilotContext: { pilotId: pilot.id, shopId: scope.shop.id, issueId: id, href: storefrontHref(scope.access.id, scope.shop.id) } }, createdAt: at } });
 }
 for (const old of previous.filter(row => row.status === "open" && !wanted.has(row.key) && !row.key.startsWith("manual."))) { await tx.storefrontIssue.update({ where: { id: old.id }, data: { status: "resolved", resolvedAt: at, lastObservedAt: at } }); const task = await tx.workspaceTask.findUniqueOrThrow({ where: { id: old.taskId } }); if (task.status !== "completed") { const version = task.version + 1; await tx.workspaceTask.update({ where: { id: task.id }, data: { status: "completed", nextAction: null, version, updatedAt: at } }); await tx.workspaceTaskCompletion.create({ data: { taskId: task.id, taskVersion: version, actorId: scope.actor.id, actorName: scope.actor.name, evidence: "The exact storefront condition cleared after rechecking its source evidence. No external operation was performed.", createdAt: at } }); await tx.workspaceTaskEvent.create({ data: { taskId: task.id, event: "completed", actorId: scope.actor.id, actorName: scope.actor.name, details: { source: "storefront_pilot", issueId: old.id }, createdAt: at } }); } }
}
