import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { WorkspaceActor } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import { requireServicePlanAccess, ServicePlanError } from "@/lib/service-plans/access";
import { transactionReportDate, transactionReportRange, type TransactionReportFilters, type TransactionReportRow } from "@/lib/transactions/report-policy";

/** The issued invoice and its immutable settlements are the only source. No
 * artificial shop or second mutable transaction posting is created. */
export async function serviceInvoiceReportRows(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, filters: TransactionReportFilters): Promise<TransactionReportRow[]> {
  if (filters.shopId || filters.orderId || filters.view !== "all") return [];
  const available = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.service_invoices') IS NOT NULL AS present`;
  if (!available[0]?.present) return []; // Genuine earlier migration fixtures.
  try { await assertHandoverConnectionOpen(tx, workspaceId); }
  catch (error) { if (error instanceof WorkspaceAccessError) return []; throw error; }
  const invoices = await tx.serviceInvoice.findMany({
    where: { workspaceId, merchantUserId: actor.id, status: "issued", ...(filters.cutoff ? { issuedAt: { lte: new Date(filters.cutoff) } } : {}), ...(filters.currency ? { currency: filters.currency } : {}) },
    include: { movements: { ...(filters.cutoff ? { where: { createdAt: { lte: new Date(filters.cutoff) } } } : {}), orderBy: [{ occurredDate: "desc" }, { id: "desc" }] } },
    orderBy: [{ issueDate: "desc" }, { id: "desc" }],
  });
  const authorised = new Map<string, boolean>();
  const rows: TransactionReportRow[] = [];
  for (const invoice of invoices) {
    if (!authorised.has(invoice.engagementId)) {
      try {
        const access = await requireServicePlanAccess(tx, actor, invoice.engagementId);
        authorised.set(invoice.engagementId, access.role === "merchant" && access.engagement.workspaceId === workspaceId && access.user.id === invoice.merchantUserId);
      } catch (error) { if (!(error instanceof ServicePlanError)) throw error; authorised.set(invoice.engagementId, false); }
    }
    if (!authorised.get(invoice.engagementId) || invoice.totalMinor === null || !invoice.issuedAt) continue;
    const base = `/work/service-invoices/${invoice.engagementId}/${invoice.id}`;
    function append(input: { id: string; category: string; at: Date; amount: number; reference: string; description: string; href: string }) {
      const date = input.at.toISOString().slice(0, 10);
      if (date < filters.startDate || date > filters.endDate || filters.category && filters.category !== input.category) return;
      // Source invoices carry calendar dates, not invented provider timestamps.
      // Use reporting-zone midnight so a BST boundary cannot move the date.
      const transactionDate = transactionReportRange(date, date).startAt;
      if (filters.cutoff && transactionDate > filters.cutoff) return;
      rows.push({ id: input.id, entryId: input.id, shopId: "", shopName: "Workspace service invoice", transactionDate, reportDate: transactionReportDate(transactionDate), group: input.category === "service_invoice_payment" ? "service_payments" : "service_charges", category: input.category, status: "confirmed", signedAmountMinor: input.amount, currency: invoice.currency, divisor: invoice.divisor, source: invoice.source === "external" ? "external_service_invoice" : "peppypress_service_invoice", reference: input.reference, orderId: null, orderReference: null, lineId: null, sku: null, exceptionReference: null, exclusionReason: null, includedInConfirmedTotal: true, entryHref: input.href, orderHref: null, description: input.description });
    }
    append({ id: `service-invoice:${invoice.id}`, category: "service_invoice_charge", at: invoice.issueDate, amount: -invoice.totalMinor, reference: invoice.reference, description: "Issued service fee; exact delivered work, rates and charge authorisations are retained on the invoice.", href: base });
    for (const movement of invoice.movements) {
      append({ id: `service-invoice-movement:${movement.id}`, category: movement.kind === "credit" ? "service_invoice_credit" : "service_invoice_payment", at: movement.occurredDate, amount: movement.kind === "credit" ? movement.amountMinor : -movement.amountMinor, reference: movement.reference, description: movement.kind === "credit" ? `Recorded credit against service invoice ${invoice.reference}.` : `Recorded settlement of service invoice ${invoice.reference}; excluded from service expense and merchant-trading totals.`, href: `${base}#movement-${movement.id}` });
    }
  }
  return rows.filter((row) => !filters.group || row.group === filters.group);
}
