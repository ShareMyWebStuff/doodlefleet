import "server-only";
import type { WorkspaceAccess } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { artworkFields, artworkInteger, artworkText, artworkUuid } from "@/lib/artwork/policy";
import { personalisationHash, type PersonalisationSnapshot } from "@/lib/personalisation/policy";

export const buyerProofHash = personalisationHash;
export const buyerProofFields = artworkFields;
export const buyerProofUuid = artworkUuid;
export const buyerProofText = artworkText;
export const buyerProofInteger = artworkInteger;
export class BuyerProofError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400) { super(status, message); this.name = "BuyerProofError"; }
}
export type BuyerProofSnapshot = {
  policy: PersonalisationSnapshot; text: string; transactionId: string; variantId: string; quantity: number;
  basePrint: { approvalId: string; renderId: string; outputKey: string; checksum: string; width: number; height: number; contentType: string; inputVersionId: string };
};
export type BuyerProofFile = { bytes: Buffer; filename: string; contentType: string; sha256: string };
export type BuyerProofRenderRecord = { id: string; status: string; error: string | null; checksum: string | null; width: number | null; height: number | null };
export type BuyerProofVersionRecord = {
  id: string; number: number; inputFingerprint: string; wording: string; policyVersionId: string; createdAt: Date;
  requesterName: string; revisionReason: string; current: boolean; status: string; nextAction: string;
  production: BuyerProofRenderRecord; preview: BuyerProofRenderRecord;
  decision: { id: string; decision: string; comment: string; actor: string; createdAt: Date; productionReference: string; contentHash: string } | null;
  links: { id: string; sentAt: Date | null; expiresAt: Date; revokedAt: Date | null; channel: string; reference: string; senderName: string }[];
  reminder: { id: string; dueAt: Date; status: string; sentAt: Date | null; lastError: string | null } | null;
};
export type BuyerProofDetail = {
  readOnly?: boolean; viewGrant?: { id: string; expiresAt: Date };
  access: WorkspaceAccess; orderId: string; lineId: string; transactionId: string; receiptId: string; shopName: string; sku: string | null;
  quantity: number; cancelled: boolean; currentVersion: number | null; currentVersionId: string | null; status: string; nextAction: string;
  correctionRequired: boolean; revisionCount: number; revisionAllowance: number; reminderHours: number;
  currentWording: string; eligibleToGenerate: boolean; generationBlocker: string | null; versions: BuyerProofVersionRecord[];
  history: { id: string; event: string; actorName: string; createdAt: Date; data: Record<string, unknown> }[];
};
export type BuyerProofList = { access: WorkspaceAccess; records: { lineId: string; orderId: string; receiptId: string; shopName: string; sku: string | null; quantity: number; currentVersion: number | null; status: string; nextAction: string }[]; total: number };
export type BuyerProofPublic = { lineId: string; versionId: string; version: number; sku: string | null; wording: string; status: string; expiresAt: Date; revisionAllowance: number; revisionCount: number; decision: { decision: string; comment: string; createdAt: Date } | null };
export type BuyerProofNotification = { idempotencyKey: string; workspaceId: string; ownerId: string; lineId: string; versionId: string; dueAt: Date; href: string };
export type BuyerProofNotificationAdapter = { send(message: BuyerProofNotification): Promise<void> };
export type BuyerProofFulfilmentReference = { lineId: string; versionId: string; version: number; renderId: string; reference: string; sha256: string; contentType: string; width: number; height: number; approvedAt: Date };
