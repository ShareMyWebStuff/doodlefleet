import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { WorkspaceActor } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { listWorkspaceTasksInTransaction } from "@/lib/workspaces/tasks";
import { listWorkspaceApprovalsInTransaction } from "@/lib/workspaces/approvals";
import { getCustomerCaseAccess, getCustomerReplacementReviewAccess } from "@/lib/customer-cases/access";
import { visibleProofDeskRows } from "@/lib/buyer-proofs/view-grants";
import { taskToday } from "@/lib/workspaces/task-policy";
import type { AssignedMerchantAccess } from "./access";
import { assignedWorkCompleted, assignedWorkOverdue, type AssignedWorkFilters, type AssignedWorkRow, type AssignedWorkExport } from "./policy";

export const assignedHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const assignedJson = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export function membershipBinding(scope: AssignedMerchantAccess) { return { workspaceId: scope.access.id, role: scope.access.role, membershipCreatedAt: scope.membershipCreatedAt, membershipAuditId: scope.membershipAuditId, ...(scope.coverGeneration ? { coverGeneration: scope.coverGeneration } : {}) }; }

/** Source adapters reuse the merchant queues' exact item guards. Titles and
 * next actions reach aggregation only after that record is readable. */
export async function assignedRows(tx: Prisma.TransactionClient, actor: WorkspaceActor, scopes: AssignedMerchantAccess[], at: Date): Promise<AssignedWorkRow[]> {
  const rows: AssignedWorkRow[] = [];
  for (const scope of scopes) {
    const { access, merchantName } = scope, binding = membershipBinding(scope), base = `/workspaces/${access.id}`;
    if (access.role === "operator" || access.role === "cover") {
      const tasks = await listWorkspaceTasksInTransaction(tx, access, actor, at);
      for (const task of tasks) {
        if (task.approvalRequest) continue; // Canonical approval row below.
        let extra: unknown = null;
        if (task.customerCase) {
          try { extra = { caseGrantId: (await getCustomerCaseAccess(tx, actor, access.id, task.customerCase.shopId, at)).grantId }; }
          catch (error) { if (error instanceof WorkspaceAccessError) continue; throw error; }
        }
        rows.push({ id: `task:${task.id}`, sourceId: task.id, workspaceId: access.id, merchantName, kind: "task", title: task.title, status: task.status, dueDate: task.dueDate, assignee: task.assigneeEligible ? task.assignee : null, nextAction: task.needsReassignment ? "Reassign this work to an active authorised person." : task.nextAction ?? (task.status === "completed" ? "View the retained completion evidence." : task.customerCase ? "Open the linked customer case for the next permitted action." : "Complete the work and record the expected evidence."), href: `${base}/work/${task.id}`, canAct: ["checklist", "service_quality"].includes(task.kind) && task.status !== "completed", updatedAt: task.updatedAt, scopeFingerprint: assignedHash({ ...binding, extra }) });
      }
    }
    if (access.role === "cover") continue;
    const approvals = await listWorkspaceApprovalsInTransaction(tx, access, actor, { view: "all" });
    for (const request of approvals) {
      let canAct = request.canDecide, extra: unknown = access.role === "reviewer" ? { approverId: request.approver.id, authorizedById: request.authorizedById, authorizedAt: request.authorizedAt?.toISOString() ?? null } : null;
      if (request.customerReplacement) {
        try { const reviewed = await getCustomerReplacementReviewAccess(tx, actor, access.id, request.customerReplacement.caseId, request.customerReplacement.revisionId, at); canAct = reviewed.canDecide; extra = { ...binding, approvalId: reviewed.approval?.id, authorisedAt: reviewed.approval?.authorizedAt?.toISOString() ?? null }; }
        catch (error) { if (error instanceof WorkspaceAccessError) continue; throw error; }
      }
      if (request.orderRefund) {
        if (access.role !== "reviewer" || request.approver.id !== actor.id || request.authorizedById !== access.ownerId || !request.authorizedAt) continue;
        const revision = await tx.orderRefundRevision.findFirst({ where: { id: request.orderRefund.revisionId, workspaceId: access.id, refund: { orderId: request.orderRefund.orderId }, approval: { id: request.id } }, select: { id: true, number: true, execution: { select: { id: true } }, refund: { select: { currentRevision: true } } } });
        if (!revision) continue;
        canAct = request.status === "pending" && revision.number === revision.refund.currentRevision && !revision.execution;
      }
      rows.push({ id: `approval:${request.id}`, sourceId: request.id, workspaceId: access.id, merchantName, kind: "approval", title: request.submittedTitle, status: request.status, dueDate: request.dueDate, assignee: request.approver, nextAction: request.status === "pending" ? canAct ? "Inspect the submitted version and record the authorised decision." : "Inspect the submitted version; only its named authorised approver can decide." : "View the retained decision and submitted version.", href: `${base}/approvals/${request.id}`, canAct, updatedAt: request.decision?.createdAt ?? request.createdAt, scopeFingerprint: assignedHash({ ...binding, extra }) });
    }
    if (access.role === "operator") for (const proof of await visibleProofDeskRows(tx, actor, access.id, at)) {
      rows.push({ id: `proof:${proof.sourceId}`, sourceId: proof.sourceId, workspaceId: access.id, merchantName, kind: "proof", title: proof.title, status: proof.status, dueDate: proof.dueDate?.toISOString().slice(0, 10) ?? null, assignee: { id: proof.assigneeId, name: proof.assigneeName }, nextAction: proof.nextAction, href: proof.href, canAct: false, updatedAt: proof.updatedAt, scopeFingerprint: assignedHash({ ...binding, proof: proof.scopeBinding }) });
    }
  }
  return rows;
}
export function filterAssignedRows(rows: AssignedWorkRow[], filters: AssignedWorkFilters, actorId: string, at: Date) {
  const today = taskToday(at), search = filters.q.toLocaleLowerCase("en-GB");
  return rows.filter((row) => {
    const completed = assignedWorkCompleted(row);
    if (filters.merchant && row.workspaceId !== filters.merchant || filters.kind && row.kind !== filters.kind || filters.status && row.status !== filters.status || filters.assignee && row.assignee?.id !== filters.assignee) return false;
    if (filters.view === "open" && completed || filters.view === "mine" && (completed || row.assignee?.id !== actorId) || filters.view === "unassigned" && (completed || row.assignee !== null) || filters.view === "overdue" && !assignedWorkOverdue(row, today) || filters.view === "waiting" && !["waiting_on_client", "awaiting_buyer"].includes(row.status) || filters.view === "completed" && !completed) return false;
    if (filters.dueFrom && (!row.dueDate || row.dueDate < filters.dueFrom) || filters.dueTo && (!row.dueDate || row.dueDate > filters.dueTo)) return false;
    return !search || [row.title, row.merchantName, row.assignee?.name ?? "", row.nextAction].some((value) => value.toLocaleLowerCase("en-GB").includes(search));
  }).sort((a, b) => Number(assignedWorkCompleted(a)) - Number(assignedWorkCompleted(b)) || Number(assignedWorkOverdue(b, today)) - Number(assignedWorkOverdue(a, today)) || (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99") || a.merchantName.localeCompare(b.merchantName) || a.id.localeCompare(b.id));
}
export type AssignedExportBinding = { id: string; workspaceId: string; scopeFingerprint: string };
export function currentExportReadable(row: { bindings: Prisma.JsonValue; expiresAt: Date }, current: AssignedWorkRow[], at: Date) {
  if (row.expiresAt <= at || !Array.isArray(row.bindings)) return false;
  const source = new Map(current.map((item) => [item.id, item]));
  return row.bindings.every((binding) => {
    if (!binding || typeof binding !== "object" || Array.isArray(binding) || typeof binding.id !== "string" || typeof binding.workspaceId !== "string" || typeof binding.scopeFingerprint !== "string") return false;
    const item = source.get(binding.id); return item?.workspaceId === binding.workspaceId && item.scopeFingerprint === binding.scopeFingerprint;
  });
}
export function assignedExportMeta(row: { id: string; createdAt: Date; expiresAt: Date; bindings: Prisma.JsonValue }): AssignedWorkExport {
  const bindings = row.bindings as unknown as AssignedExportBinding[];
  return { id: row.id, createdAt: row.createdAt, expiresAt: row.expiresAt, rowCount: bindings.length, merchantCount: new Set(bindings.map((binding) => binding.workspaceId)).size, downloadHref: `/api/assigned-client-work/exports/${row.id}/download` };
}
function csvText(value: unknown) { let text = value === null || value === undefined ? "" : String(value); if (/^[\s\u0000-\u001f]*[=+@-]/u.test(text) || /^[\t\r\n]/u.test(text)) text = `'${text}`; return `"${text.replaceAll('"', '""')}"`; }
export function assignedWorkCsv(rows: AssignedWorkRow[]) {
  const columns = ["merchant", "workspace_id", "item_type", "item_id", "work_item", "status", "due_date", "assignee", "next_action", "record_path"];
  return "\uFEFF" + [columns, ...rows.map((row) => [row.merchantName, row.workspaceId, row.kind, row.sourceId, row.title, row.status, row.dueDate, row.assignee?.name ?? "Unassigned", row.nextAction, row.href])].map((row) => row.map(csvText).join(",")).join("\r\n") + "\r\n";
}
