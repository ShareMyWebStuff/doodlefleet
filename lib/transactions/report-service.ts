import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { accessibleTransactionShops } from "./access";
import { transactionEntryInclude, transactionEntryRecord } from "./data";
import type { TransactionSourceIssue } from "./source-policy";
import { buildTransactionReportRows, calculateTransactionReportTotals, transactionReportRange, type TransactionReport, type TransactionReportFilters } from "./report-policy";
import { serviceInvoiceReportRows } from "@/lib/service-invoices/ledger";

/** Resolve allocation knowledge as it stood at the selected source cut-off.
 * An allocation recorded later cannot rewrite an earlier report or export. */
export function transactionEntryAsOf<T extends { currentAllocation: number; allocations: { number: number; createdAt: Date }[] }>(row: T, cutoff?: string): T {
  if (!cutoff) return row;
  const allocations = row.allocations.filter((allocation) => allocation.createdAt.toISOString() <= cutoff).sort((left, right) => right.number - left.number);
  return { ...row, allocations, currentAllocation: allocations[0]?.number ?? 0 } as T;
}
type Synchronize = (tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, shopIds: string[], at: Date, orderId?: string) => Promise<TransactionSourceIssue[]>;
/** The page and CSV use this exact projection. Pagination applies only after
 * all matching rows have contributed to their separate currency subtotals. */
export async function readTransactionReport(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, filters: TransactionReportFilters, at: Date, synchronize: Synchronize, allRows = false): Promise<TransactionReport> {
  const scope = await accessibleTransactionShops(tx, actor, workspaceId, at);
  const selected = filters.shopId ? scope.shops.filter((shop) => shop.id === filters.shopId) : scope.shops;
  if (filters.shopId && !selected.length) throw new WorkspaceAccessError(403, "This shop's financial records are unavailable.");
  const shopIds = selected.map((shop) => shop.id);
  if (filters.orderId && !await tx.order.findFirst({ where: { id: filters.orderId, workspaceId, shopId: { in: shopIds } }, select: { id: true } })) throw new WorkspaceAccessError(404, "Order not found in the authorised financial scope.");
  const collected = await synchronize(tx, actor, workspaceId, shopIds, at, filters.orderId || undefined);
  const range = transactionReportRange(filters.startDate, filters.endDate);
  const entries = await tx.transactionEntry.findMany({ where: { workspaceId, shopId: { in: shopIds }, occurredAt: { gte: new Date(range.startAt), lt: new Date(range.endAtExclusive), ...(filters.cutoff ? { lte: new Date(filters.cutoff) } : {}) }, ...(filters.cutoff ? { createdAt: { lte: new Date(filters.cutoff) } } : {}), ...(filters.currency ? { currency: filters.currency } : {}) }, include: transactionEntryInclude, orderBy: [{ occurredAt: "desc" }, { id: "desc" }] });
  const records = entries.map((entry) => transactionEntryRecord(transactionEntryAsOf(entry, filters.cutoff))), orderIds = [...new Set(records.flatMap((entry) => [...entry.parts.map((part) => part.orderId), ...(entry.boundOrderId ? [entry.boundOrderId] : [])]))];
  const orders = await tx.order.findMany({ where: { workspaceId, shopId: { in: shopIds }, id: { in: orderIds } }, select: { id: true, reference: true, etsyReceipt: { select: { receiptId: true, transactions: { select: { id: true, sku: true } } } } } });
  const tradingRows = buildTransactionReportRows(records, orders.map((order) => ({ id: order.id, reference: order.reference, receiptId: order.etsyReceipt?.receiptId ?? null, lines: order.etsyReceipt?.transactions ?? [] })), filters);
  const rows = [...tradingRows, ...await serviceInvoiceReportRows(tx, actor, workspaceId, filters)].sort((left, right) => right.transactionDate.localeCompare(left.transactionDate) || right.id.localeCompare(left.id)), pageSize = 100;
  return { access: scope.access, filters, range, shops: scope.shops, totalRows: rows.length, pageSize, rows: allRows ? rows : rows.slice((filters.page - 1) * pageSize, filters.page * pageSize), totals: calculateTransactionReportTotals(rows), sourceIssues: collected.filter((issue) => (!filters.currency || !issue.currency || issue.currency === filters.currency) && (!filters.orderId || issue.orderId === filters.orderId)), sourceIssuesScope: "Current saved-source checks for the selected shops and currency; these are reconciliation exceptions, not dated postings or amounts included in the period totals." };
}
