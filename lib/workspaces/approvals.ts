import "server-only";
import { assertPaidApprovalInTransaction, paidApprovalContext, recordPaidCampaignApprovalInTransaction } from "@/lib/paid-campaigns/approval";
import { assertEmailApprovalInTransaction, emailApprovalContext } from "@/lib/marketing-email/approval";
import { assertCalendarApprovalInTransaction } from "@/lib/content-calendar/data";
import { captureBrandGuideUseInTransaction, readBrandGuideContextInTransaction } from "@/lib/brand-guides/work";
import type { GuideSummary } from "@/lib/brand-guides/policy";

import type { Listing, Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  assertWorkspacePermission, getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError,
  type WorkspaceAccess, type WorkspaceActor,
} from "@/lib/workspaces/access";
import { ApprovalPolicyError, PRIVATE_APPROVAL_SUBJECTS, isLaunchApprovalSubject, LAUNCH_APPROVAL_SUBJECTS, parseApprovalFilters, type ApprovalStatus } from "@/lib/workspaces/approval-policy";
import { readLaunchWorkContext, TaskPolicyError, validateTaskDate, type LaunchWorkContext } from "@/lib/workspaces/task-policy";
import { personalisationHash, personalisationRevision, type PersonalisationSnapshot } from "@/lib/personalisation/policy";
import { supplierInteger, type SupplierApprovalSnapshot } from "@/lib/suppliers/policy";
import { assertPricingSnapshotReady, pricingHash, pricingInteger, type PricingSnapshot } from "@/lib/pricing/policy";

const reviewInclude = {
  listing: { select: { id: true, title: true, titleVersion: true, status: true } },
  personalisationRevision: { include: { template: { select: { currentRevision: true } } } },
  supplierSample: { include: { option: { select: { withdrawnAt: true } } } },
  supplierInspection: true,
  pricingRevision: { include: { profile: { include: { variant: { select: { status: true } } } } } },
  events: { orderBy: [{ sequence: "asc" }, { id: "asc" }], select: { id: true, event: true, actorId: true, actorName: true, details: true, createdAt: true } },
} as const satisfies Prisma.ApprovalRequestInclude;
type StoredApproval = Prisma.ApprovalRequestGetPayload<{ include: typeof reviewInclude }> & { paidCampaignRevision?: { number: number; campaign: { currentRevision: number } } | null; marketingEmailRevision?: { number: number; campaign: { currentRevision: number } } | null };
type Person = { id: string; name: string };
type ApprovalEventName = "requested" | "approver_authorized" | "approved" | "changes_requested" | "superseded";
export type ApprovalRecord = {
  paidCampaign?: { campaignId: string; revisionId: string; revision: number; href: string } | null;
  marketingEmail?: { campaignId: string; revisionId: string; revision: number; href: string } | null;
  campaignEntry?: {entryId:string;campaignId:string;revision:number;href:string} | null;
  brandGuide?: GuideSummary | null;
  id: string; workspaceId: string; listingId: string | null; titleVersion: number;
  subjectKind: "paid_campaign" | "marketing_email" | "campaign_entry" | "title" | "personalisation" | "supplier_spend" | "supplier_quality" | "pricing" | "listing_publication" | "launch_spend" | "launch_signoff" | "customer_replacement" | "order_refund";
  orderRefund:{orderId:string;revisionId:string;href:string}|null;
  customerReplacement:{caseId:string;revisionId:string;href:string}|null;
  launch: LaunchWorkContext | null;
  personalisation: { templateId: string; revisionId: string; revision: number; currentRevision: number; snapshot: PersonalisationSnapshot } | null;
  supplier: { optionId: string; sampleId: string; inspectionId: string | null; revision: number; currentRevision: number; snapshot: SupplierApprovalSnapshot } | null;
  pricing: { profileId: string; revisionId: string; revision: number; currentRevision: number; snapshot: PricingSnapshot } | null;
  submittedTitle: string; previousTitle: string | null; changeSummary: string; dueDate: string; status: ApprovalStatus;
  requester: Person; approver: Person;
  decision: { actorId: string; actorName: string; decision: "approved" | "changes_requested"; reason: string; createdAt: Date } | null;
  taskId: string; canDecide: boolean; canAuthorize: boolean; currentTitleVersion: number; currentTitle: string | null;
  authorizedById: string | null; authorizedAt: Date | null; createdAt: Date; events: StoredApproval["events"];
};

function fields(input: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) {
    throw new WorkspaceAccessError(400, "Provide valid approval details.");
  }
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new WorkspaceAccessError(400, "The request contains a field that cannot be changed.");
  return input as Record<string, unknown>;
}
function titleVersion(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647) throw new WorkspaceAccessError(400, "Provide the title version shown in the review.");
  return value;
}
function text(value: unknown, label: string, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) throw new WorkspaceAccessError(400, `${label} must contain between 1 and ${max} characters.`);
  return value.trim();
}
function approvalDate(value: unknown): Date {
  try { return new Date(`${validateTaskDate(value)}T00:00:00.000Z`); }
  catch (error) {
    if (error instanceof TaskPolicyError) throw new WorkspaceAccessError(400, error.message);
    throw error;
  }
}
function canAct(request: StoredApproval, access: WorkspaceAccess, actor: WorkspaceActor): boolean {
  if (request.subjectKind === "listing_publication" || request.subjectKind==="customer_replacement" || request.subjectKind==="order_refund" || isLaunchApprovalSubject(request.subjectKind) || request.approverId !== actor.id) return false;
  if (access.role === "owner") return request.approverId === access.ownerId;
  return access.role === "reviewer" && request.authorizedById === access.ownerId && request.authorizedAt !== null;
}
function record(request: StoredApproval, access: WorkspaceAccess, actor: WorkspaceActor): ApprovalRecord {
  const liveVersion = currentSubject(request);
  return {
    ...(request.subjectKind === "paid_campaign" ? { paidCampaign: paidApprovalContext(request.subjectSnapshot, request.workspaceId) } : {}),
    ...(request.subjectKind === "marketing_email" ? { marketingEmail: emailApprovalContext(request.subjectSnapshot, request.workspaceId) } : {}),
    ...(request.subjectKind === "campaign_entry" ? { campaignEntry: calendarRequestContext(request) } : {}),
    id: request.id, workspaceId: request.workspaceId, listingId: request.listingId, titleVersion: request.titleVersion,
    orderRefund: request.subjectKind==="order_refund"&&request.subjectSnapshot&&typeof request.subjectSnapshot==="object"&&!Array.isArray(request.subjectSnapshot)?readRefundContext((request.subjectSnapshot as Record<string,unknown>).orderRefundContext,request.workspaceId):null,
    customerReplacement: request.subjectKind==="customer_replacement"&&request.subjectSnapshot&&typeof request.subjectSnapshot==="object"&&!Array.isArray(request.subjectSnapshot)?readReplacementContext((request.subjectSnapshot as Record<string,unknown>).customerReplacementContext,request.workspaceId):null,
    launch: isLaunchApprovalSubject(request.subjectKind) && request.subjectSnapshot && typeof request.subjectSnapshot === "object" && !Array.isArray(request.subjectSnapshot) ? readLaunchWorkContext(request.subjectSnapshot.launchContext, request.workspaceId) : null,
    subjectKind: request.subjectKind as ApprovalRecord["subjectKind"], personalisation: request.personalisationRevision && request.subjectSnapshot ? { templateId: request.personalisationRevision.templateId, revisionId: request.personalisationRevision.id, revision: request.personalisationRevision.number, currentRevision: request.personalisationRevision.template.currentRevision, snapshot: JSON.parse(JSON.stringify(request.subjectSnapshot)) as PersonalisationSnapshot } : null,
    supplier: request.supplierSample && request.subjectSnapshot ? { optionId: request.supplierSample.optionId, sampleId: request.supplierSample.id, inspectionId: request.supplierInspectionId, revision: request.supplierInspection?.number ?? 1, currentRevision: request.subjectKind === "supplier_quality" ? request.supplierSample.currentInspection : 1, snapshot: JSON.parse(JSON.stringify(request.subjectSnapshot)) as SupplierApprovalSnapshot } : null,
    pricing: request.pricingRevision && request.subjectSnapshot ? { profileId: request.pricingRevision.profileId, revisionId: request.pricingRevision.id, revision: request.pricingRevision.number, currentRevision: request.pricingRevision.profile.currentRevision, snapshot: JSON.parse(JSON.stringify(request.subjectSnapshot)) as PricingSnapshot } : null,
    ...(request.subjectKind === "title" && titleRequestGuide(request) ? { brandGuide: titleRequestGuide(request) } : {}),
    submittedTitle: request.submittedTitle, previousTitle: request.previousTitle, changeSummary: request.changeSummary,
    dueDate: request.dueDate.toISOString().slice(0, 10), status: request.status as ApprovalStatus,
    requester: { id: request.requesterId, name: request.requesterName }, approver: { id: request.approverId, name: request.approverName },
    decision: request.decisionActorId && request.decisionActorName && request.decisionAt && (request.status === "approved" || request.status === "changes_requested")
      ? { actorId: request.decisionActorId, actorName: request.decisionActorName, decision: request.status, reason: request.decisionReason ?? "", createdAt: request.decisionAt } : null,
    taskId: request.taskId, canDecide: request.status === "pending" && liveVersion && canAct(request, access, actor),
    canAuthorize: access.role === "owner" && !isLaunchApprovalSubject(request.subjectKind) && request.status === "pending" && liveVersion,
    currentTitleVersion: request.listing?.titleVersion ?? request.titleVersion, currentTitle: request.listing?.status === "draft" ? request.listing.title : null,
    authorizedById: request.authorizedById, authorizedAt: request.authorizedAt, createdAt: request.createdAt, events: request.events,
  };
}
function calendarRequestContext(request: StoredApproval) { const snapshot=request.subjectSnapshot as unknown as {calendarContext?:{entryId:string;campaignId:string;revision:number}}|null; const c=snapshot?.calendarContext;if(!c||typeof c.entryId!=="string"||typeof c.campaignId!=="string"||!Number.isSafeInteger(c.revision))return null;return {...c,href:`/workspaces/${request.workspaceId}/content-calendar/entries/${c.entryId}?revision=${c.revision}`}; }
function titleRequestGuide(request: StoredApproval): GuideSummary | null {
  const snapshot = request.subjectSnapshot;
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot) || !snapshot.brandGuide) return null;
  const guide = snapshot.brandGuide;
  if (typeof guide !== "object" || Array.isArray(guide) || typeof guide.id !== "string" || typeof guide.number !== "number" || typeof guide.fingerprint !== "string" || typeof guide.href !== "string") throw new WorkspaceAccessError(503, "The title review's exact brand guide evidence is unavailable.");
  return guide as unknown as GuideSummary;
}
function currentSubject(request: StoredApproval) { if (request.subjectKind === "paid_campaign") return !!request.paidCampaignRevision && request.paidCampaignRevision.number === request.paidCampaignRevision.campaign.currentRevision; if (request.subjectKind === "marketing_email") return !!request.marketingEmailRevision && request.marketingEmailRevision.number === request.marketingEmailRevision.campaign.currentRevision; if (request.subjectKind === "campaign_entry") return !!calendarRequestContext(request); if (isLaunchApprovalSubject(request.subjectKind)) return false; if (request.subjectKind === "listing_publication") return false; if (request.subjectKind === "pricing") return Boolean(request.pricingRevision && request.pricingRevision.number === request.pricingRevision.profile.currentRevision && request.pricingRevision.profile.variant.status !== "archived"); if (request.subjectKind === "supplier_spend" || request.subjectKind === "supplier_quality") return Boolean(request.supplierSample && !request.supplierSample.option.withdrawnAt && (request.subjectKind === "supplier_spend" || request.supplierInspection?.number === request.supplierSample.currentInspection)); return request.subjectKind === "personalisation" ? Boolean(request.personalisationRevision && request.personalisationRevision.number === request.personalisationRevision.template.currentRevision) : Boolean(request.listing && request.listing.status === "draft" && request.listing.titleVersion === request.titleVersion && request.listing.title === request.submittedTitle); }
async function withEmailRevision(transaction: Prisma.TransactionClient, request: StoredApproval): Promise<StoredApproval> {
  // Earlier migration rehearsals must keep their existing approval queries
  // usable before the additive marketing-email tables have been installed.
  if (request.subjectKind === "paid_campaign") { const revision = await transaction.paidCampaignRevision.findFirst({ where: { workspaceId: request.workspaceId, approvalRequestId: request.id }, select: { number: true, campaign: { select: { currentRevision: true } } } }); return { ...request, paidCampaignRevision: revision }; }
  if (request.subjectKind !== "marketing_email") return request;
  const revision = await transaction.marketingEmailRevision.findFirst({ where: { workspaceId: request.workspaceId, approvalRequestId: request.id }, select: { number: true, campaign: { select: { currentRevision: true } } } });
  return { ...request, marketingEmailRevision: revision };
}
async function findRequest(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, id: string): Promise<StoredApproval> {
  if (typeof id !== "string" || !id || id.length > 200) throw new WorkspaceAccessError(404, "Approval request not found.");
  const request = await transaction.approvalRequest.findFirst({
    where: { id, workspaceId: access.id, ...(access.role !== "owner" ? { subjectKind: { notIn: access.role === "reviewer" ? [...LAUNCH_APPROVAL_SUBJECTS] : [...PRIVATE_APPROVAL_SUBJECTS] } } : {}), ...(access.role === "reviewer" ? { approverId: actor.id, OR:[{subjectKind:{not:"order_refund"}},{authorizedById:access.ownerId,authorizedAt:{not:null}}] } : {}) }, include: reviewInclude,
  });
  if (!request) throw new WorkspaceAccessError(404, "Approval request not found.");
  return withEmailRevision(transaction, request);
}
async function draft(transaction: Prisma.TransactionClient, workspaceId: string, id: string) {
  if (typeof id !== "string" || !id || id.length > 200) throw new WorkspaceAccessError(404, "Draft not found.");
  const listing = await transaction.listing.findFirst({ where: { id, workspaceId, status: "draft" } });
  if (!listing) throw new WorkspaceAccessError(404, "Draft not found.");
  return listing;
}
async function approvers(transaction: Prisma.TransactionClient, access: WorkspaceAccess) {
  const owner = await transaction.user.findFirst({ where: { id: access.ownerId, role: "seller", emailVerified: true, banned: false }, select: { id: true, name: true } });
  const reviewers = access.role === "owner" ? await transaction.user.findMany({
    where: { emailVerified: true, banned: false, role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId: access.id, role: "reviewer" } } },
    select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }],
  }) : [];
  return [...(owner ? [{ ...owner, role: "owner" as const }] : []), ...reviewers.map((person) => ({ ...person, role: "reviewer" as const }))];
}
async function namedApprover(transaction: Prisma.TransactionClient, access: WorkspaceAccess, input: unknown) {
  const id = input === undefined || input === null || input === "" ? access.ownerId : input;
  if (typeof id !== "string" || !id || id.length > 200) throw new WorkspaceAccessError(400, "Choose a current merchant approver.");
  if (access.role !== "owner" && id !== access.ownerId) throw new WorkspaceAccessError(403, "Only the workspace owner can authorise a Reviewer for this request.");
  const person = (await approvers(transaction, access)).find((candidate) => candidate.id === id);
  if (!person) throw new WorkspaceAccessError(400, "Choose the verified workspace owner or a current verified Reviewer.");
  return person;
}
async function appendApprovalEvent(transaction: Prisma.TransactionClient, id: string, actor: Person, event: ApprovalEventName, details: Prisma.InputJsonObject, createdAt: Date) {
  await transaction.approvalEvent.create({ data: { approvalRequestId: id, actorId: actor.id, actorName: actor.name, event, details, createdAt } });
}
async function notifyOwner(transaction: Prisma.TransactionClient, request: { id: string; titleVersion: number; submittedTitle: string; subjectKind?: string; personalisationRevision?: { number: number } | null }, ownerId: string, event: "requested" | "approved" | "changes_requested" | "superseded", at: Date) {
  const label = event === "requested" ? "submitted for review" : event === "approved" ? "approved" : event === "changes_requested" ? "returned with changes requested" : "superseded by a draft change";
  await transaction.approvalNotification.create({ data: {
    approvalRequestId: request.id, recipientId: ownerId, event, message: `“${request.submittedTitle}” (${request.subjectKind === "paid_campaign" ? `paid test plan revision ${request.titleVersion}` : request.subjectKind === "marketing_email" ? `marketing email revision ${request.titleVersion}` : request.subjectKind === "campaign_entry" ? `calendar entry revision ${request.titleVersion}` : request.subjectKind === "pricing" ? `pricing revision ${request.titleVersion}` : request.subjectKind === "personalisation" ? `personalisation version ${request.personalisationRevision?.number ?? ""}` : request.subjectKind === "supplier_spend" ? "sample spend" : request.subjectKind === "supplier_quality" ? `sample quality version ${request.titleVersion}` : `title version ${request.titleVersion}`}) was ${label}. Open the approval request to review the details.`, createdAt: at,
  } });
}
async function taskEvent(transaction: Prisma.TransactionClient, taskId: string, actor: Person, event: string, details: Prisma.InputJsonObject, createdAt: Date) {
  await transaction.workspaceTaskEvent.create({ data: { taskId, actorId: actor.id, actorName: actor.name, event, details, createdAt } });
}
async function closeApprovalTask(transaction: Prisma.TransactionClient, taskId: string, actor: Person, evidence: string, at: Date) {
  const task = await transaction.workspaceTask.findUniqueOrThrow({ where: { id: taskId }, select: { kind: true, status: true, version: true } });
  if (task.kind !== "approval") throw new WorkspaceAccessError(409, "The approval task is unavailable.");
  if (task.status === "completed") return;
  await transaction.workspaceTask.update({ where: { id: taskId }, data: { status: "completed", nextAction: null, version: { increment: 1 }, updatedAt: at } });
  const completion = await transaction.workspaceTaskCompletion.create({ data: {
    taskId, taskVersion: task.version + 1, actorId: actor.id, actorName: actor.name, evidence: evidence.slice(0, 4000), createdAt: at,
  }, select: { id: true } });
  await taskEvent(transaction, taskId, actor, "completed", { completionId: completion.id, from: task.status, source: "approval" }, at);
}
async function correctionAssignee(transaction: Prisma.TransactionClient, workspaceId: string, ownerId: string, requesterId: string) {
  const user = await transaction.user.findFirst({
    where: { id: requesterId, emailVerified: true, banned: false, OR: [
      { id: ownerId, role: "seller" },
      { role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId, role: "operator" } } },
    ] }, select: { id: true },
  });
  return user?.id ?? ownerId;
}
async function openCorrectionTask(transaction: Prisma.TransactionClient, request: StoredApproval, ownerId: string, actor: Person, reason: string, at: Date) {
  const assigneeId = await correctionAssignee(transaction, request.workspaceId, ownerId, request.requesterId);
  const task = await transaction.workspaceTask.findUniqueOrThrow({ where: { id: request.taskId }, select: { assigneeId: true, status: true } });
  const nextAction = `Changes requested: ${reason}\n${request.subjectKind === "paid_campaign" ? `Revise the paid test at ${paidApprovalContext(request.subjectSnapshot, request.workspaceId)?.href}. The current approved cap stays effective until a revised exact plan is approved.` : request.subjectKind === "marketing_email" ? `Revise the email campaign at ${emailApprovalContext(request.subjectSnapshot, request.workspaceId)?.href}. Its message, sender and audience purpose require fresh review.` : request.subjectKind === "campaign_entry" ? `Revise the calendar entry at ${calendarRequestContext(request)?.href}. Its revised creative, copy and destination require fresh review.` : request.pricingRevision ? `Revise the exact pricing proposal at /workspaces/${request.workspaceId}/pricing/${request.pricingRevision.profileId} and request a new review. Earlier prices and any exact exception remain in history.` : request.supplierSample ? `Review the sample at /workspaces/${request.workspaceId}/suppliers/options/${request.supplierSample.optionId}/samples/${request.supplierSample.id}. ${request.subjectKind === "supplier_quality" ? "Record a revised inspection before requesting quality approval again." : "Create a new sample for changed spend terms; quality approval never authorises spending."}` : request.subjectKind === "personalisation" ? `Edit the personalisation design and policy at /workspaces/${request.workspaceId}/personalisation-templates/${request.personalisationRevision?.templateId} and request approval for a new version.` : "Edit the draft and request approval for a new title version."}`.slice(0, 2000);
  await transaction.workspaceTask.update({ where: { id: request.taskId }, data: { status: "blocked", assigneeId, nextAction, version: { increment: 1 }, updatedAt: at } });
  await taskEvent(transaction, request.taskId, actor, "status_changed", { from: task.status, to: "blocked", source: "approval", nextAction }, at);
  if (assigneeId !== task.assigneeId) await taskEvent(transaction, request.taskId, actor, "assigned", { from: task.assigneeId, to: assigneeId, source: "approval" }, at);
}

export { approvers as listApprovalApprovers };

/** Shared PP-005 request/task/audit lifecycle; caller holds workspace lock. */
export async function requestPersonalisationApprovalInTransaction(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, input: { revisionId: string; snapshot: PersonalisationSnapshot; approverId?: unknown; dueDate: unknown; changeSummary: unknown }, at: Date): Promise<ApprovalRecord> {
  const revision = await transaction.personalisationRevision.findFirst({ where: { id: input.revisionId, workspaceId: access.id }, include: { template: true } });
  if (!revision || revision.number !== revision.template.currentRevision) throw new WorkspaceAccessError(409, "Request review for the current saved personalisation design and policy.");
  const existing = await transaction.approvalRequest.findUnique({ where: { personalisationRevisionId: revision.id }, include: reviewInclude });
  if (existing) { if (existing.status === "pending") return record(existing, access, actor); throw new WorkspaceAccessError(409, "This personalisation version already has an outcome. Revise the design or policy before submitting again."); }
  const listing = await transaction.listing.findFirstOrThrow({ where: { id: revision.listingId, workspaceId: access.id } });
  const person = await getVerifiedWorkspaceActor(transaction, actor); const approver = await namedApprover(transaction, access, input.approverId); const dueDate = approvalDate(input.dueDate); const changeSummary = text(input.changeSummary, "Change summary", 2000);
  await recordInitialListingVersion(transaction, actor, listing);
  const prior = await transaction.approvalRequest.findMany({ where: { workspaceId: access.id, subjectKind: "personalisation", personalisationRevision: { templateId: revision.templateId }, status: "changes_requested", task: { status: { not: "completed" } } } });
  for (const request of prior) await closeApprovalTask(transaction, request.taskId, person, `Revised and resubmitted as personalisation version ${revision.number}. Earlier feedback remains in the approval history.`, at);
  const task = await transaction.workspaceTask.create({ data: { workspaceId: access.id, listingId: listing.id, creatorId: person.id, assigneeId: access.ownerId, kind: "approval", checklistSourceId: "PP005", title: `Review personalisation v${revision.number}: ${listing.title}`.slice(0, 200), expectedEvidence: "Record explicit approval or requested changes for the exact personalisation design and buyer-proof policy in the linked approval request.", evidenceRequired: true, dueDate, status: "open", nextAction: `${approver.name} must review the exact sample, design and policy together.`.slice(0, 2000), createdAt: at, updatedAt: at }, select: { id: true } });
  const request = await transaction.approvalRequest.create({ data: { workspaceId: access.id, listingId: listing.id, titleVersion: listing.titleVersion, subjectKind: "personalisation", subjectSnapshot: JSON.parse(JSON.stringify(input.snapshot)) as Prisma.InputJsonObject, personalisationRevisionId: revision.id, personalisationPreviewId: input.snapshot.preview.id, submittedTitle: listing.title, requesterId: person.id, requesterName: person.name, approverId: approver.id, approverName: approver.name, authorizedById: approver.role === "reviewer" ? person.id : null, authorizedAt: approver.role === "reviewer" ? at : null, dueDate, changeSummary, taskId: task.id, createdAt: at, updatedAt: at }, include: reviewInclude });
  await appendApprovalEvent(transaction, request.id, person, "requested", { subjectKind: "personalisation", personalisationRevision: revision.number, approverId: approver.id, reviewerAuthorizedBy: approver.role === "reviewer" ? person.id : null }, at);
  await taskEvent(transaction, task.id, person, "created", { source: "approval", approvalRequestId: request.id, subjectKind: "personalisation", personalisationRevision: revision.number, assigneeId: access.ownerId }, at);
  await notifyOwner(transaction, request, access.ownerId, "requested", at);
  return record(await findRequest(transaction, access, actor, request.id), access, actor);
}

export async function supersedePersonalisationApprovalsInTransaction(transaction: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, templateId: string, nextRevision: number, at: Date) {
  const person = await getVerifiedWorkspaceActor(transaction, actor);
  const pending = await transaction.approvalRequest.findMany({ where: { workspaceId, subjectKind: "personalisation", personalisationRevision: { templateId }, status: "pending" }, include: reviewInclude });
  for (const request of pending) { await transaction.approvalRequest.update({ where: { id: request.id }, data: { status: "superseded", updatedAt: at } }); await appendApprovalEvent(transaction, request.id, person, "superseded", { subjectKind: "personalisation", personalisationRevision: request.personalisationRevision!.number, nextRevision }, at); await closeApprovalTask(transaction, request.taskId, person, `Personalisation design and policy version ${request.personalisationRevision!.number} was superseded. A new version needs a new explicit review.`, at); await notifyOwner(transaction, request, (await transaction.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { ownerId: true } })).ownerId, "superseded", at); }
}

export async function requestSupplierApprovalInTransaction(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, input: { sampleId: string; inspectionId?: string; snapshot: SupplierApprovalSnapshot; approverId?: unknown; dueDate: unknown; changeSummary: unknown }, at: Date): Promise<ApprovalRecord> {
  const kind = input.snapshot.subjectKind;
  const existing = await transaction.approvalRequest.findFirst({ where: { workspaceId: access.id, subjectKind: kind, supplierSampleId: input.sampleId, ...(kind === "supplier_quality" ? { supplierInspectionId: input.inspectionId } : {}) }, include: reviewInclude });
  if (existing) return record(existing, access, actor);
  const sample = await transaction.supplierSample.findFirst({ where: { id: input.sampleId, workspaceId: access.id }, include: { option: true } });
  if (!sample || sample.option.withdrawnAt) throw new WorkspaceAccessError(409, "Request review for a current supplier option and its exact sample.");
  const inspection = kind === "supplier_quality" ? await transaction.supplierInspection.findFirst({ where: { id: input.inspectionId, sampleId: sample.id, workspaceId: access.id, number: sample.currentInspection } }) : null;
  if (kind === "supplier_quality" && !inspection) throw new WorkspaceAccessError(409, "Request quality review for the current recorded inspection.");
  const person = await getVerifiedWorkspaceActor(transaction, actor); const approver = await namedApprover(transaction, access, input.approverId); const dueDate = approvalDate(input.dueDate); const changeSummary = text(input.changeSummary, "Change summary", 2000); const revision = inspection?.number ?? 1;
  if (kind === "supplier_quality") { const prior = await transaction.approvalRequest.findMany({ where: { workspaceId: access.id, subjectKind: kind, supplierSampleId: sample.id, status: "changes_requested", task: { status: { not: "completed" } } } }); for (const request of prior) await closeApprovalTask(transaction, request.taskId, person, `Quality evidence revised and resubmitted as inspection ${revision}. Earlier findings remain in the decision history.`, at); }
  const title = `${kind === "supplier_spend" ? "Sample spend" : `Sample quality inspection ${revision}`}: ${sample.option.name}`;
  const task = await transaction.workspaceTask.create({ data: { workspaceId: access.id, listingId: null, creatorId: person.id, assigneeId: access.ownerId, kind: "approval", checklistSourceId: "PP005", title: title.slice(0, 200), expectedEvidence: kind === "supplier_spend" ? `Record an explicit decision for ${sample.currency} ${(sample.plannedCostMinor / 100).toFixed(2)} sample spend. This decision does not approve quality or place an external order.` : "Inspect the exact sample reference, quality findings and retained private photos; explicitly approve or request changes. This decision does not authorise spending.", evidenceRequired: true, dueDate, status: "open", nextAction: `${approver.name} must decide the exact ${kind === "supplier_spend" ? "sample spend" : "quality inspection"} in the linked approval request.`, createdAt: at, updatedAt: at }, select: { id: true } });
  const request = await transaction.approvalRequest.create({ data: { workspaceId: access.id, listingId: null, titleVersion: revision, subjectKind: kind, subjectSnapshot: JSON.parse(JSON.stringify(input.snapshot)) as Prisma.InputJsonObject, supplierSampleId: sample.id, supplierInspectionId: inspection?.id ?? null, submittedTitle: title, requesterId: person.id, requesterName: person.name, approverId: approver.id, approverName: approver.name, authorizedById: approver.role === "reviewer" ? person.id : null, authorizedAt: approver.role === "reviewer" ? at : null, dueDate, changeSummary, taskId: task.id, createdAt: at, updatedAt: at }, include: reviewInclude });
  await appendApprovalEvent(transaction, request.id, person, "requested", { subjectKind: kind, supplierRevision: revision, sampleId: sample.id, approverId: approver.id, reviewerAuthorizedBy: approver.role === "reviewer" ? person.id : null }, at);
  await taskEvent(transaction, task.id, person, "created", { source: "approval", approvalRequestId: request.id, subjectKind: kind, sampleId: sample.id, assigneeId: access.ownerId }, at);
  await notifyOwner(transaction, request, access.ownerId, "requested", at);
  return record(await findRequest(transaction, access, actor, request.id), access, actor);
}

export async function supersedeSupplierApprovalsInTransaction(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, optionId: string, at: Date) {
  const person = await getVerifiedWorkspaceActor(transaction, actor); const requests = await transaction.approvalRequest.findMany({ where: { workspaceId: access.id, subjectKind: { in: ["supplier_spend", "supplier_quality"] }, status: "pending", supplierSample: { optionId } }, include: reviewInclude });
  for (const request of requests) { await transaction.approvalRequest.update({ where: { id: request.id }, data: { status: "superseded", updatedAt: at } }); await appendApprovalEvent(transaction, request.id, person, "superseded", { subjectKind: request.subjectKind, sampleId: request.supplierSampleId, optionId, reason: "supplier_option_withdrawn" }, at); await closeApprovalTask(transaction, request.taskId, person, "This supplier option was withdrawn; its pending spend/quality review is superseded. Original specifications and evidence remain in history.", at); await notifyOwner(transaction, request, access.ownerId, "superseded", at); }
}

export async function requestPricingApprovalInTransaction(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, input: { revisionId: string; snapshot: PricingSnapshot; approverId?: unknown; dueDate: unknown; changeSummary: unknown }, at: Date): Promise<ApprovalRecord> {
  const existing = await transaction.approvalRequest.findFirst({ where: { workspaceId: access.id, subjectKind: "pricing", pricingRevisionId: input.revisionId }, include: reviewInclude });
  if (existing) return record(existing, access, actor);
  const revision = await transaction.pricingRevision.findFirst({ where: { id: input.revisionId, workspaceId: access.id }, include: { profile: { include: { variant: true } } } });
  if (!revision || revision.profile.currentRevision !== revision.number || revision.profile.variant.status === "archived" || pricingHash(revision.snapshot) !== pricingHash(input.snapshot)) throw new WorkspaceAccessError(409, "Request review of the exact current pricing revision.");
  const calculation = assertPricingSnapshotReady(input.snapshot);
  const person = await getVerifiedWorkspaceActor(transaction, actor), approver = await namedApprover(transaction, access, input.approverId), dueDate = approvalDate(input.dueDate), changeSummary = text(input.changeSummary, "Change summary", 2000);
  const corrections = await transaction.approvalRequest.findMany({ where: { workspaceId: access.id, subjectKind: "pricing", pricingRevision: { profileId: revision.profileId }, status: "changes_requested", task: { status: { not: "completed" } } } });
  for (const prior of corrections) await closeApprovalTask(transaction, prior.taskId, person, `Pricing revised and resubmitted as revision ${revision.number}. Prior decisions and exact exceptions remain in history.`, at);
  const title = `Pricing ${input.snapshot.variant.sku} · ${input.snapshot.market} · revision ${revision.number}`;
  const task = await transaction.workspaceTask.create({ data: { workspaceId: access.id, listingId: null, creatorId: person.id, assigneeId: access.ownerId, kind: "approval", checklistSourceId: "PP005", title: title.slice(0, 200), expectedEvidence: calculation.breaches.length ? "Explicitly decide this exact pricing proposal and its recorded floor/discount exception, with a decision reason. This task alone cannot approve a price." : "Explicitly decide this exact pricing, cost sources, fee assumptions and guardrails in the linked approval request.", evidenceRequired: true, dueDate, status: "open", nextAction: `${approver.name} must inspect the exact pricing revision and record the merchant decision.`, createdAt: at, updatedAt: at }, select: { id: true } });
  const request = await transaction.approvalRequest.create({ data: { workspaceId: access.id, listingId: null, titleVersion: revision.number, subjectKind: "pricing", subjectSnapshot: JSON.parse(JSON.stringify(input.snapshot)) as Prisma.InputJsonObject, pricingRevisionId: revision.id, submittedTitle: title, requesterId: person.id, requesterName: person.name, approverId: approver.id, approverName: approver.name, authorizedById: approver.role === "reviewer" ? person.id : null, authorizedAt: approver.role === "reviewer" ? at : null, dueDate, changeSummary, taskId: task.id, createdAt: at, updatedAt: at }, include: reviewInclude });
  await appendApprovalEvent(transaction, request.id, person, "requested", { subjectKind: "pricing", pricingRevision: revision.number, profileId: revision.profileId, approverId: approver.id, exceptionRequested: calculation.breaches.length > 0 }, at);
  await taskEvent(transaction, task.id, person, "created", { source: "approval", approvalRequestId: request.id, subjectKind: "pricing", pricingRevision: revision.number, assigneeId: access.ownerId }, at);
  await notifyOwner(transaction, request, access.ownerId, "requested", at);
  return record(request, access, actor);
}

export async function supersedePricingApprovalsInTransaction(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, profileId: string, nextRevision: number, at: Date) {
  const person = await getVerifiedWorkspaceActor(transaction, actor), requests = await transaction.approvalRequest.findMany({ where: { workspaceId: access.id, subjectKind: "pricing", status: "pending", pricingRevision: { profileId } }, include: reviewInclude });
  for (const request of requests) {
    await transaction.approvalRequest.update({ where: { id: request.id }, data: { status: "superseded", updatedAt: at } });
    await appendApprovalEvent(transaction, request.id, person, "superseded", { subjectKind: "pricing", pricingRevision: request.pricingRevision!.number, nextRevision }, at);
    await closeApprovalTask(transaction, request.taskId, person, `Pricing revision ${request.titleVersion} was superseded. The changed proposal and any requested exception need a new explicit decision.`, at);
    await notifyOwner(transaction, request, access.ownerId, "superseded", at);
  }
}

/** Caller holds the workspace lock and has authorised the listing write. */
export async function recordInitialListingVersion(transaction: Prisma.TransactionClient, actor: WorkspaceActor, listing: Pick<Listing, "id" | "workspaceId" | "title" | "titleVersion">): Promise<void> {
  const person = await getVerifiedWorkspaceActor(transaction, actor);
  const existing = await transaction.listingTitleVersion.findUnique({ where: { listingId_titleVersion: { listingId: listing.id, titleVersion: listing.titleVersion } } });
  if (existing) {
    if (existing.title !== listing.title || existing.workspaceId !== listing.workspaceId) throw new WorkspaceAccessError(409, "The draft title no longer matches its recorded version.");
    return;
  }
  await transaction.listingTitleVersion.create({ data: {
    listingId: listing.id, workspaceId: listing.workspaceId, titleVersion: listing.titleVersion, title: listing.title,
    actorId: person.id, actorName: person.name,
  } });
}

/** All supported listing writers share this helper inside the workspace lock. */
export async function updateListingForApproval(
  transaction: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, id: string,
  input: { title?: string; status?: string }, draftOnly = false,
): Promise<Listing> {
  const before = await transaction.listing.findFirst({ where: { id, workspaceId, ...(draftOnly ? { status: "draft" } : {}) } });
  if (!before) throw new WorkspaceAccessError(404, "Record not found.");
  const person = await getVerifiedWorkspaceActor(transaction, actor);
  const nextTitle = input.title === undefined ? before.title : text(input.title, "Title", 200);
  const nextStatus = input.status === undefined ? before.status : input.status;
  if (!["draft", "active", "archived"].includes(nextStatus)) throw new WorkspaceAccessError(400, "Listing status is invalid.");
  await recordInitialListingVersion(transaction, actor, before);
  const changedTitle = nextTitle !== before.title;
  const at = new Date();
  const changed = await transaction.listing.updateMany({
    where: { id, workspaceId, titleVersion: before.titleVersion },
    data: { title: nextTitle, status: nextStatus, titleVersion: changedTitle ? { increment: 1 } : undefined, updatedAt: at },
  });
  if (changed.count !== 1) throw new WorkspaceAccessError(409, "The listing changed. Refresh before saving again.");
  if (changedTitle) await transaction.listingTitleVersion.create({ data: {
    listingId: id, workspaceId, titleVersion: before.titleVersion + 1, title: nextTitle, actorId: person.id, actorName: person.name, createdAt: at,
  } });
  if (changedTitle || nextStatus !== "draft") {
    const pending = await transaction.approvalRequest.findMany({ where: { workspaceId, listingId: id, subjectKind: "title", status: "pending" } });
    for (const request of pending) {
      await transaction.approvalRequest.update({ where: { id: request.id }, data: { status: "superseded", updatedAt: at } });
      await appendApprovalEvent(transaction, request.id, person, "superseded", { titleVersion: request.titleVersion, currentTitleVersion: before.titleVersion + Number(changedTitle), listingStatus: nextStatus }, at);
      await closeApprovalTask(transaction, request.taskId, person, `Review of title version ${request.titleVersion} was superseded by a draft change. A new review requires an explicit request.`, at);
      const workspace = await transaction.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { ownerId: true } });
      await notifyOwner(transaction, request, workspace.ownerId, "superseded", at);
    }
  }
  return transaction.listing.findUniqueOrThrow({ where: { id } });
}

// Shared by workspace and cross-client reads after fresh scoped authority.
export async function listWorkspaceApprovalsInTransaction(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, input?: unknown): Promise<ApprovalRecord[]> {
  assertWorkspacePermission(access, "approvals:read");
  const filters = parseApprovalFilters(input), workspaceId = access.id;
  const requests = await transaction.approvalRequest.findMany({
    where: { workspaceId, ...(access.role !== "owner" ? { subjectKind: { notIn: access.role === "reviewer" ? [...LAUNCH_APPROVAL_SUBJECTS] : [...PRIVATE_APPROVAL_SUBJECTS] } } : {}), ...((access.role === "reviewer" || filters.view === "mine") ? { approverId: actor.id } : {}), ...(access.role === "reviewer" ? { OR: [{ subjectKind: { not: "order_refund" } }, { authorizedById: access.ownerId, authorizedAt: { not: null } }] } : {}), ...(filters.view === "history" ? { status: { not: "pending" } } : filters.view === "mine" ? { status: "pending" } : {}) },
    include: reviewInclude, orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }, { id: "asc" }],
  });
  const result: ApprovalRecord[] = [];
  for (const request of requests) result.push(record(await withEmailRevision(transaction, request), access, actor));
  return result;
}

export function createApprovalRepository(database: PrismaClient, config: { now?: () => Date } = {}) {
  const clock = config.now ?? (() => new Date());
  function now() {
    const at = new Date(clock().getTime());
    if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server date is required.");
    return at;
  }
  return {
    options(actor: WorkspaceActor, workspaceId: string, listingId: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "approvals:request", async (transaction, access) => {
        const listing = await draft(transaction, workspaceId, listingId);
        const current = await transaction.approvalRequest.findFirst({ where: { listingId, titleVersion: listing.titleVersion, subjectKind: "title" }, include: reviewInclude });
        return {
          access, listing: { id: listing.id, title: listing.title, titleVersion: listing.titleVersion },
          currentStatus: current ? current.status as ApprovalStatus : "needs_review" as const,
          currentRequest: current ? record(current, access, actor) : null, approvers: await approvers(transaction, access),
        };
      });
    },
    request(actor: WorkspaceActor, workspaceId: string, listingId: string, input: unknown): Promise<ApprovalRecord> {
      return withWorkspaceAccess(database, actor, workspaceId, "approvals:request", async (transaction, access) => {
        const data = fields(input, ["titleVersion", "approverId", "dueDate", "changeSummary"]);
        const expectedVersion = titleVersion(data.titleVersion);
        const listing = await draft(transaction, workspaceId, listingId);
        if (listing.titleVersion !== expectedVersion) throw new WorkspaceAccessError(409, "The title changed. Refresh before requesting approval.");
        const existing = await transaction.approvalRequest.findFirst({ where: { listingId, titleVersion: expectedVersion, subjectKind: "title" }, include: reviewInclude });
        if (existing) {
          if (existing.submittedTitle !== listing.title) throw new WorkspaceAccessError(409, "The current title no longer matches this review snapshot.");
          if (existing.status === "pending") return record(existing, access, actor);
          throw new WorkspaceAccessError(409, "This title version already has a review outcome. Change the title before requesting a new review.");
        }
        const approver = await namedApprover(transaction, access, data.approverId);
        const dueDate = approvalDate(data.dueDate);
        const changeSummary = text(data.changeSummary, "Change summary", 2000);
        const guide = await readBrandGuideContextInTransaction(transaction, workspaceId, { subjectKind: "listing", subjectId: listingId });
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        await recordInitialListingVersion(transaction, actor, listing);
        const previous = expectedVersion > 1 ? await transaction.listingTitleVersion.findUnique({ where: { listingId_titleVersion: { listingId, titleVersion: expectedVersion - 1 } }, select: { title: true } }) : null;
        const at = now();
        const priorCorrections = await transaction.approvalRequest.findMany({ where: { workspaceId, listingId, subjectKind: "title", status: "changes_requested", titleVersion: { lt: expectedVersion }, task: { status: { not: "completed" } } } });
        for (const prior of priorCorrections) await closeApprovalTask(transaction, prior.taskId, person, `Revised and resubmitted as title version ${expectedVersion}. The earlier decision remains in the approval history.`, at);
        const task = await transaction.workspaceTask.create({ data: {
          workspaceId, listingId, creatorId: person.id, assigneeId: access.ownerId, kind: "approval", checklistSourceId: "PP005",
          title: `Review title version ${expectedVersion}: ${listing.title}`.slice(0, 200),
          expectedEvidence: "Record an explicit approval or request changes for the immutable title snapshot in the linked approval request.",
          evidenceRequired: true, dueDate, status: "open", nextAction: `${approver.name} must review this version and record a decision in the approval request.`.slice(0, 2000),
          createdAt: at, updatedAt: at,
        }, select: { id: true } });
        const request = await transaction.approvalRequest.create({ data: {
          workspaceId, listingId, titleVersion: expectedVersion, submittedTitle: listing.title, previousTitle: previous?.title ?? null,
          requesterId: person.id, requesterName: person.name, approverId: approver.id, approverName: approver.name,
          authorizedById: approver.role === "reviewer" ? person.id : null, authorizedAt: approver.role === "reviewer" ? at : null,
          ...(guide.adopted ? { subjectSnapshot: JSON.parse(JSON.stringify({ brandGuide: guide.adopted })) as Prisma.InputJsonObject } : {}),
          dueDate, changeSummary, taskId: task.id, createdAt: at, updatedAt: at,
        }, select: { id: true } });
        await appendApprovalEvent(transaction, request.id, person, "requested", { titleVersion: expectedVersion, approverId: approver.id, reviewerAuthorizedBy: approver.role === "reviewer" ? person.id : null }, at);
        await taskEvent(transaction, task.id, person, "created", { source: "approval", approvalRequestId: request.id, titleVersion: expectedVersion, assigneeId: access.ownerId }, at);
        await notifyOwner(transaction, { id: request.id, titleVersion: expectedVersion, submittedTitle: listing.title }, access.ownerId, "requested", at);
        return record(await findRequest(transaction, access, actor, request.id), access, actor);
      });
    },
    list(actor: WorkspaceActor, workspaceId: string, input?: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "approvals:read", async (transaction, access) => {
        let filters;
        try { filters = parseApprovalFilters(input); }
        catch (error) { if (error instanceof ApprovalPolicyError) throw new WorkspaceAccessError(400, error.message); throw error; }
        return { requests: await listWorkspaceApprovalsInTransaction(transaction, access, actor, filters) };
      });
    },
    get(actor: WorkspaceActor, workspaceId: string, id: string): Promise<ApprovalRecord> {
      return withWorkspaceAccess(database, actor, workspaceId, "approvals:read", async (transaction, access) => record(await findRequest(transaction, access, actor, id), access, actor));
    },
    decide(actor: WorkspaceActor, workspaceId: string, id: string, input: unknown): Promise<ApprovalRecord> {
      return withWorkspaceAccess(database, actor, workspaceId, "approvals:read", async (transaction, access) => {
        const data = fields(input, ["titleVersion", "personalisationRevision", "supplierRevision", "pricingRevision", "decision", "reason"]);
        const expectedVersion = titleVersion(data.titleVersion);
        const request = await findRequest(transaction, access, actor, id);
        if (isLaunchApprovalSubject(request.subjectKind)) throw new WorkspaceAccessError(403, "Launch spending and readiness decisions require the owner to validate the exact shop pilot in its launch checklist.");
        if(request.subjectKind==="customer_replacement")throw new WorkspaceAccessError(403,"Use the exact private customer replacement review to record this decision.");
        if(request.subjectKind==="order_refund")throw new WorkspaceAccessError(403,"Use the exact private refund review to validate the original payment, reserved balance and financial decision.");
        if (request.subjectKind === "listing_publication") throw new WorkspaceAccessError(403, "Listing publication sign-off requires the owner to revalidate its exact saved listing in Review for publication.");
        // Authority is rechecked even for retries of a terminal decision.
        if (!canAct(request, access, actor)) throw new WorkspaceAccessError(403, "Only the named, currently authorised merchant approver can decide this request.");
        if (expectedVersion !== request.titleVersion || !currentSubject(request) || (request.subjectKind === "personalisation" && personalisationRevision(data.personalisationRevision) !== request.personalisationRevision?.number) || (request.supplierSample && supplierInteger(data.supplierRevision, "supplierRevision", 2_147_483_647, 1) !== (request.supplierInspection?.number ?? 1)) || (request.pricingRevision && pricingInteger(data.pricingRevision, "pricingRevision") !== request.pricingRevision.number)) {
          throw new WorkspaceAccessError(409, request.pricingRevision ? "This pricing review no longer matches the current proposal. Review its current revision and any newly requested exception." : request.supplierSample ? "This supplier review is stale or its option is withdrawn. Open the current sample and inspection before deciding." : request.subjectKind === "personalisation" ? `This personalisation request is stale. Current revision: ${request.personalisationRevision?.template.currentRevision}. Open a review of the current design and policy.` : "This request no longer matches the current draft. Review a new request for the current title.");
        }
        if (data.decision !== "approved" && data.decision !== "changes_requested") throw new WorkspaceAccessError(400, "Choose approval or request changes.");
        if (request.status === data.decision) return record(request, access, actor);
        if (request.status !== "pending") throw new WorkspaceAccessError(409, "This request already has an outcome and cannot be decided again.");
        if (request.subjectKind === "title" && request.listingId) { const guide = await readBrandGuideContextInTransaction(transaction, workspaceId, { subjectKind: "listing", subjectId: request.listingId }); if ((guide.adopted?.id ?? null) !== (titleRequestGuide(request)?.id ?? null)) throw new WorkspaceAccessError(409, "The selected brand guide changed after this title request was submitted. Inspect its recorded guide; restore that selection or use a fresh publication review for the new guide."); }
        if (data.decision === "approved" && request.subjectKind === "supplier_quality" && !request.supplierInspection?.overallPass) throw new WorkspaceAccessError(400, "A failed quality inspection cannot be signed off. Request changes and record a revised inspection.");
        const paidReview = request.subjectKind === "paid_campaign" ? await assertPaidApprovalInTransaction(transaction, access, request, now()) : null;
        if (request.subjectKind === "marketing_email") await assertEmailApprovalInTransaction(transaction, access, request, now());
        if (request.subjectKind === "campaign_entry") await assertCalendarApprovalInTransaction(transaction, access, request, now());
        const reason = data.reason === undefined && data.decision === "approved" ? "" : data.reason;
        if (typeof reason !== "string" || reason.trim().length > 4000 || (data.decision === "changes_requested" && !reason.trim())) {
          throw new WorkspaceAccessError(400, "Explain requested changes using up to 4000 characters. An approval note is optional.");
        }
        if (data.decision === "approved" && paidReview?.standingException) {
          if (access.role !== "owner" || actor.id !== access.ownerId) throw new WorkspaceAccessError(403, "Only the merchant owner may approve an exception to the recorded standing advertising authority.");
          if (!reason.trim()) throw new WorkspaceAccessError(400, "Record the owner's reason for authorising this exact campaign cap as an exception to the unchanged service agreement.");
        }
        if (data.decision === "approved" && request.subjectKind === "pricing") {
          const calculation = assertPricingSnapshotReady(request.subjectSnapshot as unknown as PricingSnapshot);
          if (calculation.breaches.length && !reason.trim()) throw new WorkspaceAccessError(400, "Record the merchant's explicit reason for approving this exact floor or discount exception.");
        }
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        const at = now();
        const changed = await transaction.approvalRequest.updateMany({
          where: { id, workspaceId, status: "pending", titleVersion: expectedVersion },
          data: { status: data.decision, decisionActorId: person.id, decisionActorName: person.name, decisionAt: at, decisionReason: reason.trim(), updatedAt: at },
        });
        if (changed.count !== 1) throw new WorkspaceAccessError(409, "This request changed. Refresh before recording a decision.");
        if (data.decision === "approved" && request.subjectKind === "paid_campaign") await recordPaidCampaignApprovalInTransaction(transaction, access, actor, request, reason.trim(), at);
        if (data.decision === "approved" && request.subjectKind === "campaign_entry") { const context=calendarRequestContext(request)!; await captureBrandGuideUseInTransaction(transaction,{workspaceId,actorId:person.id,actorName:person.name,subjectKind:"campaign",subjectId:context.campaignId,subjectVersion:`entry:${context.entryId}:${context.revision}`,at}); }
        if (data.decision === "approved" && request.subjectKind === "title" && request.listingId) await captureBrandGuideUseInTransaction(transaction, { workspaceId, actorId: person.id, actorName: person.name, subjectKind: "listing", subjectId: request.listingId, subjectVersion: `title:${request.titleVersion}`, at });
        if (data.decision === "approved" && request.subjectKind === "personalisation") {
          const revision = request.personalisationRevision!; const preview = await transaction.personalisationPreview.findFirst({ where: { id: request.personalisationPreviewId!, revisionId: revision.id, workspaceId, status: "completed" } });
          if (!preview || !request.subjectSnapshot) throw new WorkspaceAccessError(409, "The exact successful personalisation preview is unavailable.");
          const previous = await transaction.personalisationVersion.findFirst({ where: { templateId: revision.templateId, workspaceId }, orderBy: { effectiveAt: "desc" } });
          if (previous && at <= previous.effectiveAt) throw new WorkspaceAccessError(409, "The approval time must follow the previous effective version. Retry this pending decision.");
          await transaction.personalisationVersion.create({ data: { templateId: revision.templateId, workspaceId, number: (previous?.number ?? 0) + 1, revisionId: revision.id, previewId: preview.id, approvalRequestId: request.id, snapshot: request.subjectSnapshot as Prisma.InputJsonObject, snapshotHash: personalisationHash(request.subjectSnapshot), effectiveAt: at, actorId: person.id, actorName: person.name, createdAt: at } });
        }
        if (data.decision === "approved" && request.subjectKind === "pricing") {
          const revision = request.pricingRevision!, captured = request.subjectSnapshot as unknown as PricingSnapshot;
          const previous = await transaction.pricingVersion.findFirst({ where: { profileId: revision.profileId, workspaceId }, orderBy: { effectiveAt: "desc" } });
          const effectiveAt = revision.effectiveFrom && revision.effectiveFrom > at ? revision.effectiveFrom : at;
          if (previous && effectiveAt <= previous.effectiveAt) throw new WorkspaceAccessError(409, `This price must take effect after the last approved or scheduled price at ${previous.effectiveAt.toISOString()}. Save a later effective date and request a fresh review.`);
          await transaction.pricingVersion.create({ data: { profileId: revision.profileId, workspaceId, number: (previous?.number ?? 0) + 1, revisionId: revision.id, approvalRequestId: request.id, snapshot: request.subjectSnapshot as Prisma.InputJsonObject, snapshotHash: pricingHash(request.subjectSnapshot), effectiveAt, actorId: person.id, actorName: person.name, exceptionReason: captured.calculation.breaches.length ? reason.trim() : null, createdAt: at } });
        }
        await appendApprovalEvent(transaction, id, person, data.decision, { titleVersion: expectedVersion, reason: reason.trim() }, at);
        if (data.decision === "approved") await closeApprovalTask(transaction, request.taskId, person, `Approved ${request.subjectKind === "paid_campaign" ? `only paid test plan revision ${expectedVersion} and its exact cap; this neither purchases nor launches an advert` : request.subjectKind === "marketing_email" ? `only marketing email revision ${expectedVersion}, its exact sender, message and audience purpose; each delivery still requires current consent and send authority` : request.subjectKind === "campaign_entry" ? `only calendar creative revision ${expectedVersion}, its exact copy, account, planned time and destination; this does not publish or authorise advertising spend` : request.subjectKind === "pricing" ? `only pricing revision ${request.pricingRevision?.number}, its recorded assumptions and any explicitly reasoned exact exception; this does not publish or charge` : request.subjectKind === "supplier_spend" ? "only the exact sample spend; this is not a quality signoff" : request.subjectKind === "supplier_quality" ? `only sample quality inspection ${request.supplierInspection?.number}; this does not authorise spending` : request.subjectKind === "personalisation" ? `personalisation design and policy version ${request.personalisationRevision?.number}` : `title version ${expectedVersion}`}. ${reason.trim()}`, at);
        else await openCorrectionTask(transaction, request, access.ownerId, person, reason.trim(), at);
        await notifyOwner(transaction, request, access.ownerId, data.decision, at);
        return record(await findRequest(transaction, access, actor, id), access, actor);
      });
    },
    authorizeApprover(actor: WorkspaceActor, workspaceId: string, id: string, input: unknown): Promise<ApprovalRecord> {
      return withWorkspaceAccess(database, actor, workspaceId, "approvals:authorize", async (transaction, access) => {
        const data = fields(input, ["approverId"]);
        if (typeof data.approverId !== "string" || !data.approverId) throw new WorkspaceAccessError(400, "Choose the named approver for this request.");
        const request = await findRequest(transaction, access, actor, id);
        if(request.subjectKind==="customer_replacement")throw new WorkspaceAccessError(403,"Use the private replacement request to authorise its exact named approver.");
        if(request.subjectKind==="order_refund")throw new WorkspaceAccessError(403,"Use the exact private refund request to authorise its named financial approver.");
        if (isLaunchApprovalSubject(request.subjectKind)) throw new WorkspaceAccessError(403, "Launch spending and readiness authority belongs to the current workspace owner and cannot be delegated through an ordinary approval.");
        if (request.subjectKind === "paid_campaign") await assertPaidApprovalInTransaction(transaction, access, request, now());
        if (request.subjectKind === "marketing_email") await assertEmailApprovalInTransaction(transaction, access, request, now());
        if (request.subjectKind === "campaign_entry") await assertCalendarApprovalInTransaction(transaction, access, request, now());
        if (request.status !== "pending" || !currentSubject(request)) throw new WorkspaceAccessError(409, "Only a current pending review can have its approver changed.");
        if (request.subjectKind === "paid_campaign" && (await assertPaidApprovalInTransaction(transaction, access, request, now())).standingException && data.approverId !== access.ownerId) throw new WorkspaceAccessError(403, "Only the owner may decide an exception above the recorded standing advertising authority.");
        const approver = await namedApprover(transaction, access, data.approverId);
        if (approver.id === request.approverId && (approver.role === "owner" || request.authorizedById === access.ownerId)) return record(request, access, actor);
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        const at = now();
        await transaction.approvalRequest.update({ where: { id }, data: {
          approverId: approver.id, approverName: approver.name, authorizedById: approver.role === "reviewer" ? person.id : null,
          authorizedAt: approver.role === "reviewer" ? at : null, updatedAt: at,
        } });
        await appendApprovalEvent(transaction, id, person, "approver_authorized", { from: request.approverId, to: approver.id, reviewerAuthorizedBy: approver.role === "reviewer" ? person.id : null }, at);
        await transaction.workspaceTask.update({ where: { id: request.taskId }, data: {
          nextAction: `${approver.name} must review this version and record a decision in the approval request.`.slice(0, 2000), version: { increment: 1 }, updatedAt: at,
        } });
        await taskEvent(transaction, request.taskId, person, "updated", { source: "approval", approverId: approver.id }, at);
        return record(await findRequest(transaction, access, actor, id), access, actor);
      });
    },
    notifications(actor: WorkspaceActor, workspaceId: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", (transaction, access) => transaction.approvalNotification.findMany({
        where: { recipientId: actor.id, request: { workspaceId: access.id } }, select: { id: true, approvalRequestId: true, message: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      }));
    },
  };
}

// PP026 reuses the same immutable request, events, task evidence and notification
// records. This is called only after its dedicated server-side revalidation.
export async function recordListingPublicationApprovalInTransaction(transaction: Prisma.TransactionClient, actor: WorkspaceActor, access: WorkspaceAccess, input: { listing: { id: string; title: string; titleVersion: number }; revision: number; fingerprint: string; snapshot: Prisma.InputJsonObject; ruleSetVersion: string; note: string; at: Date }) {
  if (access.role !== "owner" || actor.id !== access.ownerId) throw new WorkspaceAccessError(403, "Only the workspace owner may sign off a listing for publication.");
  const person = await getVerifiedWorkspaceActor(transaction, actor), listing = await draft(transaction, access.id, input.listing.id);
  await recordInitialListingVersion(transaction, actor, listing);
  const task = await transaction.workspaceTask.create({ data: { workspaceId: access.id, listingId: listing.id, creatorId: person.id, assigneeId: access.ownerId, kind: "approval", checklistSourceId: "PP005", title: `Listing publication sign-off ${input.revision}: ${listing.title}`.slice(0,200), expectedEvidence: "The workspace owner validates and approves the exact saved listing, destination and versioned channel rules in Review for publication.", evidenceRequired: true, dueDate: new Date(input.at.toISOString().slice(0,10)+"T00:00:00.000Z"), status: "open", createdAt: input.at, updatedAt: input.at } });
  const request = await transaction.approvalRequest.create({ data: { workspaceId: access.id, listingId: listing.id, titleVersion: listing.titleVersion, subjectKind: "listing_publication", subjectSnapshot: input.snapshot, submittedTitle: listing.title, requesterId: person.id, requesterName: person.name, approverId: person.id, approverName: person.name, dueDate: task.dueDate!, changeSummary: `Owner sign-off of saved listing revision ${input.revision} against ${input.ruleSetVersion}. This records local consent and makes no marketplace publication call.`, status: "approved", decisionActorId: person.id, decisionActorName: person.name, decisionAt: input.at, decisionReason: input.note, taskId: task.id, createdAt: input.at, updatedAt: input.at } });
  await appendApprovalEvent(transaction, request.id, person, "requested", { subjectKind: "listing_publication", revision: input.revision, fingerprint: input.fingerprint, ruleSetVersion: input.ruleSetVersion, approverId: person.id }, input.at);
  await taskEvent(transaction, task.id, person, "created", { source: "approval", approvalRequestId: request.id, subjectKind: "listing_publication", revision: input.revision }, input.at);
  await appendApprovalEvent(transaction, request.id, person, "approved", { subjectKind: "listing_publication", revision: input.revision, fingerprint: input.fingerprint, ruleSetVersion: input.ruleSetVersion, reason: input.note }, input.at);
  await closeApprovalTask(transaction, task.id, person, `Owner approved only listing publication revision ${input.revision} for its exact destination, rendered values and rule set ${input.ruleSetVersion}. No marketplace call was made. ${input.note}`, input.at);
  await transaction.approvalNotification.create({ data: { approvalRequestId: request.id, recipientId: access.ownerId, event: "approved", message: `Listing publication revision ${input.revision} of "${listing.title}" was signed off locally for its recorded shop and channel.`, createdAt: input.at } });
  return request;
}

function readReplacementContext(value:unknown,wid:string){if(!value||typeof value!=="object"||Array.isArray(value))return null;const row=value as Record<string,unknown>;if(typeof row.caseId!=="string"||typeof row.revisionId!=="string"||!/^[-a-zA-Z0-9_]{1,200}$/u.test(row.caseId)||!/^[-a-zA-Z0-9_]{1,200}$/u.test(row.revisionId))return null;return {caseId:row.caseId,revisionId:row.revisionId,href:`/workspaces/${encodeURIComponent(wid)}/customer-cases/${encodeURIComponent(row.caseId)}/replacements/${encodeURIComponent(row.revisionId)}`};}

function readRefundContext(value:unknown,wid:string){if(!value||typeof value!=="object"||Array.isArray(value))return null;const row=value as Record<string,unknown>;if(typeof row.orderId!=="string"||typeof row.revisionId!=="string"||!/^[-a-zA-Z0-9_]{1,200}$/u.test(row.orderId)||!/^[-a-zA-Z0-9_]{1,200}$/u.test(row.revisionId))return null;return {orderId:row.orderId,revisionId:row.revisionId,href:`/workspaces/${encodeURIComponent(wid)}/orders/${encodeURIComponent(row.orderId)}/refunds/revisions/${encodeURIComponent(row.revisionId)}`};}

// PP051 reuses PP005's exact request, task, decision and notification records.
export async function readCalendarApprovalInTransaction(tx:Prisma.TransactionClient,access:WorkspaceAccess,actor:WorkspaceActor,requestId:string){return record(await findRequest(tx,access,actor,requestId),access,actor);}
export async function requestCalendarApprovalInTransaction(tx:Prisma.TransactionClient,access:WorkspaceAccess,actor:WorkspaceActor,input:{revisionId:string;snapshot:Prisma.InputJsonObject;approverId?:unknown;dueDate:unknown;changeSummary:unknown},at:Date){
 const revision=await tx.marketingEntryRevision.findFirst({where:{id:input.revisionId,workspaceId:access.id},include:{entry:true}});if(!revision||revision.number!==revision.entry.currentRevision)throw new WorkspaceAccessError(409,"Review the current saved calendar revision.");
 if(revision.approvalRequestId){const existing=await readCalendarApprovalInTransaction(tx,access,actor,revision.approvalRequestId);if(existing.status==="pending")return existing;throw new WorkspaceAccessError(409,"This exact calendar revision already has an outcome. Revise it before requesting a fresh decision.");}
 const approver=await namedApprover(tx,access,input.approverId),person=await getVerifiedWorkspaceActor(tx,actor),dueDate=approvalDate(input.dueDate),content=revision.content as unknown as {title:string};
 const task=await tx.workspaceTask.create({data:{workspaceId:access.id,listingId:revision.listingId,creatorId:person.id,assigneeId:access.ownerId,kind:"approval",checklistSourceId:"PP005",title:`Review calendar creative v${revision.number}: ${content.title}`.slice(0,200),expectedEvidence:"Decide the exact calendar creative, copy, account, planned time and confirmed live destination. Approval does not post externally or authorise advertising spend.",evidenceRequired:true,dueDate,status:"open",nextAction:`${approver.name} must review this exact calendar entry in its linked approval.`,createdAt:at,updatedAt:at}});
 const request=await tx.approvalRequest.create({data:{workspaceId:access.id,listingId:null,titleVersion:revision.number,subjectKind:"campaign_entry",subjectSnapshot:input.snapshot,submittedTitle:content.title||"Calendar entry",requesterId:person.id,requesterName:person.name,approverId:approver.id,approverName:approver.name,authorizedById:approver.role==="reviewer"?person.id:null,authorizedAt:approver.role==="reviewer"?at:null,dueDate,changeSummary:text(input.changeSummary,"Change summary",2000),taskId:task.id,createdAt:at,updatedAt:at}});
 await tx.marketingEntryRevision.update({where:{id:revision.id},data:{approvalRequestId:request.id}});
 await appendApprovalEvent(tx,request.id,person,"requested",{subjectKind:"campaign_entry",revision:revision.number,approverId:approver.id},at);await taskEvent(tx,task.id,person,"created",{source:"approval",approvalRequestId:request.id,subjectKind:"campaign_entry",revision:revision.number},at);await notifyOwner(tx,request,access.ownerId,"requested",at);return readCalendarApprovalInTransaction(tx,access,actor,request.id);
}
export async function supersedeCalendarApprovalsInTransaction(tx:Prisma.TransactionClient,access:WorkspaceAccess,actor:WorkspaceActor,entryId:string,nextRevision:number,at:Date){
 const revisions=await tx.marketingEntryRevision.findMany({where:{workspaceId:access.id,entryId,approvalRequest:{status:"pending"}},include:{approvalRequest:true}}),person=await getVerifiedWorkspaceActor(tx,actor);for(const row of revisions){const request=row.approvalRequest!;await tx.approvalRequest.update({where:{id:request.id},data:{status:"superseded",updatedAt:at}});await appendApprovalEvent(tx,request.id,person,"superseded",{subjectKind:"campaign_entry",revision:row.number,nextRevision},at);await closeApprovalTask(tx,request.taskId,person,`Calendar entry revision ${row.number} was superseded. The revised creative and copy need a new explicit decision.`,at);await notifyOwner(tx,request,access.ownerId,"superseded",at);}
}

export async function readMarketingEmailApprovalInTransaction(tx:Prisma.TransactionClient,access:WorkspaceAccess,actor:WorkspaceActor,requestId:string){return record(await findRequest(tx,access,actor,requestId),access,actor);}
export async function requestMarketingEmailApprovalInTransaction(tx:Prisma.TransactionClient,access:WorkspaceAccess,actor:WorkspaceActor,input:{revisionId:string;snapshot:Prisma.InputJsonObject;approverId?:unknown;dueDate:unknown;changeSummary:unknown},at:Date){
 const revision=await tx.marketingEmailRevision.findFirst({where:{id:input.revisionId,workspaceId:access.id},include:{campaign:true}});if(!revision||revision.number!==revision.campaign.currentRevision)throw new WorkspaceAccessError(409,"Review the current saved email revision.");
 if(revision.approvalRequestId){const existing=await readMarketingEmailApprovalInTransaction(tx,access,actor,revision.approvalRequestId);if(existing.status==="pending")return existing;throw new WorkspaceAccessError(409,"This email revision already has an outcome. Revise it for a fresh decision.");}
 const approver=await namedApprover(tx,access,input.approverId),person=await getVerifiedWorkspaceActor(tx,actor),dueDate=approvalDate(input.dueDate),content=revision.content as unknown as {subject:string};
 const task=await tx.workspaceTask.create({data:{workspaceId:access.id,listingId:null,creatorId:person.id,assigneeId:access.ownerId,kind:"approval",checklistSourceId:"PP005",title:`Review marketing email v${revision.number}: ${content.subject}`.slice(0,200),expectedEvidence:"Decide this exact message, sender and consent-purpose audience. This decision never replaces consent or sends an email.",evidenceRequired:true,dueDate,status:"open",nextAction:`${approver.name} must review this email revision in its linked approval.`,createdAt:at,updatedAt:at}});
 const request=await tx.approvalRequest.create({data:{workspaceId:access.id,listingId:null,titleVersion:revision.number,subjectKind:"marketing_email",subjectSnapshot:input.snapshot,submittedTitle:content.subject||"Marketing email",requesterId:person.id,requesterName:person.name,approverId:approver.id,approverName:approver.name,authorizedById:approver.role==="reviewer"?person.id:null,authorizedAt:approver.role==="reviewer"?at:null,dueDate,changeSummary:text(input.changeSummary,"Change summary",2000),taskId:task.id,createdAt:at,updatedAt:at}});
 await tx.marketingEmailRevision.update({where:{id:revision.id},data:{approvalRequestId:request.id}});
 await appendApprovalEvent(tx,request.id,person,"requested",{subjectKind:"marketing_email",revision:revision.number,approverId:approver.id},at);await taskEvent(tx,task.id,person,"created",{source:"approval",approvalRequestId:request.id,subjectKind:"marketing_email",revision:revision.number,emailContext:{campaignId:revision.campaignId,revisionId:revision.id,revision:revision.number}},at);await notifyOwner(tx,request,access.ownerId,"requested",at);return readMarketingEmailApprovalInTransaction(tx,access,actor,request.id);
}
export async function supersedeMarketingEmailApprovalsInTransaction(tx:Prisma.TransactionClient,access:WorkspaceAccess,actor:WorkspaceActor,campaignId:string,nextRevision:number,at:Date){
 const revisions=await tx.marketingEmailRevision.findMany({where:{workspaceId:access.id,campaignId,approvalRequest:{status:"pending"}},include:{approvalRequest:true}}),person=await getVerifiedWorkspaceActor(tx,actor);for(const row of revisions){const request=row.approvalRequest!;await tx.approvalRequest.update({where:{id:request.id},data:{status:"superseded",updatedAt:at}});await appendApprovalEvent(tx,request.id,person,"superseded",{subjectKind:"marketing_email",revision:row.number,nextRevision},at);await closeApprovalTask(tx,request.taskId,person,`Marketing email revision ${row.number} was superseded. Revised content and audience purpose need a new decision.`,at);await notifyOwner(tx,request,access.ownerId,"superseded",at);}
}

export async function readPaidCampaignApprovalInTransaction(tx:Prisma.TransactionClient,access:WorkspaceAccess,actor:WorkspaceActor,requestId:string){return record(await findRequest(tx,access,actor,requestId),access,actor);}
export async function requestPaidCampaignApprovalInTransaction(tx:Prisma.TransactionClient,access:WorkspaceAccess,actor:WorkspaceActor,input:{revisionId:string;snapshot:Prisma.InputJsonObject;approverId?:unknown;dueDate:unknown;changeSummary:unknown},at:Date){
 const revision=await tx.paidCampaignRevision.findFirst({where:{id:input.revisionId,workspaceId:access.id},include:{campaign:true}});if(!revision||revision.number!==revision.campaign.currentRevision)throw new WorkspaceAccessError(409,"Review the current saved paid test plan.");
 if(revision.approvalRequestId){const existing=await readPaidCampaignApprovalInTransaction(tx,access,actor,revision.approvalRequestId);if(existing.status==="pending")return existing;throw new WorkspaceAccessError(409,"This paid-plan revision already has an outcome. Revise it for a new decision.");}
 const approver=await namedApprover(tx,access,input.approverId),person=await getVerifiedWorkspaceActor(tx,actor),dueDate=approvalDate(input.dueDate);
 const task=await tx.workspaceTask.create({data:{workspaceId:access.id,listingId:null,creatorId:person.id,assigneeId:access.ownerId,kind:"approval",checklistSourceId:"PP005",title:`Review paid test v${revision.number}: ${revision.campaign.title}`.slice(0,200),expectedEvidence:"Decide the exact paid test, approved creative, live destination, criteria and spend cap. This approval neither purchases nor launches an advert.",evidenceRequired:true,dueDate,status:"open",nextAction:`${approver.name} must decide this exact plan in its linked approval.`,createdAt:at,updatedAt:at}});
 const request=await tx.approvalRequest.create({data:{workspaceId:access.id,listingId:null,titleVersion:revision.number,subjectKind:"paid_campaign",subjectSnapshot:input.snapshot,submittedTitle:revision.campaign.title,requesterId:person.id,requesterName:person.name,approverId:approver.id,approverName:approver.name,authorizedById:approver.role==="reviewer"?person.id:null,authorizedAt:approver.role==="reviewer"?at:null,dueDate,changeSummary:text(input.changeSummary,"Change summary",2000),taskId:task.id,createdAt:at,updatedAt:at}});
 await tx.paidCampaignRevision.update({where:{id:revision.id},data:{approvalRequestId:request.id}});
 await appendApprovalEvent(tx,request.id,person,"requested",{subjectKind:"paid_campaign",revision:revision.number,approverId:approver.id},at);await taskEvent(tx,task.id,person,"created",{source:"approval",approvalRequestId:request.id,subjectKind:"paid_campaign",revision:revision.number},at);await notifyOwner(tx,request,access.ownerId,"requested",at);return readPaidCampaignApprovalInTransaction(tx,access,actor,request.id);
}
export async function supersedePaidCampaignApprovalsInTransaction(tx:Prisma.TransactionClient,access:WorkspaceAccess,actor:WorkspaceActor,campaignId:string,nextRevision:number,at:Date){const revisions=await tx.paidCampaignRevision.findMany({where:{workspaceId:access.id,campaignId,approvalRequest:{status:"pending"}},include:{approvalRequest:true}}),person=await getVerifiedWorkspaceActor(tx,actor);for(const row of revisions){const request=row.approvalRequest!;await tx.approvalRequest.update({where:{id:request.id},data:{status:"superseded",updatedAt:at}});await appendApprovalEvent(tx,request.id,person,"superseded",{subjectKind:"paid_campaign",revision:row.number,nextRevision},at);await closeApprovalTask(tx,request.taskId,person,`Paid plan revision ${row.number} was superseded. An existing approved cap remains effective until a revised exact decision.`,at);await notifyOwner(tx,request,access.ownerId,"superseded",at);}}
