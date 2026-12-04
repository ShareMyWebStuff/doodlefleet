import { calculateTransactionContribution, transactionCategorySign } from "@/lib/transactions/calculations";
import { TRANSACTION_CATEGORY_LABELS, type FinancialContributionPart, type TransactionCategory, type TransactionSourceIssue } from "@/lib/transactions/source-policy";
import { calculateBasket } from "@/lib/pricing/calculations";
import type { PricingSnapshot } from "@/lib/pricing/policy";
import { performanceMarginBps, PerformanceMetricsError, type PerformanceCurrency, type PerformanceExplanation, type PerformanceLine, type PerformanceMissing, type PerformanceOrder } from "./policy";

export function exactPerformanceSum(values: number[]) {
  const result = Number(values.reduce((total, value) => { if (!Number.isSafeInteger(value)) throw new PerformanceMetricsError("amountMinor", "Use exact currency minor units."); return total + BigInt(value); }, 0n));
  if (!Number.isSafeInteger(result)) throw new PerformanceMetricsError("amountMinor", "The performance total exceeds the supported exact integer range.");
  return result;
}
export type PerformanceApprovedLine = { line: PerformanceLine; snapshot: PricingSnapshot | null };
type OrderInput = {
  id: string; reference: string; purchaseAt: string; href: string; entriesHref: string; currency: string; divisor: number;
  approved: PerformanceApprovedLine[]; parts: FinancialContributionPart[]; issues?: TransactionSourceIssue[];
  periodContributionMinor: number; expectedLineCount: number;
};
const income = new Set<TransactionCategory>(["gross", "discount", "buyer_postage", "other_income"]);
const componentCategories: TransactionCategory[] = ["gross", "discount", "buyer_postage", "other_income", "supplier_production", "supplier_postage", "marketplace_fee", "other_cost", "refund", "reprint"];
const originalIssueCodes = new Set(["receipt_currency", "receipt_money", "receipt_quantity", "receipt_range", "receipt_gross_mismatch", "receipt_discount_mismatch", "receipt_total_mismatch", "receipt_tax_overlap", "pricing_source", "pricing_calculation"]);
/** Monetary postings have recorded timestamps; mutable source checks do not
 * all retain an observation time. A requested historical reconstruction must
 * not turn an uncertain refund into a complete margin by silently omitting it.
 * Shared report reads use their stored snapshot and never call this helper. */
export function performanceSourceIssuesAtCutoff(issues: TransactionSourceIssue[], orderId: string, cutoff: string, observedAt: string): TransactionSourceIssue[] {
  return issues.filter((issue) => issue.orderId === orderId).map((issue) => {
    if (cutoff === observedAt || originalIssueCodes.has(issue.code) || issue.blocking === false) return issue;
    return { ...issue, code: `historical_${issue.code}`, blocking: true, message: `The current source reports this issue, but its status at the requested historical cut-off cannot be established. The historical margin remains incomplete until the source history is reviewed. ${issue.message}` };
  });
}
function approvedEstimate(lines: PerformanceApprovedLine[], currency: string, divisor: number) {
  if (!lines.length || divisor !== 100 || lines.some((row) => !row.snapshot || row.line.estimateIssue || row.snapshot.inputs.currency !== currency)) return null;
  const delivery = lines.map((row) => row.snapshot!.inputs.buyerDeliveryMinor), fixed = lines.map((row) => row.snapshot!.inputs.paymentFixedMinor);
  // One order-level delivery/fixed-fee assumption is counted once. Conflicting
  // assumptions need review rather than a silently selected maximum or sum.
  if (delivery.some((value) => value === null) || fixed.some((value) => value === null) || new Set(delivery).size !== 1 || new Set(fixed).size !== 1) return null;
  try {
    const basket = calculateBasket({ currency: lines[0].snapshot!.inputs.currency, buyerDeliveryMinor: delivery[0], paymentFixedMinor: fixed[0], lines: lines.map(({ line, snapshot }) => ({ id: line.id, sku: line.sku ?? line.id, type: snapshot!.variant.type, quantity: line.quantity, pricing: snapshot!.inputs })) });
    if (!basket.complete || basket.contributionMinor === null || basket.revenueMinor === null) return null;
    const values: Record<string, number> = { gross: basket.grossItemMinor!, discount: basket.discountMinor!, buyer_postage: basket.buyerDeliveryMinor!, other_income: 0, supplier_production: basket.productionCostMinor!, supplier_postage: basket.shippingCostMinor!, marketplace_fee: basket.feesMinor!, other_cost: basket.otherCostMinor!, refund: 0, reprint: 0 };
    return { revenueMinor: basket.revenueMinor, contributionMinor: basket.contributionMinor, categories: values };
  } catch { return null; }
}
export function calculatePerformanceOrder(input: OrderInput): PerformanceOrder {
  const relevant = input.parts.filter((part) => part.currency === input.currency && part.divisor === input.divisor), contribution = calculateTransactionContribution(input.parts, input.issues), current = contribution.currencies.find((row) => row.currency === input.currency && row.divisor === input.divisor);
  const missing: PerformanceMissing[] = (current?.missing ?? []).map((row) => ({ category: row.category, lineId: row.lineId, reason: row.reason, href: input.entriesHref }));
  if (!relevant.some((part) => part.status === "confirmed" && part.category === "gross")) missing.push({ category: "gross", lineId: null, reason: "No confirmed sale income was recorded by this cut-off. The sale is excluded from margin calculations.", href: input.entriesHref });
  if (input.approved.length < input.expectedLineCount) missing.push({ category: "purchased_lines", lineId: null, reason: "Not every original purchased line was present by the source cut-off. Reconcile the retained receipt before calculating its margin.", href: input.entriesHref });
  if (input.parts.some((part) => (part.status === "confirmed" || part.required !== false) && (part.currency !== input.currency || part.divisor !== input.divisor))) missing.push({ category: "currency", lineId: null, reason: "This sale has charges or required forecasts in another currency or divisor. No conversion basis was supplied, so its margin is incomplete.", href: input.entriesHref });
  for (const issue of input.issues ?? []) if (issue.blocking !== false && (!issue.currency || issue.currency === input.currency)) missing.push({ category: issue.code, lineId: issue.lineId ?? null, reason: issue.message, href: issue.href ?? input.entriesHref });
  const complete = Boolean(current?.complete && contribution.complete && missing.length === 0), confirmed = relevant.filter((row) => row.status === "confirmed"), actualRevenueMinor = exactPerformanceSum(confirmed.filter((part) => income.has(part.category)).map((part) => part.amountMinor! * transactionCategorySign(part.category))), actualContributionMinor = current?.confirmedMinor ?? 0;
  const estimate = approvedEstimate(input.approved, input.currency, input.divisor), explanations: PerformanceExplanation[] = [];
  if (estimate) for (const category of componentCategories) {
    const actuals = confirmed.filter((part) => part.category === category), actualMinor = exactPerformanceSum(actuals.map((part) => part.amountMinor!)), estimatedMinor = estimate.categories[category], difference = (actualMinor - estimatedMinor) * transactionCategorySign(category);
    if (difference !== 0) explanations.push({ category, label: TRANSACTION_CATEGORY_LABELS[category], estimatedMinor, actualMinor, contributionDifferenceMinor: difference, entryHrefs: [...new Set(actuals.map((part) => input.entriesHref.split("/orders/")[0] + `/transactions/${part.entryId}`))] });
  }
  const varianceMinor = complete && estimate ? actualContributionMinor - estimate.contributionMinor : null, explained = exactPerformanceSum(explanations.map((row) => row.contributionDifferenceMinor));
  return {
    id: input.id, reference: input.reference, purchaseAt: input.purchaseAt, href: input.href, entriesHref: input.entriesHref, currency: input.currency, divisor: input.divisor,
    lines: input.approved.map((row) => row.line), complete, missing, includedInMargin: complete,
    periodContributionMinor: input.periodContributionMinor, actualRevenueMinor, actualContributionMinor, actualMarginBps: complete ? performanceMarginBps(actualContributionMinor, actualRevenueMinor) : null,
    estimatedRevenueMinor: estimate?.revenueMinor ?? null, estimatedContributionMinor: estimate?.contributionMinor ?? null, estimatedMarginBps: estimate ? performanceMarginBps(estimate.contributionMinor, estimate.revenueMinor) : null,
    varianceMinor, explanations, unexplainedVarianceMinor: varianceMinor === null ? null : varianceMinor - explained,
  };
}
export function calculatePerformanceCurrencies(orders: PerformanceOrder[], period: { currency: string; divisor: number; confirmedMinor: number }[]): PerformanceCurrency[] {
  const identities = new Map([...period.map((row) => [JSON.stringify([row.currency, row.divisor]), { currency: row.currency, divisor: row.divisor }]), ...orders.map((row) => [JSON.stringify([row.currency, row.divisor]), { currency: row.currency, divisor: row.divisor }])] as [string, { currency: string; divisor: number }][]);
  return [...identities.values()].map(({ currency, divisor }) => {
    const cohort = orders.filter((order) => order.currency === currency && order.divisor === divisor), costed = cohort.filter((order) => order.includedInMargin), comparable = costed.filter((order) => order.estimatedContributionMinor !== null && order.estimatedRevenueMinor !== null), sum = (selected: PerformanceOrder[], pick: (order: PerformanceOrder) => number) => exactPerformanceSum(selected.map(pick));
    const confirmedContributionMinor = period.find((row) => row.currency === currency && row.divisor === divisor)?.confirmedMinor ?? 0, marginRevenueMinor = sum(costed, (row) => row.actualRevenueMinor), marginContributionMinor = sum(costed, (row) => row.actualContributionMinor), estimatedRevenueMinor = sum(comparable, (row) => row.estimatedRevenueMinor!), estimatedContributionMinor = sum(comparable, (row) => row.estimatedContributionMinor!), comparableActualContributionMinor = sum(comparable, (row) => row.actualContributionMinor), explainedVarianceMinor = sum(comparable, (row) => exactPerformanceSum(row.explanations.map((value) => value.contributionDifferenceMinor))), varianceMinor = comparableActualContributionMinor - estimatedContributionMinor;
    const comparableActualRevenueMinor = sum(comparable, (row) => row.actualRevenueMinor);
    return { currency, divisor, confirmedContributionMinor, complete: cohort.every((row) => row.complete), orderCount: cohort.length, costedOrderCount: costed.length, uncostedOrderCount: cohort.length - costed.length, marginRevenueMinor, marginContributionMinor, actualMarginBps: costed.length ? performanceMarginBps(marginContributionMinor, marginRevenueMinor) : null, estimatedRevenueMinor, estimatedContributionMinor, estimatedMarginBps: comparable.length ? performanceMarginBps(estimatedContributionMinor, estimatedRevenueMinor) : null, comparableOrderCount: comparable.length, comparableActualContributionMinor, comparableActualRevenueMinor, comparableActualMarginBps: comparable.length ? performanceMarginBps(comparableActualContributionMinor, comparableActualRevenueMinor) : null, varianceMinor, explainedVarianceMinor, unexplainedVarianceMinor: varianceMinor - explainedVarianceMinor, periodAdjustmentsMinor: confirmedContributionMinor - sum(cohort, (row) => row.periodContributionMinor) };
  }).sort((left, right) => left.currency.localeCompare(right.currency) || left.divisor - right.divisor);
}
