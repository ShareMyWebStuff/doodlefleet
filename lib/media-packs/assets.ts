import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { MediaAsset, Prisma, PrismaClient } from "@/generated/prisma/client";
import { ARTWORK_CONTENT_TYPES, ARTWORK_MAX_BYTES, ARTWORK_UPLOAD_SECONDS, type ArtworkContentType } from "@/lib/artwork/config";
import { artworkFields, artworkInteger, artworkText, artworkUuid } from "@/lib/artwork/policy";
import { ArtworkStorageError, type ArtworkStorage } from "@/lib/artwork/storage";
import { inspectMockupSource, type MockupSourceMetadata } from "@/lib/mockups/renderer";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";

const UPLOAD_RECOVERY_MS = 86_400_000;
const COMPLETION_LEASE_MS = 360_000;
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export type MediaAssetRecord = {
  id: string; packId: string; status: string; filename: string; contentType: string; byteSize: number;
  width: number | null; height: number | null; sha256: string | null; hasAlpha: boolean | null; orientation: number | null;
  uploader: { id: string; name: string }; createdAt: Date; completedAt: Date | null; expiresAt: Date;
  failureReason: string | null; canComplete: boolean;
};
export function mediaAssetRecord(row: MediaAsset, actorId: string, at: Date): MediaAssetRecord {
  return {
    id: row.id, packId: row.packId, status: row.status === "pending" && row.expiresAt <= at ? "interrupted" : row.status,
    filename: row.filename, contentType: row.contentType, byteSize: row.byteSize,
    width: row.width, height: row.height, sha256: row.sha256, hasAlpha: row.hasAlpha, orientation: row.orientation,
    uploader: { id: row.uploaderId, name: row.uploaderName }, createdAt: row.createdAt, completedAt: row.completedAt,
    expiresAt: row.expiresAt, failureReason: row.failureReason,
    canComplete: row.status !== "completed" && row.uploaderId === actorId && row.createdAt.getTime() + UPLOAD_RECOVERY_MS > at.getTime() && !(row.status === "processing" && row.operationExpiresAt && row.operationExpiresAt > at),
  };
}
async function pack(transaction: Prisma.TransactionClient, workspaceId: string, packId: string) {
  const row = await transaction.mediaPack.findFirst({ where: { id: artworkUuid(packId, "media pack ID"), workspaceId }, select: { id: true } });
  if (!row) throw new WorkspaceAccessError(404, "Listing media pack not found.");
  return row;
}
function failure(error: unknown): { reason: string; error: WorkspaceAccessError } {
  if (error instanceof WorkspaceAccessError) return { reason: "invalid_file", error };
  if (error instanceof ArtworkStorageError && error.kind === "missing") return { reason: "upload_incomplete", error: new WorkspaceAccessError(409, "The private image has not arrived. Upload the complete file, then retry completion.") };
  if (error instanceof ArtworkStorageError && error.kind === "too_large") return { reason: "invalid_file", error: new WorkspaceAccessError(400, "The listing image exceeds the 100 MiB upload limit.") };
  if (error instanceof ArtworkStorageError && error.kind === "conflict") return { reason: "content_conflict", error: new WorkspaceAccessError(409, "The retained image differs from this upload attempt. Start another upload; earlier media versions remain available.") };
  return { reason: "storage_unavailable", error: new WorkspaceAccessError(503, "Private image storage could not complete this request. Retry the stored upload or select the image again.") };
}

export function createMediaAssetService(configuration: { database: PrismaClient; storage: ArtworkStorage; inspect?: typeof inspectMockupSource; now?: () => Date }) {
  const { database, storage } = configuration;
  const inspect = configuration.inspect ?? inspectMockupSource;
  const clock = configuration.now ?? (() => new Date());
  function now() { const at = new Date(clock().getTime()); if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server time is required."); return at; }
  async function failUpload(actor: WorkspaceActor, workspaceId: string, packId: string, assetId: string, operationId: string | null, reason: string) {
    try {
      await withWorkspaceAccess(database, actor, workspaceId, "media:edit", async (transaction) => {
        await pack(transaction, workspaceId, packId);
        await transaction.mediaAsset.updateMany({ where: { id: assetId, packId, workspaceId, status: { not: "completed" }, ...(operationId ? { operationId } : { operationId: null }) }, data: { status: "failed", failureReason: reason, operationId: null, operationExpiresAt: null } });
      });
    } catch { /* Revocation cannot update even failure metadata. An expired lease remains recoverable. */ }
  }
  return {
    async list(actor: WorkspaceActor, workspaceId: string, packId: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "media:read", async (transaction, access) => {
        await pack(transaction, workspaceId, packId); const at = now();
        const assets = await transaction.mediaAsset.findMany({ where: { packId, workspaceId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
        return { access, assets: assets.map((asset) => mediaAssetRecord(asset, actor.id, at)) };
      });
    },
    async beginUpload(actor: WorkspaceActor, workspaceId: string, packId: string, value: unknown) {
      const input = artworkFields(value, ["requestKey", "filename", "contentType", "byteSize"]);
      const requestKey = artworkUuid(input.requestKey, "media upload request key"); const filename = artworkText(input.filename, "Original image filename", 240);
      if (/[\\/\u0000-\u001f\u007f]/u.test(filename) || filename === "." || filename === "..") throw new WorkspaceAccessError(400, "Use an image filename without a directory path or control characters.");
      if (!(ARTWORK_CONTENT_TYPES as readonly unknown[]).includes(input.contentType)) throw new WorkspaceAccessError(400, "Upload a PNG or JPEG listing image.");
      const contentType = input.contentType as ArtworkContentType; const byteSize = artworkInteger(input.byteSize, "listing image byte size", ARTWORK_MAX_BYTES, 1);
      const claim = await withWorkspaceAccess(database, actor, workspaceId, "media:edit", async (transaction) => {
        await pack(transaction, workspaceId, packId); const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        const existing = await transaction.mediaAsset.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (existing) {
          if (existing.packId !== packId || existing.uploaderId !== person.id || existing.filename !== filename || existing.contentType !== contentType || existing.byteSize !== byteSize) throw new WorkspaceAccessError(409, "This request key belongs to another listing image upload.");
          if (existing.status === "completed" || existing.status === "processing" || existing.expiresAt <= at) throw new WorkspaceAccessError(409, "This upload progressed or its browser link expired. Retry stored completion, or select the image for a new upload.");
          return existing;
        }
        const id = randomUUID();
        return transaction.mediaAsset.create({ data: { id, packId, workspaceId, requestKey, filename, contentType, byteSize,
          stagingKey: `artwork-staging/${workspaceId}/${packId}/${id}/${randomUUID()}`, objectKey: `listing-media/${workspaceId}/${packId}/${id}/original`,
          uploaderId: person.id, uploaderName: person.name, createdAt: at, expiresAt: new Date(at.getTime() + ARTWORK_UPLOAD_SECONDS * 1000) } });
      });
      try {
        const upload = await storage.signUpload({ key: claim.stagingKey, contentType, byteSize, expiresInSeconds: Math.max(1, Math.min(ARTWORK_UPLOAD_SECONDS, Math.floor((claim.expiresAt.getTime() - now().getTime()) / 1000))) });
        await withWorkspaceAccess(database, actor, workspaceId, "media:edit", async (transaction) => { await pack(transaction, workspaceId, packId); });
        return { assetId: claim.id, expiresAt: claim.expiresAt, upload };
      } catch (error) {
        const failed = failure(error); await failUpload(actor, workspaceId, packId, claim.id, null, failed.reason); throw failed.error;
      }
    },
    async completeUpload(actor: WorkspaceActor, workspaceId: string, packId: string, value: unknown): Promise<MediaAssetRecord> {
      const input = artworkFields(value, ["assetId"]); const assetId = artworkUuid(input.assetId, "listing image asset ID");
      const claim = await withWorkspaceAccess(database, actor, workspaceId, "media:edit", async (transaction) => {
        await pack(transaction, workspaceId, packId); const row = await transaction.mediaAsset.findFirst({ where: { id: assetId, packId, workspaceId } });
        if (!row) throw new WorkspaceAccessError(404, "Listing image upload not found in this media pack.");
        if (row.uploaderId !== actor.id) throw new WorkspaceAccessError(403, "Only the person who started this image upload can complete it.");
        const at = now(); if (row.status === "completed") return { row, completed: true, operationId: null };
        if (row.createdAt.getTime() + UPLOAD_RECOVERY_MS <= at.getTime()) throw new WorkspaceAccessError(409, "This stored upload expired. Select the image again to start a new upload.");
        if (row.status === "processing" && row.operationExpiresAt && row.operationExpiresAt > at) throw new WorkspaceAccessError(409, "This image is being checked. Refresh before retrying completion.");
        const operationId = randomUUID();
        await transaction.mediaAsset.update({ where: { id: assetId }, data: { status: "processing", operationId, operationExpiresAt: new Date(at.getTime() + COMPLETION_LEASE_MS), failureReason: null } });
        return { row, completed: false, operationId };
      });
      if (claim.completed) return mediaAssetRecord(claim.row, actor.id, now());
      try {
        const bytes = await storage.read(claim.row.stagingKey, ARTWORK_MAX_BYTES); let metadata: MockupSourceMetadata;
        try { metadata = await inspect(bytes, "base"); }
        catch { throw new WorkspaceAccessError(400, "Upload a complete, valid PNG or JPEG listing image, up to 100 MiB and 100 million pixels."); }
        if (metadata.byteSize !== claim.row.byteSize || metadata.contentType !== claim.row.contentType || metadata.sha256 !== sha(bytes)) throw new WorkspaceAccessError(400, "The stored image differs from the selected file's type or byte length. Upload the complete file again.");
        try { await storage.writeImmutable({ key: claim.row.objectKey, bytes, contentType: metadata.contentType }); }
        catch (error) { if (!(error instanceof ArtworkStorageError) || error.kind !== "conflict") throw error; }
        const retained = await storage.read(claim.row.objectKey, ARTWORK_MAX_BYTES);
        if (retained.length !== bytes.length || sha(retained) !== metadata.sha256) throw new ArtworkStorageError("conflict");
        return await withWorkspaceAccess(database, actor, workspaceId, "media:edit", async (transaction) => {
          await pack(transaction, workspaceId, packId); const row = await transaction.mediaAsset.findFirst({ where: { id: assetId, packId, workspaceId } });
          if (!row) throw new WorkspaceAccessError(404, "Listing image upload not found.");
          if (row.status === "completed") return mediaAssetRecord(row, actor.id, now());
          const at = now();
          if (row.status !== "processing" || row.operationId !== claim.operationId || !row.operationExpiresAt || row.operationExpiresAt <= at) throw new WorkspaceAccessError(409, "A newer image completion replaced this attempt. Refresh before retrying.");
          const saved = await transaction.mediaAsset.update({ where: { id: assetId }, data: { status: "completed", width: metadata.width, height: metadata.height, sha256: metadata.sha256, hasAlpha: metadata.hasAlpha, orientation: metadata.orientation,
            completedAt: at, failureReason: null, operationId: null, operationExpiresAt: null } });
          return mediaAssetRecord(saved, actor.id, at);
        });
      } catch (error) {
        const failed = failure(error); await failUpload(actor, workspaceId, packId, assetId, claim.operationId, failed.reason); throw failed.error;
      }
    },
    async download(actor: WorkspaceActor, workspaceId: string, packId: string, assetId: string) {
      const id = artworkUuid(assetId, "listing image asset ID");
      const selected = await withWorkspaceAccess(database, actor, workspaceId, "media:read", async (transaction) => {
        await pack(transaction, workspaceId, packId); const row = await transaction.mediaAsset.findFirst({ where: { id, packId, workspaceId } });
        if (!row) throw new WorkspaceAccessError(404, "Listing image not found in this media pack.");
        if (row.status !== "completed" || !row.sha256 || !row.width || !row.height) throw new WorkspaceAccessError(409, "This private listing image has not completed yet. Retry its stored upload.");
        return row;
      });
      let bytes: Buffer;
      try { bytes = await storage.read(selected.objectKey, ARTWORK_MAX_BYTES); if (bytes.length !== selected.byteSize || sha(bytes) !== selected.sha256) throw new Error(); }
      catch { throw new WorkspaceAccessError(503, "The private listing image could not be verified. Retry this download later."); }
      await withWorkspaceAccess(database, actor, workspaceId, "media:read", async (transaction) => { await pack(transaction, workspaceId, packId); });
      return { bytes, filename: selected.filename, contentType: selected.contentType as ArtworkContentType, sha256: selected.sha256! };
    },
  };
}
