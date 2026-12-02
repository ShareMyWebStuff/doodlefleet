import "server-only";

import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import type { PrismaClient, SupplierSamplePhoto } from "@/generated/prisma/client";
import type { ArtworkContentType } from "@/lib/artwork/config";
import { artworkFields, artworkText, artworkUuid } from "@/lib/artwork/policy";
import { ArtworkStorageError, type ArtworkStorage } from "@/lib/artwork/storage";
import { assertSupplierPhotoRead, withSupplierSampleAccess } from "@/lib/suppliers/policy";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";

export const SUPPLIER_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export const SUPPLIER_PHOTO_MAX_PIXELS = 50_000_000;
const PHOTO_RECOVERY_MS = 86_400_000;
// Covers the bounded decoder and both independently timed storage operations.
const PHOTO_LEASE_MS = 180_000;
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export type SupplierPhotoMetadata = {
  contentType: ArtworkContentType; byteSize: number; width: number; height: number;
  sha256: string; hasAlpha: boolean; orientation: number;
};
export type SupplierSamplePhotoRecord = {
  id: string; optionId: string; sampleId: string; status: string; filename: string;
  contentType: string; byteSize: number; width: number | null; height: number | null;
  sha256: string | null; hasAlpha: boolean | null; orientation: number | null;
  uploader: { id: string; name: string }; createdAt: Date; completedAt: Date | null;
  failureReason: string | null;
};
export function supplierPhotoRecord(row: SupplierSamplePhoto): SupplierSamplePhotoRecord {
  return {
    id: row.id, optionId: row.optionId, sampleId: row.sampleId, status: row.status,
    filename: row.filename, contentType: row.contentType, byteSize: row.byteSize,
    width: row.width, height: row.height, sha256: row.sha256, hasAlpha: row.hasAlpha,
    orientation: row.orientation, uploader: { id: row.uploaderId, name: row.uploaderName },
    createdAt: row.createdAt, completedAt: row.completedAt, failureReason: row.failureReason,
  };
}

// Inspect the retained originals. Metadata reads alone do not prove that a
// truncated image can be decoded, so stats must consume the complete image.
export async function inspectSupplierPhoto(bytes: Buffer): Promise<SupplierPhotoMetadata> {
  if (!Buffer.isBuffer(bytes) || bytes.length < 3 || bytes.length > SUPPLIER_PHOTO_MAX_BYTES) throw new WorkspaceAccessError(400, "Choose a complete PNG or JPEG inspection photo up to 10 MiB.");
  const isPng = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!isPng && !isJpeg) throw new WorkspaceAccessError(400, "Choose a PNG or JPEG inspection photo. Renaming another file does not change its type.");
  try {
    const image = sharp(bytes, { failOn: "warning", limitInputPixels: SUPPLIER_PHOTO_MAX_PIXELS, limitInputChannels: 5, sequentialRead: true }).timeout({ seconds: 30 });
    const metadata = await image.metadata();
    const contentType = isPng ? "image/png" : "image/jpeg";
    if (metadata.format !== (isPng ? "png" : "jpeg") || !metadata.width || !metadata.height || metadata.width * metadata.height > SUPPLIER_PHOTO_MAX_PIXELS || (metadata.pages ?? 1) !== 1) throw new Error();
    const orientation = metadata.orientation ?? 1;
    if (!Number.isSafeInteger(orientation) || orientation < 1 || orientation > 8) throw new Error();
    await image.stats();
    const swap = [5, 6, 7, 8].includes(orientation);
    return { contentType, byteSize: bytes.length, width: swap ? metadata.height : metadata.width, height: swap ? metadata.width : metadata.height, sha256: sha(bytes), hasAlpha: metadata.hasAlpha === true, orientation };
  } catch {
    throw new WorkspaceAccessError(400, "This photo could not be fully decoded. Re-export a complete PNG or JPEG up to 10 MiB and 50 million pixels.");
  }
}

function photoFailure(error: unknown): { reason: string; error: WorkspaceAccessError } {
  if (error instanceof WorkspaceAccessError) return { reason: error.status < 500 ? "invalid_photo" : "storage_unavailable", error };
  if (error instanceof ArtworkStorageError && error.kind === "conflict") return { reason: "content_conflict", error: new WorkspaceAccessError(409, "The retained inspection photo differs from this attempt. Select a new photo; earlier evidence is preserved.") };
  return { reason: "storage_unavailable", error: new WorkspaceAccessError(503, "The private inspection photo could not be retained and verified. Retry the same photo without changing it.") };
}

export function createSupplierPhotoService(configuration: {
  database: PrismaClient; storage: ArtworkStorage; inspect?: typeof inspectSupplierPhoto; now?: () => Date;
}) {
  const { database, storage } = configuration;
  const inspect = configuration.inspect ?? inspectSupplierPhoto;
  const clock = configuration.now ?? (() => new Date());
  function now() {
    const at = new Date(clock().getTime());
    if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server time is required.");
    return at;
  }
  async function failUpload(actor: WorkspaceActor, workspaceId: string, optionId: string, sampleId: string, photoId: string, operationId: string, reason: string) {
    try {
      await withSupplierSampleAccess(database, actor, workspaceId, optionId, sampleId, "edit", async (transaction) => {
        await transaction.supplierSamplePhoto.updateMany({ where: { id: photoId, workspaceId, optionId, sampleId, status: "processing", operationId }, data: { status: "failed", failureReason: reason, operationId: null, operationExpiresAt: null } });
      });
    } catch { /* Revoked permission or frozen evidence cannot mutate failure metadata. */ }
  }
  return {
    // A route must call this before consuming the bounded multipart stream.
    async authorizeUpload(actor: WorkspaceActor, workspaceId: string, optionId: string, sampleId: string) {
      await withSupplierSampleAccess(database, actor, workspaceId, optionId, sampleId, "edit", async () => undefined);
    },
    async upload(actor: WorkspaceActor, workspaceId: string, optionId: string, sampleId: string, value: unknown): Promise<SupplierSamplePhotoRecord> {
      await withSupplierSampleAccess(database, actor, workspaceId, optionId, sampleId, "edit", async () => undefined);
      const input = artworkFields(value, ["requestKey", "filename", "contentType", "bytes"]);
      const requestKey = artworkUuid(input.requestKey, "inspection photo request key");
      const filename = artworkText(input.filename, "Original inspection photo filename", 240);
      if (/[\\/\u0000-\u001f\u007f]/u.test(filename) || filename === "." || filename === "..") throw new WorkspaceAccessError(400, "Use a photo filename without a directory path or control characters.");
      if (input.contentType !== "image/png" && input.contentType !== "image/jpeg") throw new WorkspaceAccessError(400, "Upload a PNG or JPEG inspection photo.");
      if (!Buffer.isBuffer(input.bytes) || !input.bytes.length || input.bytes.length > SUPPLIER_PHOTO_MAX_BYTES) throw new WorkspaceAccessError(400, "Choose a complete PNG or JPEG inspection photo up to 10 MiB.");
      // A caller cannot mutate the supplied Buffer during asynchronous checking.
      const bytes = Buffer.from(input.bytes); const inputSha256 = sha(bytes);
      const contentType = input.contentType;
      const claim = await withSupplierSampleAccess(database, actor, workspaceId, optionId, sampleId, "edit", async (transaction) => {
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        const existing = await transaction.supplierSamplePhoto.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (existing) {
          if (existing.optionId !== optionId || existing.sampleId !== sampleId || existing.uploaderId !== person.id || existing.filename !== filename || existing.contentType !== contentType || existing.byteSize !== bytes.length || existing.inputSha256 !== inputSha256) throw new WorkspaceAccessError(409, "This request key belongs to another inspection photo. Retry the unchanged photo or select it again for a new upload.");
          if (existing.status === "completed") return { row: existing, operationId: null };
          if (existing.createdAt.getTime() + PHOTO_RECOVERY_MS <= at.getTime()) throw new WorkspaceAccessError(409, "This inspection photo attempt expired. Select the photo again to start a new upload.");
          if (existing.status === "processing" && existing.operationExpiresAt && existing.operationExpiresAt > at) throw new WorkspaceAccessError(409, "This inspection photo is being checked. Wait for it to finish, then retry the unchanged request.");
          const operationId = randomUUID();
          const row = await transaction.supplierSamplePhoto.update({ where: { id: existing.id }, data: { status: "processing", operationId, operationExpiresAt: new Date(at.getTime() + PHOTO_LEASE_MS), failureReason: null } });
          return { row, operationId };
        }
        const id = randomUUID(); const operationId = randomUUID();
        const row = await transaction.supplierSamplePhoto.create({ data: {
          id, workspaceId, optionId, sampleId, requestKey, filename, contentType, byteSize: bytes.length, inputSha256,
          objectKey: `supplier-sample-photos/${workspaceId}/${sampleId}/${id}/original`,
          uploaderId: person.id, uploaderName: person.name, createdAt: at,
          status: "processing", operationId, operationExpiresAt: new Date(at.getTime() + PHOTO_LEASE_MS),
        } });
        return { row, operationId };
      });
      if (!claim.operationId) return supplierPhotoRecord(claim.row);
      const operationId = claim.operationId;
      try {
        const metadata = await inspect(bytes);
        if (metadata.byteSize !== bytes.length || metadata.sha256 !== inputSha256 || metadata.contentType !== contentType || !Number.isSafeInteger(metadata.width) || !Number.isSafeInteger(metadata.height) || metadata.width < 1 || metadata.height < 1 || metadata.width * metadata.height > SUPPLIER_PHOTO_MAX_PIXELS) throw new WorkspaceAccessError(400, "The verified photo differs from the selected file's type, dimensions or byte length.");
        // Checking an image or waiting for storage never holds a database lock.
        await withSupplierSampleAccess(database, actor, workspaceId, optionId, sampleId, "edit", async (transaction) => {
          const row = await transaction.supplierSamplePhoto.findFirst({ where: { id: claim.row.id, workspaceId, optionId, sampleId } });
          if (!row || row.status !== "processing" || row.operationId !== operationId || !row.operationExpiresAt || row.operationExpiresAt <= now()) throw new WorkspaceAccessError(409, "A newer inspection photo attempt replaced this one. Retry the unchanged request.");
        });
        try { await storage.writeImmutable({ key: claim.row.objectKey, bytes, contentType }); }
        catch (error) { if (!(error instanceof ArtworkStorageError) || error.kind !== "conflict") throw error; }
        const retained = await storage.read(claim.row.objectKey, SUPPLIER_PHOTO_MAX_BYTES);
        if (retained.length !== bytes.length || sha(retained) !== inputSha256) throw new ArtworkStorageError("conflict");
        return await withSupplierSampleAccess(database, actor, workspaceId, optionId, sampleId, "edit", async (transaction) => {
          const row = await transaction.supplierSamplePhoto.findFirst({ where: { id: claim.row.id, workspaceId, optionId, sampleId } });
          if (!row) throw new WorkspaceAccessError(404, "Inspection photo not found in this sample.");
          if (row.status === "completed") return supplierPhotoRecord(row);
          const at = now();
          if (row.status !== "processing" || row.operationId !== operationId || !row.operationExpiresAt || row.operationExpiresAt <= at) throw new WorkspaceAccessError(409, "A newer inspection photo attempt replaced this one. Retry the unchanged request.");
          const saved = await transaction.supplierSamplePhoto.update({ where: { id: row.id }, data: {
            status: "completed", width: metadata.width, height: metadata.height, sha256: metadata.sha256,
            hasAlpha: metadata.hasAlpha, orientation: metadata.orientation, completedAt: at,
            operationId: null, operationExpiresAt: null, failureReason: null,
          } });
          return supplierPhotoRecord(saved);
        });
      } catch (error) {
        const failed = photoFailure(error); await failUpload(actor, workspaceId, optionId, sampleId, claim.row.id, operationId, failed.reason); throw failed.error;
      }
    },
    async download(actor: WorkspaceActor, workspaceId: string, optionId: string, sampleId: string, photoId: string) {
      const id = artworkUuid(photoId, "inspection photo ID");
      const selected = await withWorkspaceAccess(database, actor, workspaceId, "approvals:read", async (transaction, access) => {
        await assertSupplierPhotoRead(transaction, actor, access, optionId, sampleId, id);
        const row = await transaction.supplierSamplePhoto.findFirst({ where: { id, workspaceId, optionId, sampleId } });
        if (!row) throw new WorkspaceAccessError(404, "Inspection photo not found in this sample.");
        if (row.status !== "completed" || !row.sha256 || !row.width || !row.height) throw new WorkspaceAccessError(409, "This inspection photo has not completed. Retry its original upload.");
        return row;
      });
      let bytes: Buffer;
      try {
        bytes = await storage.read(selected.objectKey, SUPPLIER_PHOTO_MAX_BYTES);
        if (bytes.length !== selected.byteSize || sha(bytes) !== selected.sha256) throw new Error();
      } catch { throw new WorkspaceAccessError(503, "The private inspection photo could not be verified. Retry this download later."); }
      await withWorkspaceAccess(database, actor, workspaceId, "approvals:read", async (transaction, access) => {
        await assertSupplierPhotoRead(transaction, actor, access, optionId, sampleId, id);
      });
      return { bytes, filename: selected.filename, contentType: selected.contentType as ArtworkContentType, sha256: selected.sha256! };
    },
  };
}
