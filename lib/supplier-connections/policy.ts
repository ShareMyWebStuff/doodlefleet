import "server-only";
import { createHash } from "node:crypto";
import { canonicalMockupJson } from "@/lib/mockups/policy";
import { productFields, productText, productUuid } from "@/lib/products/policy";
import { WorkspaceAccessError, type WorkspaceAccess } from "@/lib/workspaces/access";
import type { PrintShrimpVerification } from "@/lib/supplier-connections/provider";

export class SupplierConnectionValidationError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400) { super(status, message); this.name = "SupplierConnectionValidationError"; }
}
export type SupplierSubmissionRoute = "unknown" | "etsy_direct" | "peppypress" | "manual";
export type SupplierDirectForwarding = "unknown" | "active" | "inactive" | "conflicting";
export type SupplierPaymentMode = "unconfigured" | "wallet" | "manual";
export type SupplierPerson = { id: string; name: string; active: boolean };
export type SupplierRoutingConfirmation = {
  actorId: string; actorName: string; confirmedAt: string; checkedAt: string; reference: string;
  settingsVersion: number; credentialGeneration: number; submissionRoute: SupplierSubmissionRoute; directForwarding: SupplierDirectForwarding;
};
export type SupplierFundingResolution = {
  actorId: string; actorName: string; recordedAt: string; checkedAt: string; expiresAt: string; reference: string;
  settingsVersion: number; credentialGeneration: number; paymentMode: SupplierPaymentMode;
  status: "confirmed" | "failed"; autoPayment: "on" | "off"; source: "merchant_external_confirmation";
};
export type SupplierAccountRecord = {
  id: string; provider: "printshrimp"; accountReference: string; accountIdentityVerified: false;
  status: "pending" | "connected" | "reconnect_required" | "disconnected";
  permissions: PrintShrimpVerification["permissions"]; capabilities: PrintShrimpVerification["capabilities"] | null;
  providerFunding: PrintShrimpVerification["funding"]; generation: number;
  lastSuccessfulCheck: Date | null; lastCheckAt: Date | null; checkOutcome: string | null; operationInProgress: boolean;
};
export type SupplierShopConfiguration = {
  version: number; settingsVersion: number; connectionId: string | null;
  submissionOwner: string; paymentOwner: string; paymentMode: SupplierPaymentMode;
  fallbackOwnerId: string | null; submissionRoute: SupplierSubmissionRoute; directForwarding: SupplierDirectForwarding;
  routingConfirmation: SupplierRoutingConfirmation | null; fundingResolution: SupplierFundingResolution | null;
};
export type SupplierReleaseHold = { code: string; reason: string; href: string };
export type SupplierReleaseDecision = {
  eligible: boolean; checkedAt: Date; holds: SupplierReleaseHold[]; fallback: SupplierPerson | null;
  providerFundingVerified: boolean; fundingSource: "provider" | "merchant_external_confirmation" | "unverified";
  accountAutoPayment: { status: "on" | "off" | "conflicting" | "unverified"; checkedAt: Date | null; expiresAt: Date | null };
};
export type SupplierConnectionEventRecord = { id: string; shopId: string | null; event: string; actorName: string; createdAt: Date; details: unknown };
export type SupplierConnectionView = {
  access: WorkspaceAccess; shop: { id: string; name: string; marketplace: string | null };
  account: SupplierAccountRecord | null; configuration: SupplierShopConfiguration; people: SupplierPerson[];
  release: SupplierReleaseDecision; events: SupplierConnectionEventRecord[];
};
export type SupplierConnectionOptions = { access: WorkspaceAccess; people: SupplierPerson[]; account: SupplierAccountRecord | null };

export function supplierConnectionFields(value: unknown, allowed: readonly string[]) { try { return productFields(value, allowed); } catch { throw new SupplierConnectionValidationError("form", "Provide only the supported supplier connection fields."); } }
export function supplierConnectionText(value: unknown, field: string, maximum = 200) { if (typeof value === "string" && (/psk_live_/iu.test(value) || /\b(?:password|api[ _-]?key|secret|credential|token)\s*[:=]/iu.test(value))) throw new SupplierConnectionValidationError(field, "Use a non-sensitive account or evidence reference. Enter API keys only in the private credential field."); try { return productText(value, field, maximum); } catch { throw new SupplierConnectionValidationError(field, `Enter ${field} using 1-${maximum} characters.`); } }
export function supplierConnectionUuid(value: unknown, field: string) { try { return productUuid(value, field); } catch { throw new SupplierConnectionValidationError(field, `Choose a valid ${field}.`); } }
export function supplierConnectionVersion(value: unknown) { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 2_147_483_000) throw new SupplierConnectionValidationError("expectedVersion", "Refresh and use the current shop configuration version."); return value; }
export function supplierConnectionChoice<T extends string>(value: unknown, field: string, choices: readonly T[]): T { if (typeof value !== "string" || !choices.includes(value as T)) throw new SupplierConnectionValidationError(field, `Choose a supported ${field}.`); return value as T; }
export function supplierConnectionTime(value: unknown, field: string): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value) || !Number.isFinite(Date.parse(value)) || value.startsWith("0000-")) throw new SupplierConnectionValidationError(field, "Use a valid date and precise time with an explicit UTC offset.");
  const calendar = value.slice(0, 10); if (new Date(calendar + "T00:00:00Z").toISOString().slice(0, 10) !== calendar) throw new SupplierConnectionValidationError(field, "Use a real calendar date.");
  return new Date(value);
}
export function supplierConnectionHash(value: unknown) { return createHash("sha256").update(canonicalMockupJson(JSON.parse(JSON.stringify(value)))).digest("hex"); }
export const SUPPLIER_HEALTH_TTL_MS = 24 * 60 * 60_000;
export const SUPPLIER_FUNDING_MAX_LIFETIME_MS = 24 * 60 * 60_000;
export const emptySupplierConfiguration: SupplierShopConfiguration = { version: 0, settingsVersion: 0, connectionId: null, submissionOwner: "", paymentOwner: "", paymentMode: "unconfigured", fallbackOwnerId: null, submissionRoute: "unknown", directForwarding: "unknown", routingConfirmation: null, fundingResolution: null };
