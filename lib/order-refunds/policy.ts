import "server-only";
import type { EtsyReceiptMoney, EtsyReceiptRefund } from "@/lib/etsy/receipt-provider";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { listingEditorFields, listingEditorHash, listingEditorUuid } from "@/lib/listings/policy";

export const REFUND_APPROVAL_SUBJECT = "order_refund";
export const REFUND_MAX_MINOR = 2_000_000_000;
const supportedCurrencies = new Set(Intl.supportedValuesOf("currency"));
export const REFUND_CAPABILITY_SOURCES = [
  "https://printshrimp.com/blogs/ai-agents/api-reference",
  "https://developers.etsy.com/documentation/tutorials/payments/",
  "https://developers.etsy.com/documentation/reference/#operation/getShopReceipt",
  "https://www.etsy.com/openapi/generated/oas/3.0.0.json",
] as const;

export class OrderRefundError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400) { super(status, message); this.name = "OrderRefundError"; }
}
export const refundHash = listingEditorHash;
export function refundFields(value: unknown, allowed: readonly string[]) {
  try { return listingEditorFields(value, allowed); } catch { throw new OrderRefundError("form", "Provide only supported refund fields."); }
}
export function refundUuid(value: unknown, field: string) {
  try { return listingEditorUuid(value, field); } catch { throw new OrderRefundError(field, `Choose a valid ${field}.`); }
}
export function refundText(value: unknown, field: string, maximum = 4000) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) throw new OrderRefundError(field, `Provide ${field}, up to ${maximum} characters.`);
  return value.trim();
}
export function refundInteger(value: unknown, field: string, allowZero = false) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < (allowZero ? 0 : 1) || value > REFUND_MAX_MINOR) throw new OrderRefundError(field, "Use a positive whole-number amount or quantity in the stated units.");
  return value;
}
export function refundTime(value: unknown, field: string) {
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(value) ? new Date(value) : new Date(NaN);
  if (!Number.isFinite(date.getTime())) throw new OrderRefundError(field, "Use an actual UTC timestamp.");
  return date;
}
export function refundCurrency(value: unknown) {
  if (typeof value !== "string" || !/^[A-Z]{3}$/u.test(value) || !supportedCurrencies.has(value)) throw new OrderRefundError("currency", "Use the receipt's supported ISO currency; unsupported currencies need manual reconciliation.");
  return value;
}
/** Currency minor units come from the runtime's ISO currency data, never a float calculation. */
export function refundDivisor(currency: string) {
  refundCurrency(currency);
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  if (digits === undefined || digits > 4) throw new OrderRefundError("currency", "This receipt currency needs manual monetary reconciliation.", 409);
  return 10 ** digits;
}
/** Exact rational conversion. Sub-minor amounts and mismatched currencies fail closed. */
export function refundMoneyMinor(value: EtsyReceiptMoney | null | undefined, currency?: string, divisor?: number) {
  if (!value || typeof value.amount !== "string" || !/^-?\d{1,19}$/u.test(value.amount) || !Number.isSafeInteger(value.divisor) || value.divisor < 1) throw new OrderRefundError("balance", "The original paid amount is missing or invalid; reconcile the receipt before refunding.", 409);
  const code = refundCurrency(value.currency), units = divisor ?? refundDivisor(code);
  if (currency && code !== currency) throw new OrderRefundError("currency", "The receipt and refund currencies differ.", 409);
  const numerator = BigInt(value.amount) * BigInt(units), denominator = BigInt(value.divisor);
  if (numerator < 0n || numerator % denominator !== 0n || numerator / denominator > BigInt(REFUND_MAX_MINOR)) throw new OrderRefundError("balance", "The receipt amount cannot be represented exactly in supported currency minor units.", 409);
  return { amountMinor: Number(numerator / denominator), currency: code, divisor: units };
}

/** A receipt refund has no documented stable refund ID. This is an immutable multiset snapshot, not an invented provider event identifier. */
export function refundObservation(refunds: readonly EtsyReceiptRefund[], currency: string, divisor: number) {
  const entries = refunds.map((entry) => ({
    amount: entry.amount,
    createdTimestamp: entry.createdTimestamp,
    status: entry.status,
  })).sort((a, b) => refundHash(a).localeCompare(refundHash(b)));
  let totalMinor = 0;
  for (const entry of entries) {
    totalMinor += refundMoneyMinor(entry.amount, currency, divisor).amountMinor;
    if (!Number.isSafeInteger(totalMinor) || totalMinor > REFUND_MAX_MINOR) throw new OrderRefundError("balance", "The external refund total exceeds the supported range.", 409);
  }
  // Unknown/pending provider statuses are deliberately not treated as proof of success.
  // Every observed amount consumes a conservative hold until the owner reconciles it.
  return { entries, totalMinor, sourceFingerprint: refundHash({ currency, divisor, entries }) };
}

export type RefundSnapshot = {
  refundId: string; revision: number; orderId: string; shopId: string; receiptId: string;
  externalShopId: string; caseId: string | null; paidMinor: number; amountMinor: number;
  currency: string; divisor: number; lines: { lineId: string; transactionId: string; sku: string | null; quantity: number; purchasedQuantity: number }[];
  reason: string; approvalDoesNotMoveMoney: true;
  externalRecordOnly?: true;
};
export type RefundBalance = {
  paidMinor: number | null; refundedMinor: number; reservedMinor: number;
  externalUnmatchedMinor: number; remainingMinor: number | null; availableMinor: number | null;
  currency: string | null; divisor: number | null; blockers: string[];
};
export function refundBalance(input: {
  paidMinor: number | null; currency: string | null; divisor: number | null;
  confirmed: number[]; reservations: number[]; observedMinor: number; matchedMinor: number;
  issues?: string[];
}): RefundBalance {
  const refundedMinor = input.confirmed.reduce((sum, value) => sum + value, 0), reservedMinor = input.reservations.reduce((sum, value) => sum + value, 0), externalUnmatchedMinor = Math.max(0, input.observedMinor - input.matchedMinor), blockers = [...(input.issues ?? [])];
  if (externalUnmatchedMinor) blockers.push("An external Etsy refund amount is not yet reconciled to exact recorded references. The owner must resolve it before authorising another refund.");
  const remainingMinor = input.paidMinor === null ? null : Math.max(0, input.paidMinor - refundedMinor - externalUnmatchedMinor), availableMinor = remainingMinor === null ? null : Math.max(0, remainingMinor - reservedMinor);
  if (input.paidMinor !== null && refundedMinor + reservedMinor + externalUnmatchedMinor > input.paidMinor) blockers.push("Confirmed, reserved or unresolved external refunds exceed the original paid amount. Reconcile this order; no additional refund may proceed.");
  return { paidMinor: input.paidMinor, refundedMinor, reservedMinor, externalUnmatchedMinor, remainingMinor, availableMinor, currency: input.currency, divisor: input.divisor, blockers };
}
