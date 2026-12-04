import { transactionReportDate, transactionReportRange, type TransactionReportRange, type TransactionReportRow, type TransactionReportTotal } from "@/lib/transactions/report-policy";

export type PerformanceMetricsInput = { shopId: string; month: string; currency?: string; cutoff: Date };
export type PerformanceMissing = { category: string; lineId: string | null; reason: string; href: string };
export type PerformanceExplanation = { category: string; label: string; estimatedMinor: number; actualMinor: number; contributionDifferenceMinor: number; entryHrefs: string[] };
export type PerformanceLine = { id: string; sku: string | null; quantity: number; pricingVersionId: string | null; pricingVersion: number | null; pricingHref: string | null; estimateIssue: string | null };
export type PerformanceOrder = {
  id: string; reference: string; purchaseAt: string; href: string; entriesHref: string; currency: string; divisor: number;
  lines: PerformanceLine[]; complete: boolean; missing: PerformanceMissing[]; includedInMargin: boolean;
  periodContributionMinor: number; actualRevenueMinor: number; actualContributionMinor: number; actualMarginBps: number | null;
  estimatedRevenueMinor: number | null; estimatedContributionMinor: number | null; estimatedMarginBps: number | null;
  varianceMinor: number | null; explanations: PerformanceExplanation[]; unexplainedVarianceMinor: number | null;
};
export type PerformanceCurrency = {
  currency: string; divisor: number; confirmedContributionMinor: number; complete: boolean; orderCount: number;
  costedOrderCount: number; uncostedOrderCount: number; marginRevenueMinor: number; marginContributionMinor: number; actualMarginBps: number | null;
  estimatedRevenueMinor: number; estimatedContributionMinor: number; estimatedMarginBps: number | null;
  comparableOrderCount: number; comparableActualContributionMinor: number; comparableActualRevenueMinor: number; comparableActualMarginBps: number | null; varianceMinor: number;
  explainedVarianceMinor: number; unexplainedVarianceMinor: number; periodAdjustmentsMinor: number;
};
export type PerformanceException = { id: string; code: string; reference: string; reason: string; href: string; orderId: string | null; lineId: string | null; currency: string | null };
export type PerformanceMetrics = {
  workspaceId: string; shop: { id: string; name: string }; month: string; range: TransactionReportRange;
  cutoff: string; generatedAt: string; orderCount: number; currencies: PerformanceCurrency[]; orders: PerformanceOrder[];
  uncostedSales: PerformanceOrder[]; exceptions: PerformanceException[];
  reconciliation: { href: string; rows: TransactionReportRow[]; totals: TransactionReportTotal[] };
  scopeNotes: string[];
};
export class PerformanceMetricsError extends Error {
  readonly status = 400;
  constructor(readonly field: string, message: string) { super(message); this.name = "PerformanceMetricsError"; }
}
export function performanceMonth(value: unknown, at = new Date()) {
  const month = value === undefined || value === "" ? transactionReportDate(at).slice(0, 7) : value;
  if (typeof month !== "string" || !/^[1-9][0-9]{3}-(?:0[1-9]|1[0-2])$/u.test(month) || month.startsWith("9999")) throw new PerformanceMetricsError("month", "Choose a supported reporting month in YYYY-MM format.");
  return month;
}
export function performanceMonthRange(month: string): TransactionReportRange {
  const value = performanceMonth(month), end = new Date(`${value}-01T00:00:00.000Z`);
  end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0);
  return transactionReportRange(`${value}-01`, end.toISOString().slice(0, 10));
}
/** Integer basis points; a zero/negative revenue does not define a margin. */
export function performanceMarginBps(contributionMinor: number, revenueMinor: number): number | null {
  if (!Number.isSafeInteger(contributionMinor) || !Number.isSafeInteger(revenueMinor)) throw new PerformanceMetricsError("amountMinor", "Use exact currency minor units for performance figures.");
  if (revenueMinor <= 0) return null;
  const numerator = BigInt(contributionMinor) * 10_000n, denominator = BigInt(revenueMinor), sign = numerator < 0n ? -1n : 1n;
  const result = Number(sign * ((numerator * sign + denominator / 2n) / denominator));
  if (!Number.isSafeInteger(result)) throw new PerformanceMetricsError("margin", "The margin exceeds the supported exact integer range.");
  return result;
}
