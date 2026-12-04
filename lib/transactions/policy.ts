import "server-only";
import type { WorkspaceAccess } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { listingEditorFields, listingEditorHash, listingEditorUuid } from "@/lib/listings/policy";
import { refundCurrency, refundDivisor, refundTime } from "@/lib/order-refunds/policy";
import type { TransactionSourceIssue, TransactionContribution } from "./source-policy";
import { isServiceInvoiceCategory } from "@/lib/service-invoices/ledger-policy";

export const TRANSACTION_CATEGORIES = ["gross", "discount", "buyer_postage", "other_income", "tax", "marketplace_fee", "supplier_production", "supplier_postage", "refund", "reprint", "other_cost", "supplier_charge", "payout_in", "payout_out", "peppypress_service_charge"] as const;
export type TransactionCategory = typeof TRANSACTION_CATEGORIES[number];
export const MANUAL_TRANSACTION_CATEGORIES = ["marketplace_fee", "supplier_production", "supplier_postage", "supplier_charge", "reprint", "other_cost", "payout_in", "payout_out", "peppypress_service_charge"] as const;
export const MANUAL_TRANSACTION_SOURCES = ["supplier_statement", "marketplace_statement", "merchant_record"] as const;
export class TransactionError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400) { super(status, message); this.name = "TransactionError"; }
}
export const transactionHash = listingEditorHash;
export function transactionFields(value: unknown, allowed: readonly string[]) { try { return listingEditorFields(value, allowed); } catch { throw new TransactionError("form", "Provide only supported transaction fields."); } }
export function transactionUuid(value: unknown, field: string) { try { return listingEditorUuid(value, field); } catch { throw new TransactionError(field, `Choose a valid ${field}.`); } }
export function transactionText(value: unknown, field: string, maximum = 4000) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) throw new TransactionError(field, `Provide ${field}, up to ${maximum} characters.`);
  return value.trim().normalize("NFC");
}
export function transactionAmount(value: unknown, field: string, nullable = false) {
  if (nullable && value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 2_000_000_000) throw new TransactionError(field, "Use non-negative integer currency minor units. A missing estimate is null, not zero.");
  return value;
}
export function transactionInteger(value: unknown, field: string) { const result = transactionAmount(value, field); return result!; }
export const transactionCurrency = refundCurrency, transactionDivisor = refundDivisor, transactionTime = refundTime;
export function transactionCategory(value: unknown): TransactionCategory { if (!(TRANSACTION_CATEGORIES as readonly unknown[]).includes(value)) throw new TransactionError("category", "Choose a supported financial category."); return value as TransactionCategory; }
export type TransactionFilters = { shopId: string; orderId: string; view: "all" | "exceptions" | "unallocated" | "estimates"; currency: string; category: string; page: number };
export function parseTransactionFilters(value: Record<string, unknown> = {}): TransactionFilters {
  const filters: TransactionFilters = { shopId: "", orderId: "", view: "all", currency: "", category: "", page: 1 };
  for (const key of ["shopId", "orderId", "currency", "category"] as const) if (value[key] !== undefined && value[key] !== "") { if (typeof value[key] !== "string") throw new TransactionError(key, "Choose one filter value."); filters[key] = String(value[key]); }
  if (filters.shopId) transactionText(filters.shopId, "shopId", 200); if (filters.orderId) transactionText(filters.orderId, "orderId", 200);
  if (filters.currency) filters.currency = transactionCurrency(filters.currency.trim().toUpperCase()); if (filters.category && !isServiceInvoiceCategory(filters.category)) transactionCategory(filters.category);
  if (value.view !== undefined && value.view !== "") { if (!["all", "exceptions", "unallocated", "estimates"].includes(String(value.view))) throw new TransactionError("view", "Choose a supported reconciliation view."); filters.view = String(value.view) as TransactionFilters["view"]; }
  if (value.page !== undefined && value.page !== "") { const page = typeof value.page === "number" ? value.page : typeof value.page === "string" && /^[1-9][0-9]*$/u.test(value.page) ? Number(value.page) : NaN; if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) throw new TransactionError("page", "Choose a positive result-page number."); filters.page = page; }
  return filters;
}
export type TransactionOrderOption = { channel?: "etsy" | "ebay"; orderHref?: string; id: string; shopId: string; shopName: string; reference: string; receiptId: string | null; purchaseAt: Date | null; lines: { id: string; sku: string | null; title: string; quantity: number; isDigital: boolean }[]; reprints: { revisionId: string; number: number; quantity: number; costMinor: number | null; currency: string | null; lineId: string; caseId: string }[] };
export type TransactionPartRecord = { id: string; orderId: string; lineId: string | null; category: string; componentKey: string; amountMinor: number; receiptId: string; sku: string | null };
export type TransactionEntryRecord = { id: string; shopId: string; shopName: string; source: string; reference: string; category: string; status: string; amountMinor: number | null; currency: string; divisor: number; occurredAt: Date; createdAt: Date; description: string; evidence: string; componentKey: string; sourceBound: boolean; boundOrderId: string | null; boundLineId: string | null; replacementRevisionId: string | null; currentAllocation: number; unallocated: boolean; matchingIssue: string | null; sourceIdentifiers: Record<string, string>; parts: TransactionPartRecord[]; recordedByName: string; href: string };
export type TransactionList = { access: WorkspaceAccess; filters: TransactionFilters; shops: { id: string; name: string }[]; orders: TransactionOrderOption[]; total: number; counts: { all: number; unallocated: number; estimates: number; exceptions: number }; entries: TransactionEntryRecord[]; sourceIssues: TransactionSourceIssue[]; contributions: { orderId: string; shopId: string; shopName: string; receiptId: string; contribution: TransactionContribution }[]; canManageGrants: boolean };
export type TransactionDetail = { access: WorkspaceAccess; entry: TransactionEntryRecord; orders: TransactionOrderOption[]; canAllocate: boolean; allocations: { id: string; number: number; reason: string; actorName: string; createdAt: Date; parts: TransactionPartRecord[] }[]; history: { id: string; event: string; actorName: string; createdAt: Date; data: Record<string, unknown> }[] };
export type TransactionOrder = { access: WorkspaceAccess; order: TransactionOrderOption; entries: TransactionEntryRecord[]; contribution: TransactionContribution; sourceIssues: TransactionSourceIssue[]; canOpenOrder: boolean; canManageGrants: boolean };
export type TransactionGrants = { access: WorkspaceAccess; shop: { id: string; name: string }; people: { id: string; name: string }[]; grants: { id: string; userId: string; userName: string; expiresAt: Date; active: boolean; revokedAt: Date | null; grantedByName: string; reason: string; createdAt: Date }[] };
