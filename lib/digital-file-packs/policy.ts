import type { WorkspaceAccess } from "@/lib/workspaces/access";
import { DIGITAL_CHANNEL_RULES, validateDigitalManifest } from "@/lib/listing-publication/digital-rules";
export { DIGITAL_CHANNEL_RULES, validateDigitalManifest };

export type DigitalManifestFile = {
  id: string; printApprovalId: string; printRevisionId: string; renderId: string; artworkVersionId: string;
  filename: string; format: string; contentType: string; byteSize: number; checksum: string;
  width: number; height: number; ratio: string;
  size: { family: string; width: number; height: number; unit: string; orientation: string };
};
export type DigitalPackManifest = { schemaVersion: 1; listingId: string; shopId: string; channel: string; files: DigitalManifestFile[] };
export type ApprovedDigitalFile = Omit<DigitalManifestFile, "id" | "filename"> & { title: string; filename: string; printPreparationId: string; printRevision: number };
export type DigitalPackRevisionRecord = {
  id: string; packId: string; number: number; fingerprint: string; manifest: DigitalPackManifest;
  validation: ReturnType<typeof validateDigitalManifest>; status: "draft" | "released";
  actorId: string; actorName: string; createdAt: Date; releasedAt: Date | null; releaseActorId: string | null; releaseActorName: string | null;
};
export type ReleasedDigitalPack = Omit<DigitalPackRevisionRecord, "releasedAt" | "releaseActorId" | "releaseActorName"> & { releasedAt: Date; releaseActorId: string; releaseActorName: string };
export type DigitalFilePackDetail = {
  access: WorkspaceAccess; listing: { id: string; title: string; type: string | null };
  destination: { shopId: string | null; name: string | null; channel: string | null };
  pack: { id: string; currentRevision: number } | null;
  current: DigitalPackRevisionRecord | null; effective: ReleasedDigitalPack | null; history: DigitalPackRevisionRecord[];
  options: ApprovedDigitalFile[]; permissions: { canEdit: boolean; canRelease: boolean; blockedReason?: string | null };
};
export class DigitalFilePackError extends Error {
  constructor(readonly field: string, message: string, readonly status = 400, readonly issues: ReturnType<typeof validateDigitalManifest>["issues"] = []) { super(message); this.name = "DigitalFilePackError"; }
}
