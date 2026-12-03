import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { requireServicePlanAccess, type PlanAccess, type ServicePlanActor } from "@/lib/service-plans/access";
import { lockWorkspace } from "@/lib/workspaces/access";
import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import { ServiceInvoiceError, type InvoiceContext } from "./policy";

export function invoiceContext(access: PlanAccess): InvoiceContext {
  const engagement = access.engagement;
  if (!engagement.workspace || !engagement.merchantUserId) throw new ServiceInvoiceError("engagement", "The named merchant must redeem the engagement invitation and link their authorised workspace before invoicing.", 409);
  return { engagementId: engagement.id, workspaceId: engagement.workspace.id, workspaceName: engagement.workspace.name, merchantId: engagement.merchantUserId, merchantName: engagement.proposal.merchantOwnerName, representativeName: access.representative?.name ?? null, role: access.role };
}
export function requireInvoiceCoordinator(access: PlanAccess) { if (access.role !== "representative") throw new ServiceInvoiceError("permission", "Only the currently assigned service coordinator can prepare or issue invoices and record payments or credits.", 403); }
export async function withInvoiceAccess<T>(database: PrismaClient, actor: ServicePlanActor, engagementId: string, work: (tx: Prisma.TransactionClient, access: PlanAccess) => Promise<T>) {
  return database.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM service_engagements WHERE id=${engagementId} FOR UPDATE`;
    let access = await requireServicePlanAccess(tx, actor, engagementId);
    const context = invoiceContext(access);
    await lockWorkspace(tx, context.workspaceId);
    access = await requireServicePlanAccess(tx, actor, engagementId);
    await assertHandoverConnectionOpen(tx, context.workspaceId);
    await tx.$executeRaw`SELECT set_config('TimeZone','UTC',true)`;
    return work(tx, access);
  }, { timeout: 30_000 });
}
