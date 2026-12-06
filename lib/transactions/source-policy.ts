import type { Prisma } from "@/generated/prisma/client";

export const TRANSACTION_CATEGORIES = ["gross", "discount", "buyer_postage", "other_income", "tax", "marketplace_fee", "supplier_production", "supplier_postage", "other_cost", "refund", "reprint", "supplier_charge", "payout_in", "payout_out", "peppypress_service_charge"] as const;
export type TransactionCategory = typeof TRANSACTION_CATEGORIES[number];
export const LEDGER_ONLY_TRANSACTION_CATEGORIES = ["payout_in", "payout_out", "peppypress_service_charge"] as const;
export function isLedgerOnlyTransactionCategory(category: string) { return (LEDGER_ONLY_TRANSACTION_CATEGORIES as readonly string[]).includes(category); }
export const TRANSACTION_CATEGORY_LABELS: Record<TransactionCategory, string> = {
  gross: "Gross item sales", discount: "Discounts", buyer_postage: "Buyer-paid postage", other_income: "Other buyer income", tax: "Tax collected (pass-through)", marketplace_fee: "Marketplace fees", supplier_production: "Supplier production", supplier_postage: "Postage paid to supplier", other_cost: "Other costs", refund: "Buyer refunds", reprint: "Reprint costs", supplier_charge: "Combined supplier charge", payout_in: "Payout received", payout_out: "Payout returned", peppypress_service_charge: "DoodleFleet service charge",
};
/** Keep persisted source identifiers stable while displaying the current brand. */
export function transactionSourceLabel(source: string) {
  return source.replaceAll("_", " ").replace(/\bpeppypress\b/gi, "DoodleFleet");
}
export type TransactionSourceIssue = { code: string; message: string; reference: string; orderId?: string; lineId?: string; href?: string; currency?: string; blocking?: boolean };
export type TransactionSourceInput = {
  source: string; reference: string; category: TransactionCategory; status: "estimate" | "confirmed";
  amountMinor: number | null; currency: string; divisor: number; occurredAt: Date; description: string; evidence: string;
  orderId?: string; lineId?: string; componentKey: string; sourceSnapshot?: Prisma.InputJsonValue;
  lockedOrder?: boolean; replacementRevisionId?: string; required?: boolean;
};
/** Only current allocation parts reach the arithmetic. A parent charge is never
 * passed alongside its own breakdown; allocations attribute the one entry. */
export type FinancialContributionPart = {
  entryId: string; category: TransactionCategory; status: "estimate" | "confirmed"; amountMinor: number | null;
  currency: string; divisor: number; occurredAt: Date | string; orderId: string; lineId: string | null;
  source: string; reference: string; description: string; componentKey?: string; required?: boolean; active?: boolean;
};
export type ContributionMissing = { category: TransactionCategory; lineId: string | null; componentKey: string; reference: string; reason: string };
export type ContributionComparison = { category: TransactionCategory; lineId: string | null; componentKey: string; estimateMinor: number | null; actualMinor: number; differenceMinor: number | null };
export type CurrencyContribution = {
  currency: string; divisor: number; confirmedMinor: number; provisionalMinor: number | null; complete: boolean;
  missing: ContributionMissing[]; categories: { category: TransactionCategory; confirmedMinor: number; estimateMinor: number | null; effectiveMinor: number | null; differenceMinor: number | null }[];
  comparisons: ContributionComparison[]; taxMinor: number; entryCount: number;
};
export type TransactionContribution = { currencies: CurrencyContribution[]; complete: boolean };
