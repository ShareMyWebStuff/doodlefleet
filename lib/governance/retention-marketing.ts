import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { GovernanceDataClass } from "./retention-policy";

export type MarketingRetentionClass = "marketing_consent" | "marketing_deliveries";
export type MarketingRetentionProtection = { reason: string | null; removed: boolean; recordCount: number };
export function isMarketingRetentionClass(kind: GovernanceDataClass): kind is MarketingRetentionClass { return kind === "marketing_consent" || kind === "marketing_deliveries"; }
export async function marketingRetentionSubjectExists(tx: Prisma.TransactionClient, workspaceId: string, kind: MarketingRetentionClass, id: string) {
  return kind === "marketing_consent" ? Boolean(await tx.marketingEmailContact.findFirst({ where: { id, workspaceId }, select: { id: true } })) : Boolean(await tx.marketingEmailDelivery.findFirst({ where: { id, workspaceId }, select: { id: true } }));
}
const activeDeliveryStates = ["queued", "running", "needs_reconciliation"];
export async function marketingRetentionProtection(tx: Prisma.TransactionClient, workspaceId: string, kind: MarketingRetentionClass, subjectId: string, cutoff: Date, at: Date): Promise<MarketingRetentionProtection> {
  const hold = await tx.governanceRetentionHold.findFirst({ where: { workspaceId, dataClass: kind, subjectId, releasedAt: null }, select: { reason: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  if (kind === "marketing_deliveries") {
    const row = await tx.marketingEmailDelivery.findFirst({ where: { id: subjectId, workspaceId } });
    if (!row) return { reason: "The original marketing delivery is unavailable. No private payload was removed.", removed: false, recordCount: 0 };
    if (row.erasedAt) return { reason: "This delivery already has recorded privacy redaction; retained delivery facts are not deleted again.", removed: true, recordCount: 0 };
    if (hold) return { reason: hold.reason, removed: false, recordCount: 1 };
    if (activeDeliveryStates.includes(row.status) || row.leaseExpiresAt && row.leaseExpiresAt > at) return { reason: "Queued, in-flight or uncertain marketing delivery protects its exact payload until the outcome is resolved.", removed: false, recordCount: 1 };
    if (!["sent", "skipped", "failed"].includes(row.status) || row.outboundStartedAt && !row.providerMessageId && !["provider_rejected", "known_not_sent"].includes(row.failureCode ?? "")) return { reason: "The provider outcome is not confirmed sufficiently for privacy disposal. Reconcile it first.", removed: false, recordCount: 1 };
    if (row.createdAt > cutoff || row.updatedAt > cutoff || row.sentAt && row.sentAt > cutoff) return { reason: "The marketing delivery's latest activity is newer than this policy cutoff.", removed: false, recordCount: 1 };
    return { reason: null, removed: false, recordCount: 1 };
  }
  const row = await tx.marketingEmailContact.findFirst({ where: { id: subjectId, workspaceId } });
  if (!row) return { reason: "The original marketing contact is unavailable. No private consent evidence was removed.", removed: false, recordCount: 0 };
  const permissions = await tx.marketingEmailPermission.findMany({ where: { workspaceId, contactId: subjectId } });
  const requests = await tx.marketingEmailConsentRequest.findMany({ where: { workspaceId, contactId: subjectId } });
  const events = await tx.marketingEmailConsentEvent.findMany({ where: { workspaceId, contactId: subjectId } });
  const deliveries = await tx.marketingEmailDelivery.findMany({ where: { workspaceId, contactId: subjectId }, select: { status: true, leaseExpiresAt: true } });
  const recordCount = (row.emailCiphertext ? 1 : 0) + requests.filter(request => !request.erasedAt).length + events.filter(event => !event.erasedAt).length;
  if (row.erasedAt) return { reason: "This contact and its private consent evidence already have recorded redaction. Minimal suppression and audit facts remain.", removed: true, recordCount: 0 };
  if (hold) return { reason: hold.reason, removed: false, recordCount };
  if (permissions.some(permission => permission.status === "granted")) return { reason: "An active marketing permission protects its supporting consent evidence. Withdraw it before considering disposal.", removed: false, recordCount };
  if (requests.some(request => !request.confirmedAt && request.expiresAt > at)) return { reason: "A pending, unexpired consent confirmation protects this contact and its exact consent wording.", removed: false, recordCount };
  if (deliveries.some(delivery => activeDeliveryStates.includes(delivery.status) || delivery.leaseExpiresAt && delivery.leaseExpiresAt > at)) return { reason: "An unresolved marketing delivery protects the contact needed to establish its existing outcome.", removed: false, recordCount };
  if (row.createdAt > cutoff || permissions.some(permission => permission.grantedAt && permission.grantedAt > cutoff || permission.withdrawnAt && permission.withdrawnAt > cutoff) || requests.some(request => request.createdAt > cutoff || request.confirmedAt && request.confirmedAt > cutoff || request.expiresAt > cutoff) || events.some(event => event.createdAt > cutoff)) return { reason: "The contact's consent, withdrawal or confirmation activity is newer than this policy cutoff.", removed: false, recordCount };
  for (const permission of permissions) if (permission.status === "withdrawn" && permission.grantedAt && !await tx.marketingEmailSuppression.findFirst({ where: { workspaceId, addressKey: row.addressKey, purpose: permission.purpose }, select: { id: true } })) return { reason: "The durable withdrawal suppression record is missing. Restore suppression evidence before removing private consent details.", removed: false, recordCount };
  return { reason: null, removed: false, recordCount };
}
export async function collectMarketingRetention(tx: Prisma.TransactionClient, workspaceId: string, kind: MarketingRetentionClass, cutoff: Date, at: Date) {
  const rows = kind === "marketing_consent" ? await tx.marketingEmailContact.findMany({ where: { workspaceId, createdAt: { lte: cutoff } }, select: { id: true }, orderBy: { id: "asc" } }) : await tx.marketingEmailDelivery.findMany({ where: { workspaceId, createdAt: { lte: cutoff } }, select: { id: true }, orderBy: { id: "asc" } });
  const selected = [];
  for (const row of rows) { const protection = await marketingRetentionProtection(tx, workspaceId, kind, row.id, cutoff, at); selected.push({ subjectId: row.id, eligible: !protection.reason, reason: protection.reason ?? "Old terminal marketing private data is eligible for redaction after fresh access, cutoff, outcome and hold checks. Minimal suppression HMACs and safe history remain.", fileCount: 0, recordCount: protection.recordCount }); }
  return selected;
}
/** Called only inside the existing owner-authorised retention transaction,
 * after its preview, documented hold and current eligibility are rechecked. */
export async function redactMarketingRetention(tx: Prisma.TransactionClient, workspaceId: string, kind: MarketingRetentionClass, subjectId: string, at: Date) {
  if (kind === "marketing_deliveries") {
    const row = await tx.marketingEmailDelivery.findFirstOrThrow({ where: { id: subjectId, workspaceId }, select: { updatedAt: true } });
    await tx.marketingEmailDelivery.update({ where: { id: subjectId }, data: { privatePayload: Prisma.DbNull, erasedAt: at, updatedAt: row.updatedAt } });
  }
  else {
    await tx.marketingEmailContact.update({ where: { id: subjectId }, data: { emailCiphertext: null, erasedAt: at } });
    await tx.marketingEmailConsentRequest.updateMany({ where: { workspaceId, contactId: subjectId, erasedAt: null }, data: { privacyPayload: Prisma.DbNull, erasedAt: at } });
    await tx.marketingEmailConsentEvent.updateMany({ where: { workspaceId, contactId: subjectId, erasedAt: null }, data: { privacyPayload: Prisma.DbNull, erasedAt: at } });
  }
}
