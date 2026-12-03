import "server-only";
import { ServicePlanError } from "@/lib/service-plans/access";
import type { ServicePlanTerms } from "@/lib/service-plans/policy";
import { transactionAmount, transactionCurrency, transactionDivisor, transactionHash, transactionText, transactionUuid } from "@/lib/transactions/policy";

export class ServiceInvoiceError extends ServicePlanError {
  constructor(readonly field: string, message: string, status = 400) { super(status, message); this.name = "ServiceInvoiceError"; }
}
export const invoiceHash = transactionHash;
export function invoiceFields(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !allowed.includes(key))) throw new ServiceInvoiceError("form", "Provide only supported invoice fields.");
  return value as Record<string, unknown>;
}
export function invoiceText(value: unknown, field: string, maximum = 2000) { try { return transactionText(value, field, maximum); } catch { throw new ServiceInvoiceError(field, `Provide ${field} using at most ${maximum} characters.`); } }
export function invoiceId(value: unknown, field: string) { return invoiceText(value, field, 200); }
export function invoiceUuid(value: unknown, field: string) { try { return transactionUuid(value, field); } catch { throw new ServiceInvoiceError(field, `Choose a valid ${field}.`); } }
export function invoiceAmount(value: unknown, field: string) { try { return transactionAmount(value, field)!; } catch { throw new ServiceInvoiceError(field, "Use non-negative integer currency minor units; missing is not zero."); } }
export function invoiceQuantity(value: unknown, field = "quantity") { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 1_000_000) throw new ServiceInvoiceError(field, "Use a positive whole-number quantity."); return value; }
export function invoiceCurrency(value: unknown) { try { return transactionCurrency(value); } catch { throw new ServiceInvoiceError("currency", "Choose a supported ISO currency."); } }
export const invoiceDivisor = transactionDivisor;
export function invoiceDate(value: unknown, field: string) {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/u.test(value)) throw new ServiceInvoiceError(field, "Use an actual supported calendar date (YYYY-MM-DD).");
  const date = new Date(value + "T00:00:00.000Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new ServiceInvoiceError(field, "Use an actual calendar date.");
  return date;
}
export function invoiceReference(value: unknown) { const result = invoiceText(value, "reference", 160).normalize("NFKC").trim().toUpperCase(); if (result.length > 160) throw new ServiceInvoiceError("reference", "The normalized invoice reference must fit within 160 characters."); return result; }
export function invoiceDecimalMinor(value: string | null, currency: string) {
  if (value === null || !/^\d+(?:\.\d{1,2})?$/u.test(value)) throw new ServiceInvoiceError("agreement", "The accepted agreement needs an explicit service fee.", 409);
  const [whole, fraction = ""] = value.split("."), numerator = BigInt(whole + fraction.padEnd(2, "0")) * BigInt(invoiceDivisor(currency));
  if (numerator % 100n || numerator / 100n > 2_000_000_000n) throw new ServiceInvoiceError("agreement", "The agreed fee cannot be represented exactly in this currency.", 409);
  return Number(numerator / 100n);
}
export type InvoiceLineKind = "setup_fee" | "recurring_fee" | "revision" | "included_work" | "extra";
export type InvoiceWorkKind = "revision" | "service" | "extra";
export type InvoiceLineInput = { workId: string; kind: InvoiceLineKind; quantity: number; unitRateMinor: number };
export type InvoiceContext = { engagementId: string; workspaceId: string; workspaceName: string; merchantId: string; merchantName: string; representativeName: string | null; role: "merchant" | "representative" };
export type InvoiceAgreement = { version: number; terms: ServicePlanTerms; acceptedAt: Date; actorName: string };
export type DeliveredWork = { id: string; kind: InvoiceWorkKind; title: string; reference: string; completedDate: string; quantity: number; listingId: string | null; taskId: string | null; recordedByName: string; consumedInvoiceId: string | null };
export type ServiceInvoiceSummary = { id: string; engagementId: string; workspaceId: string; merchantName: string; reference: string; source: "peppypress" | "external"; status: "draft" | "issued"; issueDate: string; periodStart: string; periodEnd: string; currency: string; totalMinor: number; outstandingMinor: number; revision: number };
export type InvoiceLine = InvoiceLineInput & { title: string; workReference: string; completedDate: string; listingId: string | null; taskId: string | null; allowance: number | null; usedBefore: number; includedQuantity: number; chargeableQuantity: number; amountMinor: number; needsApproval: boolean; authorisation: string };
export type InvoiceApproval = { id: string; fingerprint: string; revision: number; note: string; requesterName: string; approverName: string; createdAt: Date; isCurrent: boolean; status: "pending" | "approved" | "changes_requested" | "superseded"; snapshot: { lines: InvoiceLine[]; totalMinor: number; extraMinor: number; agreementVersion: number }; decision: null | { decision: "approved" | "changes_requested"; actorName: string; evidence: string; createdAt: Date } };
export type InvoiceMovement = { id: string; kind: "payment" | "credit"; reference: string; occurredDate: string; amountMinor: number; currency: string; evidence: string; actorName: string; createdAt: Date };
export type InvoicePermissions = { canEdit: boolean; canIssue: boolean; canRequestApproval: boolean; canDecide: boolean; canRecordMovement: boolean };
export type ServiceInvoiceDetail = { context: InvoiceContext; invoice: ServiceInvoiceSummary; agreement: InvoiceAgreement; lines: InvoiceLine[]; allowances: { listingId: string; allowed: number; usedBefore: number; included: number; extra: number }[]; approvals: InvoiceApproval[]; movements: InvoiceMovement[]; history: { id: string; action: string; actorName: string; createdAt: Date; version: number; outcome: string }[]; balance: { totalMinor: number; paidMinor: number; creditedMinor: number; outstandingMinor: number }; fingerprint: string; blockers: { field: string; message: string }[]; permissions: InvoicePermissions; work: DeliveredWork[]; issuedAt: Date | null; issuedByName: string | null; issuedSnapshot: Record<string, unknown> | null };
export type ServiceInvoiceEngagement = { context: InvoiceContext; agreement: InvoiceAgreement | null; work: DeliveredWork[]; invoices: ServiceInvoiceSummary[]; permissions: { canCoordinate: boolean; canCreate: boolean; canRecordWork: boolean } };
export type ServiceInvoiceList = { engagements: { id: string; workspaceId: string; workspaceName: string; merchantName: string; role: "merchant" | "representative" }[]; invoices: ServiceInvoiceSummary[]; canCoordinate: boolean };
