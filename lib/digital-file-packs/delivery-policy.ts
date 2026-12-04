import type { WorkspaceAccess } from "@/lib/workspaces/access";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import type { DigitalPackManifest } from "./policy";

export type DigitalDeliveryRecord = {
  id: string; kind: string; source: string; channel: string; reference: string;
  permissionReference: string; actorName: string; occurredAt: Date; createdAt: Date;
};
export type DigitalOrderBindingRecord = {
  id: string; packId: string | null; revisionId: string | null; listingId: string | null;
  purchaseAt: Date; resolution: string; manifest: DigitalPackManifest; version: number | null; releasedAt: Date | null; fingerprint: string | null;
};
export type DigitalOrderLineRecord = {
  lineId: string; transactionId: string; sku: string | null; title: string; quantity: number;
  purchaseAt: Date; binding: DigitalOrderBindingRecord | null; deliveries: DigitalDeliveryRecord[];
  canRecordHandoff: boolean;
};
export type DigitalOrderDetail = {
  access: WorkspaceAccess;
  order: { id: string; shopId: string; shopName: string; receiptId: string | null; status: string };
  lines: DigitalOrderLineRecord[];
};
export class DigitalDeliveryValidationError extends WorkspaceAccessError {
  constructor(readonly field: string, message: string, status = 400) { super(status, message); this.name = "DigitalDeliveryValidationError"; }
}
