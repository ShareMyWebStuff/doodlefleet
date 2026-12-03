import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { assertWorkspacePermission, getVerifiedWorkspaceActor, getWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { PRIVATE_APPROVAL_SUBJECTS } from "@/lib/workspaces/approval-policy";
import { getSupplierOrderAccessInTransaction } from "@/lib/supplier-orders/access";
import type { OperationalAlertSource } from "./policy";
import { collectAlertSources } from "./sources";

/** An alert is an index, never an additional grant to its underlying record.
 * Resolve its present record and server-owned destination on every read/send.
 * Callers must not redirect using an input or stale alert snapshot's URL. */
export async function assertAlertSourceAccess(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, input: OperationalAlertSource, at = new Date()): Promise<OperationalAlertSource> {
  const person = await getVerifiedWorkspaceActor(tx, actor), access = await getWorkspaceAccess(tx, person, workspaceId);
  const current = (await collectAlertSources(tx, workspaceId, at, { subjectType: input.subjectType, subjectId: input.subjectId }))[0];
  if (!current || current.type !== input.type) throw new WorkspaceAccessError(404, "This operational alert's source is no longer available.");
  switch (current.subjectType) {
    case "render": assertWorkspacePermission(access, "artwork:read"); break;
    case "approval": {
      const request = await tx.approvalRequest.findFirst({ where: { id: current.subjectId, workspaceId }, select: { subjectKind: true, approverId: true, authorizedById: true, authorizedAt: true } });
      if (!request) throw new WorkspaceAccessError(404, "Approval request not found.");
      if (access.role === "owner") break;
      if ((PRIVATE_APPROVAL_SUBJECTS as readonly string[]).includes(request.subjectKind)) throw new WorkspaceAccessError(403, "Use the authorised private approval workflow.");
      if (access.role === "reviewer" && (request.approverId !== person.id || request.authorizedById !== access.ownerId || request.authorizedAt === null)) throw new WorkspaceAccessError(403, "This review is not currently authorised for this account.");
      break;
    }
    case "supplier_submission":
    case "supplier_payment":
    case "etsy_dispatch":
      if (!current.shopId) throw new WorkspaceAccessError(404, "The alert has no current shop.");
      await getSupplierOrderAccessInTransaction(tx, person, workspaceId, current.shopId, at); break;
    case "readiness_hold":
    case "buyer_proof_render":
    case "etsy_sync":
    case "etsy_publish":
    case "etsy_receipt":
    case "etsy_connection":
    case "supplier_connection":
      // These existing record pages use the owner-only manage permission.
      assertWorkspacePermission(access, "manage"); break;
    default: throw new WorkspaceAccessError(404, "This operational source is not supported.");
  }
  return current;
}
