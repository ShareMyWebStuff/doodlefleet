import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { EtsyReceipt, EtsyReceiptTransaction } from "@/lib/etsy/receipt-provider";
import { refundDivisor } from "@/lib/order-refunds/policy";
import { calcPricingLine } from "@/lib/pricing/calculations";
import { pricingHash, type PricingSnapshot } from "@/lib/pricing/policy";
import { getTransactionAccess } from "@/lib/transactions/access";
import { transactionContributionParts, transactionEntryInclude, transactionMutationSource, type TransactionEntryRow } from "@/lib/transactions/data";
import { readTransactionReport, transactionEntryAsOf } from "@/lib/transactions/report-service";
import { synchronizeTransactionSourcesInTransaction } from "@/lib/transactions/service";
import type { TransactionSourceIssue } from "@/lib/transactions/source-policy";
import { WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { calculatePerformanceCurrencies, calculatePerformanceOrder, exactPerformanceSum, performanceSourceIssuesAtCutoff, type PerformanceApprovedLine } from "./calculations";
import { performanceMonth, performanceMonthRange, PerformanceMetricsError, type PerformanceException, type PerformanceMetrics, type PerformanceMetricsInput } from "./policy";

function fields(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function asOfContributionRows(rows: TransactionEntryRow[], cutoff: string) {
  return rows.map((row) => {
    const projected = transactionEntryAsOf(row, cutoff);
    // A later replacement revision cannot remove an earlier recorded forecast
    // from a historical cut-off. The existing calculator selects its latest
    // recorded forecast for each exact component key without counting both.
    return projected.replacementRevision ? { ...projected, replacementRevision: { ...projected.replacementRevision, replacement: { ...projected.replacementRevision.replacement, currentRevision: projected.replacementRevision.number } } } : projected;
  });
}
export async function readPerformanceMetrics(tx: Prisma.TransactionClient, actor: WorkspaceActor, workspaceId: string, input: PerformanceMetricsInput, at: Date): Promise<PerformanceMetrics> {
  const month = performanceMonth(input.month), range = performanceMonthRange(month), cut = new Date(input.cutoff), currency = input.currency ?? "";
  if (!Number.isFinite(cut.getTime()) || cut > at) throw new PerformanceMetricsError("cutoff", "Use a source cut-off no later than the server time.");
  if (currency && !/^[A-Z]{3}$/u.test(currency)) throw new PerformanceMetricsError("currency", "Choose a three-letter currency, or all currencies.");
  const cutoff = cut.toISOString(), scope = await getTransactionAccess(tx, actor, workspaceId, input.shopId, at);
  await transactionMutationSource(tx, workspaceId, scope.actor.id, at);
  const filters = { shopId: input.shopId, currency, category: "", orderId: "", page: 1, view: "all" as const, group: "merchant_trading" as const, startDate: range.startDate, endDate: range.endDate, cutoff };
  // Source materialization uses the real server recording time, never a past
  // chosen cut-off. Late facts cannot be backdated into an earlier report.
  const period = await readTransactionReport(tx, actor, workspaceId, filters, at, synchronizeTransactionSourcesInTransaction, true);
  const receipts = await tx.etsyOrderReceipt.findMany({ where: { workspaceId, shopId: input.shopId, purchaseAt: { gte: new Date(range.startAt), lt: new Date(range.endAtExclusive), lte: cut }, createdAt: { lte: cut } }, include: { transactions: { where: { createdAt: { lte: cut } }, orderBy: [{ transactionId: "asc" }, { id: "asc" }] } }, orderBy: [{ purchaseAt: "desc" }, { id: "asc" }] });
  const orderIds = receipts.map((receipt) => receipt.orderId), rows = orderIds.length ? await tx.transactionEntry.findMany({ where: { workspaceId, shopId: input.shopId, createdAt: { lte: cut }, occurredAt: { lte: cut }, OR: [{ boundOrderId: { in: orderIds } }, { allocations: { some: { createdAt: { lte: cut }, parts: { some: { orderId: { in: orderIds } } } } } }] }, include: transactionEntryInclude, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] }) : [];
  const projected = asOfContributionRows(rows, cutoff), orders: PerformanceMetrics["orders"] = [], exceptions = new Map<string, PerformanceException>();
  const addException = (row: PerformanceException) => exceptions.set(row.id, row);
  for (const row of period.rows) if (row.exceptionReference) addException({ id: `posting:${row.entryId}`, code: row.status === "estimate" ? "unknown_estimate" : "unallocated_charge", reference: row.reference, reason: row.exclusionReason ?? "Reconcile this retained financial source.", href: row.entryHref, orderId: row.orderId, lineId: row.lineId, currency: row.currency });
  for (const receipt of receipts) {
    const original = receipt.originalSnapshot as unknown as EtsyReceipt, money = original.totals?.grandTotal ?? original.transactions?.find((line) => line.price)?.price;
    let receiptCurrency = money?.currency ?? "Unknown", divisor = 100;
    try { divisor = refundDivisor(receiptCurrency); } catch { receiptCurrency = "Unknown"; }
    if (currency && receiptCurrency !== currency) continue;
    const entriesHref = `/workspaces/${workspaceId}/orders/${receipt.orderId}/transactions`, href = `/workspaces/${workspaceId}/orders/${receipt.orderId}`, approved: PerformanceApprovedLine[] = [], issues: TransactionSourceIssue[] = [];
    if (receiptCurrency === "Unknown") issues.push({ code: "receipt_currency", reference: receipt.receiptId, message: "The saved sale has no supported exact currency. Reconcile its receipt before calculating a margin.", orderId: receipt.orderId, href: entriesHref });
    for (const line of receipt.transactions) {
      const purchased = line.originalSnapshot as unknown as EtsyReceiptTransaction, quantity = purchased.quantity;
      let estimateIssue: string | null = null, snapshot: PricingSnapshot | null = null, versionId: string | null = null, number: number | null = null, pricingHref: string | null = null;
      const captured = projected.find((entry) => entry.boundOrderId === receipt.orderId && entry.boundLineId === line.id && typeof fields(entry.sourceSnapshot).pricingVersionId === "string"), savedId = captured ? String(fields(captured.sourceSnapshot).pricingVersionId) : null;
      const market = original.countryIso ?? receipt.countryIso;
      const version = savedId ? await tx.pricingVersion.findFirst({ where: { id: savedId, workspaceId, createdAt: { lte: cut } } }) : line.variantId && market ? await tx.pricingVersion.findFirst({ where: { workspaceId, effectiveAt: { lte: receipt.purchaseAt }, createdAt: { lte: cut }, profile: { variantId: line.variantId, market } }, orderBy: [{ effectiveAt: "desc" }, { id: "desc" }] }) : null;
      if (!version) estimateIssue = "No exact approved price estimate was available for this SKU, market and purchase time by the source cut-off.";
      else {
        versionId = version.id; number = version.number; pricingHref = `/workspaces/${workspaceId}/pricing/${version.profileId}/versions/${version.number}`;
        const value = version.snapshot as unknown as PricingSnapshot;
        try {
          const calculation = calcPricingLine(value.inputs, { sku: value.variant.sku, type: value.variant.type });
          if (pricingHash(value) !== version.snapshotHash || !calculation.complete || pricingHash(calculation) !== pricingHash(value.calculation)) throw new Error();
          if (version.effectiveAt > receipt.purchaseAt || version.createdAt > receipt.purchaseAt) estimateIssue = "The retained price version was not approved and effective when this purchase was made.";
          else if (value.inputs.currency !== receiptCurrency || divisor !== 100) estimateIssue = "The approved estimate uses a different currency or unsupported conversion basis.";
          else { snapshot = value; versionId = version.id; number = version.number; pricingHref = `/workspaces/${workspaceId}/pricing/${version.profileId}/versions/${version.number}`; }
        } catch { estimateIssue = "The retained approved estimate failed its integrity or calculation check. Resolve its exact price version."; }
      }
      if (!Number.isSafeInteger(quantity) || quantity < 1) { estimateIssue = "The original purchased quantity is missing or invalid."; issues.push({ code: "receipt_quantity", reference: line.transactionId, message: estimateIssue, orderId: receipt.orderId, lineId: line.id, href: entriesHref }); }
      approved.push({ line: { id: line.id, sku: purchased.sku ?? line.sku, quantity: Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1, pricingVersionId: versionId, pricingVersion: number, pricingHref, estimateIssue }, snapshot });
    }
    issues.push(...performanceSourceIssuesAtCutoff(period.sourceIssues, receipt.orderId, cutoff, at.toISOString()));
    for (const entry of projected) if (entry.boundOrderId === receipt.orderId && entry.category === "supplier_charge" && entry.currentAllocation === 0) issues.push({ code: "unallocated_breakdown", reference: entry.reference, message: "The supplier's combined charge has not been allocated to its production/postage components. Its amount is excluded until reconciled.", orderId: receipt.orderId, currency: entry.currency, href: `/workspaces/${workspaceId}/transactions/${entry.id}` });
    const order = calculatePerformanceOrder({ id: receipt.orderId, reference: receipt.receiptId, purchaseAt: receipt.purchaseAt.toISOString(), href, entriesHref, currency: receiptCurrency, divisor, approved, parts: transactionContributionParts(projected, receipt.orderId), issues, expectedLineCount: original.transactions?.length ?? receipt.transactions.length, periodContributionMinor: exactPerformanceSum(period.rows.filter((row) => row.orderId === receipt.orderId && row.currency === receiptCurrency && row.divisor === divisor && row.includedInConfirmedTotal).map((row) => row.signedAmountMinor ?? 0)) });
    orders.push(order);
    for (const [index, missing] of order.missing.entries()) addException({ id: `order:${order.id}:${missing.category}:${missing.lineId ?? "order"}:${index}`, code: "uncosted_sale", reference: order.reference, reason: missing.reason, href: missing.href, orderId: order.id, lineId: missing.lineId, currency: order.currency });
    for (const line of order.lines) if (line.estimateIssue) addException({ id: `estimate:${line.id}`, code: "approved_estimate_missing", reference: line.sku ?? line.id, reason: line.estimateIssue, href: order.entriesHref, orderId: order.id, lineId: line.id, currency: order.currency });
    if (order.complete && order.estimatedContributionMinor === null && order.lines.every((line) => !line.estimateIssue)) addException({ id: `estimate:${order.id}`, code: "approved_estimate_ambiguous", reference: order.reference, reason: "Approved line assumptions disagree about the shared delivery or fixed order fee. Reconcile that allocation before comparing margins; no order-level fee was counted twice.", href: order.entriesHref, orderId: order.id, lineId: null, currency: order.currency });
    if (order.unexplainedVarianceMinor) addException({ id: `variance:${order.id}`, code: "unexplained_variance", reference: order.reference, reason: "The contribution change is not fully explained by the retained component amounts. Review this order's financial entries.", href: order.entriesHref, orderId: order.id, lineId: null, currency: order.currency });
  }
  const currencies = calculatePerformanceCurrencies(orders, period.totals.filter((row) => row.group === "merchant_trading"));
  for (const row of currencies) if (period.rows.some((entry) => entry.currency === row.currency && entry.divisor === row.divisor && entry.exceptionReference)) row.complete = false;
  const reconciliationParams = new URLSearchParams({ shopId: input.shopId, startDate: range.startDate, endDate: range.endDate, group: "merchant_trading", cutoff, ...(currency ? { currency } : {}) });
  if (scope.shop.id !== input.shopId) throw new WorkspaceAccessError(403, "The selected financial scope changed.");
  return { workspaceId, shop: scope.shop, month, range, cutoff, generatedAt: at.toISOString(), orderCount: orders.length, currencies, orders, uncostedSales: orders.filter((order) => !order.complete), exceptions: [...exceptions.values()].sort((left, right) => left.reference.localeCompare(right.reference) || left.id.localeCompare(right.id)), reconciliation: { href: `/workspaces/${workspaceId}/transactions/report?${reconciliationParams}`, rows: period.rows, totals: period.totals }, scopeNotes: [
    "The reporting month and reconciliation subtotal use each entry's transaction date in Europe/London. Only entries recorded by the inclusive source cut-off and allocations known by that time are included.",
    "Order count covers retained purchases in this month. Margin and estimate comparisons use those purchases' known lifetime order entries through the cut-off, including charges dated outside the month. Period adjustments for other purchases are shown separately.",
    "Uncosted sales remain in the known period postings but are excluded from margin. A missing required charge is never zero. Margin revenue is gross less discounts plus buyer-paid postage and other buyer income; tax is pass-through, while refunds and reprints reduce contribution.",
    "Approved purchase-time price assumptions are compared only when the complete sale has an exact retained approved source. No exchange rates, shared supplier delivery groups, search data or unrecorded amounts are inferred.",
    "For a requested past cut-off, a current blocking source issue without a proven historical observation time keeps the reconstructed margin incomplete. Shared versions retain the source checks captured when they were prepared.",
  ] };
}
