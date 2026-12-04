import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, getWorkspaceAccess, lockWorkspace, WorkspaceAccessError } from "@/lib/workspaces/access";
import { taskToday } from "@/lib/workspaces/task-policy";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { hasPaidCampaignFinanceAccess, paidCampaignPeople } from "./access";
import type { PaidCampaignContent, PaidCampaignSource } from "./policy";
import type { PaidCampaignReport, PaidCampaignReportScope } from "./report";

export const PAID_CAMPAIGN_TASK_KIND = "paid_review";
/** Canonical breaches remain open even if their task is manually completed.
 * Completing work cannot pause the provider or approve a larger spend cap. */
export async function reconcilePaidCampaignBreaches(tx: Prisma.TransactionClient, scope: PaidCampaignReportScope, report: PaidCampaignReport, at: Date) {
  if (!report.evaluationCurrent || report.cutoff !== at.toISOString() || report.generatedAt !== at.toISOString()) return;
  const workspaceId = scope.access.id;
  await lockWorkspace(tx, workspaceId);
  const access = await getWorkspaceAccess(tx, scope.actor, workspaceId), person = await getVerifiedWorkspaceActor(tx, scope.actor);
  const campaign = await tx.paidCampaign.findFirst({ where: { id: scope.campaignId, workspaceId }, include: { activeRevision: { include: { approvalRequest: true } } } });
  if (!campaign?.activeRevision || campaign.id !== report.campaignId || campaign.activeRevision.number !== report.revision || access.ownerId !== scope.access.ownerId) throw new WorkspaceAccessError(409, "Review work must refer to the current exact approved campaign.");
  const approval = campaign.activeRevision.approvalRequest;
  const narrowApprovedReviewer = access.role === "reviewer" && approval?.status === "approved" && approval.decisionActorId === person.id && approval.approverId === person.id && approval.authorizedById === access.ownerId && approval.authorizedAt !== null;
  if (!narrowApprovedReviewer && !await hasPaidCampaignFinanceAccess(tx, scope.actor, workspaceId, campaign.id, at)) throw new WorkspaceAccessError(403, "Current authority for this campaign is required to update its financial review work.");
  const content = campaign.activeRevision.content as unknown as PaidCampaignContent, source = campaign.activeRevision.source as unknown as PaidCampaignSource | null;
  const people = await paidCampaignPeople(tx, workspaceId, campaign.id, at), assigneeId = people.some(item => item.id === content.responsibleId) ? content.responsibleId! : access.ownerId;
  const conditions = [
    { kind: "cap", active: report.criteria.cap.status === "breached", clear: report.criteria.cap.status === "met", reasons: report.criteria.cap.reasons, nextAction: "Check the platform's actual spend immediately. Record an authorised stop/pause outcome or request an explicitly approved revised cap. Task completion does not stop the platform." },
    { kind: "performance", active: report.criteria.stop.status === "breached" || report.criteria.review.status === "met", clear: ["met", "not_set"].includes(report.criteria.stop.status) && ["waiting", "not_set"].includes(report.criteria.review.status), reasons: [...report.criteria.stop.reasons, ...report.criteria.review.reasons], nextAction: "Review the costed attributed orders, actual spend and approved measurable criteria. Record the next decision and any actual platform pause separately; no automatic ad action was taken." },
  ];
  const emit = async (action: string, subjectId: string, outcome: "confirmed" | "held", details: Prisma.InputJsonObject) => {
    const requestKey = randomUUID();
    await tx.paidCampaignEvent.create({ data: { workspaceId, campaignId: campaign.id, action, requestKey, fingerprint: createHash("sha256").update(JSON.stringify({ action, subjectId, details, cutoff: report.cutoff })).digest("hex"), actorId: person.id, actorName: person.name, resultId: subjectId, details, createdAt: at } });
    await appendGovernanceAudit(tx, { workspaceId, actor: person, action: `paid_campaign_${action}`, subjectType: "paid_campaign", subjectId: campaign.id, version: String(report.revision), outcome, at, requestKey });
  };
  for (const condition of conditions) {
    const prior = await tx.paidCampaignBreach.findFirst({ where: { workspaceId, campaignId: campaign.id, kind: condition.kind, status: "open" }, orderBy: { occurrence: "desc" } });
    if (!condition.active) {
      if (!prior || !condition.clear) continue; // Missing evidence never clears a known breach.
      await tx.paidCampaignBreach.update({ where: { id: prior.id }, data: { status: "resolved", resolvedAt: at, lastObservedAt: at } });
      const task = await tx.workspaceTask.findFirst({ where: { id: prior.taskId, workspaceId } });
      if (task && task.status !== "completed") {
        const version = task.version + 1;
        await tx.workspaceTask.update({ where: { id: task.id }, data: { status: "completed", nextAction: null, version, updatedAt: at } });
        const evidence = "The current campaign source data no longer meets this occurrence's breach condition. No external pause, publication or budget increase is implied.";
        await tx.workspaceTaskCompletion.create({ data: { taskId: task.id, taskVersion: version, actorId: person.id, actorName: person.name, evidence, createdAt: at } });
        await tx.workspaceTaskEvent.create({ data: { taskId: task.id, event: "completed", actorId: person.id, actorName: person.name, details: { source: "paid_campaign", breachId: prior.id, conditionCleared: true, externalActionTaken: false }, createdAt: at } });
      }
      await emit("breach_resolved", prior.id, "confirmed", { breachId: prior.id, kind: condition.kind, externalActionTaken: false });
      continue;
    }
    const reason = [...new Set(condition.reasons)].join(" ").slice(0, 2000) || "The approved paid campaign criteria require review.";
    const evidence: Prisma.InputJsonObject = { revision: report.revision, cutoff: report.cutoff, spendMinor: report.campaignActualSpendMinor, spendComplete: report.campaignSpendComplete, contributionAfterMinor: report.campaignContributionAfterMinor, contributionComplete: report.campaignContributionComplete, attributedOrders: report.campaignAttributedOrderCount, externalActionTaken: false };
    if (prior) {
      const task = await tx.workspaceTask.findFirst({ where: { id: prior.taskId, workspaceId } });
      const currentAssigneeId = task?.status !== "completed" && task?.assigneeId && people.some(item => item.id === task.assigneeId) ? task.assigneeId : assigneeId;
      await tx.paidCampaignBreach.update({ where: { id: prior.id }, data: { reason, nextAction: condition.nextAction, assigneeId: currentAssigneeId, lastObservedAt: at, evidence } });
      // A still-active occurrence never duplicates or reopens a manually
      // completed task. The campaign continues to show its unresolved reason.
      if (task && task.status !== "completed" && (task.assigneeId !== currentAssigneeId || task.nextAction !== condition.nextAction)) {
        await tx.workspaceTask.update({ where: { id: task.id }, data: { assigneeId: currentAssigneeId, nextAction: condition.nextAction, version: { increment: 1 }, updatedAt: at } });
        await tx.workspaceTaskEvent.create({ data: { taskId: task.id, event: task.assigneeId !== currentAssigneeId ? "assigned" : "updated", actorId: person.id, actorName: person.name, details: { source: "paid_campaign", breachId: prior.id, from: task.assigneeId, to: currentAssigneeId, externalActionTaken: false }, createdAt: at } });
      }
      continue;
    }
    const latest = await tx.paidCampaignBreach.findFirst({ where: { workspaceId, campaignId: campaign.id, kind: condition.kind }, orderBy: { occurrence: "desc" }, select: { occurrence: true } });
    const id = randomUUID(), taskId = randomUUID(), occurrence = (latest?.occurrence ?? 0) + 1;
    const listingId = source?.destination.listingId && await tx.listing.findFirst({ where: { id: source.destination.listingId, workspaceId }, select: { id: true } }) ? source.destination.listingId : null;
    await tx.workspaceTask.create({ data: { id: taskId, workspaceId, listingId, creatorId: person.id, assigneeId, kind: PAID_CAMPAIGN_TASK_KIND, checklistSourceId: "16.03", title: `Review paid campaign ${condition.kind}: ${campaign.title}`.slice(0, 200), expectedEvidence: "Record the actual source checked, the approved stop/review decision and the next owner action. Link any externally confirmed pause separately. This task cannot authorise spend or pause the external campaign.", evidenceRequired: true, dueDate: new Date(taskToday(at) + "T00:00:00Z"), status: "blocked", nextAction: condition.nextAction, createdAt: at, updatedAt: at } });
    await tx.paidCampaignBreach.create({ data: { id, workspaceId, campaignId: campaign.id, kind: condition.kind, occurrence, status: "open", reason, nextAction: condition.nextAction, taskId, assigneeId, openedAt: at, lastObservedAt: at, evidence } });
    await tx.workspaceTaskEvent.create({ data: { taskId, event: "created", actorId: person.id, actorName: person.name, details: { paidCampaignContext: { campaignId: campaign.id, breachId: id, kind: condition.kind, href: `/workspaces/${workspaceId}/paid-campaigns/${campaign.id}` }, externalActionTaken: false }, createdAt: at } });
    await emit("breach_opened", id, "held", { breachId: id, kind: condition.kind, occurrence, taskId, externalActionTaken: false });
  }
}
