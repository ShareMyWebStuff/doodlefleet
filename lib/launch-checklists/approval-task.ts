import "server-only";

import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { isLaunchApprovalSubject } from "@/lib/workspaces/approval-policy";
import { recordInitialListingVersion } from "@/lib/workspaces/approvals";
import { LAUNCH_TASK_KIND, readLaunchWorkContext } from "@/lib/workspaces/task-policy";

type LaunchContext = { listingId: string; shopId: string; checklistId: string; pilotId: string };
type LaunchTaskInput = LaunchContext & { taskId?: string | null; defectId?: string | null; assigneeId?: string | null; title: string; expectedEvidence: string; nextAction: string | null; status: "open" | "in_progress" | "waiting_on_client" | "blocked" | "completed"; at: Date };
type LaunchApprovalInput = LaunchContext & { subjectKind: "launch_spend" | "launch_signoff"; revision: number; fingerprint: string; snapshot: Prisma.InputJsonObject; note: string; at: Date };

function text(value: unknown, field: string, max: number, optional = false): string {
  if (typeof value !== "string" || value.trim().length > max || !optional && !value.trim()) throw new WorkspaceAccessError(400, `Provide valid ${field} using ${optional ? "up to" : "between 1 and"} ${max} characters.`);
  return value.trim();
}
function at(value: Date) { if (!(value instanceof Date) || !Number.isFinite(value.getTime())) throw new WorkspaceAccessError(400, "A valid server date is required."); return value; }
function canonical(value: unknown): unknown { if (Array.isArray(value)) return value.map(canonical); if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, canonical(value)])); return value; }
function hash(value: unknown) { return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex"); }
async function authorised(transaction: Prisma.TransactionClient, actor: WorkspaceActor, supplied: WorkspaceAccess, input: LaunchContext) {
  const access = await getWorkspaceAccess(transaction, actor, supplied.id);
  if (access.role !== "owner" || access.ownerId !== actor.id || access.ownerId !== supplied.ownerId) throw new WorkspaceAccessError(403, "Only the current verified workspace owner may record launch evidence or decisions.");
  const context = readLaunchWorkContext(input, access.id);
  if (!context) throw new WorkspaceAccessError(400, "Open the exact shop launch checklist before recording its work.");
  const shop = await transaction.shop.findFirst({ where: { id: input.shopId, workspaceId: access.id }, select: { id: true, name: true } });
  const listing = await transaction.listing.findFirst({ where: { id: input.listingId, workspaceId: access.id, status: { not: "archived" } } });
  if (!shop || !listing) throw new WorkspaceAccessError(404, "The launch shop or pilot listing is unavailable in this workspace.");
  const person = await getVerifiedWorkspaceActor(transaction, actor);
  return { access, context, shop, listing, person };
}
async function event(transaction: Prisma.TransactionClient, taskId: string, actor: { id: string; name: string }, name: string, details: Prisma.InputJsonObject, createdAt: Date) {
  await transaction.workspaceTaskEvent.create({ data: { taskId, actorId: actor.id, actorName: actor.name, event: name, details, createdAt } });
}

/** The caller holds the workspace lock and validates the canonical launch record.
 * This PP004 item mirrors that record; ordinary task APIs cannot resolve it. */
export async function ensureLaunchChecklistTaskInTransaction(transaction: Prisma.TransactionClient, actor: WorkspaceActor, access: WorkspaceAccess, input: LaunchTaskInput): Promise<{ taskId: string }> {
  const { context, person } = await authorised(transaction, actor, access, input), timestamp = at(input.at);
  const title = text(input.title, "task title", 200), expectedEvidence = text(input.expectedEvidence, "expected evidence", 2000), nextAction = input.nextAction === null ? null : text(input.nextAction, "next action", 2000);
  const assigneeId = input.assigneeId ?? access.ownerId;
  if (!await transaction.user.findFirst({ where: { id: assigneeId, emailVerified: true, banned: false, OR: [{ id: access.ownerId, role: "seller" }, { role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId: access.id, role: "operator" } } }] }, select: { id: true } })) throw new WorkspaceAccessError(400, "Assign launch follow-up to the current owner or a verified active Operator. Assignment alone grants no access to private launch evidence.");
  if (!["open", "in_progress", "waiting_on_client", "blocked", "completed"].includes(input.status) || ["waiting_on_client", "blocked"].includes(input.status) && !nextAction) throw new WorkspaceAccessError(400, "Record a next action for blocked or waiting launch work.");
  let task = await transaction.workspaceTask.findFirst({ where: { workspaceId: access.id, approvalRequest: null, ...(input.taskId ? { id: input.taskId } : { kind: LAUNCH_TASK_KIND, listingId: input.listingId, events: { some: { event: "created", details: { path: ["launchContext"], equals: { ...context, defectId: input.defectId ?? null } } } } }) }, include: { events: { where: { event: "created" }, orderBy: { sequence: "asc" }, take: 1 } } });
  if (input.taskId && !task) throw new WorkspaceAccessError(404, "The linked launch work item is unavailable.");
  if (task) {
    const details = task.events[0]?.details as Record<string, unknown> | undefined, prior = readLaunchWorkContext(details?.launchContext, access.id);
    if (task.kind !== LAUNCH_TASK_KIND || task.listingId !== input.listingId || !prior || prior.pilotId !== context.pilotId || prior.shopId !== context.shopId || prior.checklistId !== context.checklistId || prior.defectId !== (input.defectId ?? null)) throw new WorkspaceAccessError(409, "This work item belongs to a different launch record.");
  } else {
    task = await transaction.workspaceTask.create({ data: { workspaceId: access.id, listingId: input.listingId, creatorId: person.id, assigneeId, kind: LAUNCH_TASK_KIND, checklistSourceId: "PP030", title, expectedEvidence, evidenceRequired: true, status: "open", createdAt: timestamp, updatedAt: timestamp }, include: { events: true } });
    await event(transaction, task.id, person, "created", { source: "launch_checklist", launchContext: { ...context, defectId: input.defectId ?? null }, readinessDerivedFromTask: false }, timestamp);
  }
  const targetNext = input.status === "completed" ? null : nextAction;
  if (task.title === title && task.expectedEvidence === expectedEvidence && task.status === input.status && task.nextAction === targetNext && task.assigneeId === assigneeId) return { taskId: task.id };
  const version = task.version + 1;
  await transaction.workspaceTask.update({ where: { id: task.id }, data: { title, expectedEvidence, status: input.status, nextAction: targetNext, assigneeId, version, updatedAt: timestamp } });
  if (task.assigneeId !== assigneeId) await event(transaction, task.id, person, "assigned", { source: "launch_checklist", from: task.assigneeId, to: assigneeId, assignmentGrantsEvidenceAccess: false }, timestamp);
  const name = task.status === input.status ? "updated" : input.status === "completed" ? "completed" : task.status === "completed" ? "reopened" : "status_changed";
  await event(transaction, task.id, person, name, { source: "launch_checklist", from: task.status, to: input.status, launchContext: { ...context, defectId: input.defectId ?? null }, readinessDerivedFromTask: false }, timestamp);
  if (input.status === "completed" && task.status !== "completed") await transaction.workspaceTaskCompletion.create({ data: { taskId: task.id, taskVersion: version, actorId: person.id, actorName: person.name, evidence: "The owner updated the linked launch record through its dedicated checks. This task mirrors that record; task completion does not approve spending, resolve a defect or sign off launch readiness.", createdAt: timestamp } });
  return { taskId: task.id };
}

/** PP005 immutable evidence for a decision already validated by PP030. No
 * generic approval action can grant spend authority or launch readiness. */
export async function recordLaunchApprovalInTransaction(transaction: Prisma.TransactionClient, actor: WorkspaceActor, access: WorkspaceAccess, input: LaunchApprovalInput): Promise<{ approvalId: string; taskId: string }> {
  const { context, person, listing, shop } = await authorised(transaction, actor, access, input), timestamp = at(input.at);
  if (!isLaunchApprovalSubject(input.subjectKind) || !Number.isSafeInteger(input.revision) || input.revision < 1 || !/^[a-f0-9]{64}$/u.test(input.fingerprint)) throw new WorkspaceAccessError(400, "Review the exact current launch revision before approving it.");
  const note = text(input.note, "decision evidence", 4000), snapshot: Prisma.InputJsonObject = { ...input.snapshot, launchContext: { ...context, revision: input.revision, fingerprint: input.fingerprint } };
  const prior = await transaction.approvalRequest.findFirst({ where: { workspaceId: access.id, listingId: listing.id, subjectKind: input.subjectKind, AND: [{ subjectSnapshot: { path: ["launchContext", "pilotId"], equals: input.pilotId } }, { subjectSnapshot: { path: ["launchContext", "fingerprint"], equals: input.fingerprint } }] }, select: { id: true, taskId: true, subjectSnapshot: true, status: true } });
  if (prior) { if (prior.status !== "approved" || hash(prior.subjectSnapshot) !== hash(snapshot)) throw new WorkspaceAccessError(409, "This launch revision already has different retained decision evidence."); return { approvalId: prior.id, taskId: prior.taskId }; }
  await recordInitialListingVersion(transaction, actor, listing);
  const spending = input.subjectKind === "launch_spend", label = spending ? "Launch test spend" : "Launch readiness sign-off";
  const task = await transaction.workspaceTask.create({ data: { workspaceId: access.id, listingId: listing.id, creatorId: person.id, assigneeId: access.ownerId, kind: LAUNCH_TASK_KIND, checklistSourceId: "PP030", title: `${label}: ${shop.name}`.slice(0, 200), expectedEvidence: spending ? "The verified owner explicitly approves the exact local test-spend proposal. This does not place an order, move money or grant launch readiness." : "The verified owner signs off the exact shop pilot only after current checks pass. This does not authorise spending or clear later defects.", evidenceRequired: true, dueDate: new Date(timestamp.toISOString().slice(0, 10) + "T00:00:00.000Z"), status: "completed", version: 2, createdAt: timestamp, updatedAt: timestamp } });
  const request = await transaction.approvalRequest.create({ data: { workspaceId: access.id, listingId: listing.id, titleVersion: listing.titleVersion, subjectKind: input.subjectKind, subjectSnapshot: snapshot, submittedTitle: `${label}: ${shop.name}`, requesterId: person.id, requesterName: person.name, approverId: person.id, approverName: person.name, dueDate: task.dueDate!, changeSummary: `Owner decision for launch pilot revision ${input.revision}. Spending consent and launch-readiness consent are separate, exact decisions.`, status: "approved", decisionActorId: person.id, decisionActorName: person.name, decisionAt: timestamp, decisionReason: note, taskId: task.id, createdAt: timestamp, updatedAt: timestamp } });
  await event(transaction, task.id, person, "created", { source: "launch_checklist", approvalRequestId: request.id, subjectKind: input.subjectKind, launchContext: context }, timestamp);
  for (const name of ["requested", "approved"]) await transaction.approvalEvent.create({ data: { approvalRequestId: request.id, actorId: person.id, actorName: person.name, event: name, details: { subjectKind: input.subjectKind, revision: input.revision, fingerprint: input.fingerprint, launchContext: context, ...(name === "approved" ? { reason: note } : {}) }, createdAt: timestamp } });
  const completion = await transaction.workspaceTaskCompletion.create({ data: { taskId: task.id, taskVersion: 2, actorId: person.id, actorName: person.name, evidence: `Owner approved only ${spending ? "the exact test-spend proposal; this does not approve launch readiness" : "the exact current launch-readiness snapshot; this does not authorise spending"}. ${note}`.slice(0, 4000), createdAt: timestamp } });
  await event(transaction, task.id, person, "completed", { completionId: completion.id, source: "launch_checklist", approvalRequestId: request.id, subjectKind: input.subjectKind }, timestamp);
  await transaction.approvalNotification.create({ data: { approvalRequestId: request.id, recipientId: access.ownerId, event: "approved", message: `${label} for ${shop.name}, revision ${input.revision}, was recorded by its verified owner.`, createdAt: timestamp } });
  return { approvalId: request.id, taskId: task.id };
}
