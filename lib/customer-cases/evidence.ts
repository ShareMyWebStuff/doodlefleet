import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { CustomerCaseEvidence, Prisma, PrismaClient } from "@/generated/prisma/client";
import type { ArtworkContentType } from "@/lib/artwork/config";
import { artworkFields, artworkText, artworkUuid } from "@/lib/artwork/policy";
import { ArtworkStorageError, type ArtworkStorage } from "@/lib/artwork/storage";
import { inspectSupplierPhoto, SUPPLIER_PHOTO_MAX_BYTES, SUPPLIER_PHOTO_MAX_PIXELS, type SupplierPhotoMetadata } from "@/lib/suppliers/photos";
import { getVerifiedWorkspaceActor, lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { getCustomerCaseInTransaction, getCustomerReplacementReviewAccess } from "./access";
import { customerCaseEvent, customerCaseMutationSource } from "./service";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import type { ActivityOutcome } from "@/lib/governance/policy";

export const CUSTOMER_CASE_EVIDENCE_MAX_BYTES = SUPPLIER_PHOTO_MAX_BYTES;
export const CUSTOMER_CASE_EVIDENCE_MAX_PIXELS = SUPPLIER_PHOTO_MAX_PIXELS;
export const CASE_EVIDENCE_MAX_BYTES = CUSTOMER_CASE_EVIDENCE_MAX_BYTES;
export const CUSTOMER_CASE_EVIDENCE_LEASE_MS = 180_000;
export const CUSTOMER_CASE_EVIDENCE_RECOVERY_MS = 86_400_000;
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export type CustomerCaseEvidenceMetadata = SupplierPhotoMetadata;
export type CustomerCaseEvidenceRecord = {
  id: string; caseId: string; status: string; filename: string; contentType: string; byteSize: number;
  width: number | null; height: number | null; sha256: string | null; hasAlpha: boolean | null; orientation: number | null;
  uploader: { id: string; name: string }; createdAt: Date; completedAt: Date | null; failureReason: string | null;
};
/** A case photo is independent of artwork/supplier permissions. Only safe
 * metadata is rendered; neither its private key nor a storage capability is
 * returned to a client or attached to a buyer reply automatically. */
export function customerCaseEvidenceRecord(row: CustomerCaseEvidence): CustomerCaseEvidenceRecord {
  return { id: row.id, caseId: row.caseId, status: row.status, filename: row.filename, contentType: row.contentType, byteSize: row.byteSize, width: row.width, height: row.height, sha256: row.sha256, hasAlpha: row.hasAlpha, orientation: row.orientation, uploader: { id: row.uploaderId, name: row.uploaderName }, createdAt: row.createdAt, completedAt: row.completedAt, failureReason: row.failureReason };
}
export async function inspectCustomerCaseEvidence(bytes: Buffer): Promise<CustomerCaseEvidenceMetadata> {
  // Reuse the existing bounded single-image decoder, including its signature,
  // EXIF orientation, complete-pixel decode and exact-original checksum checks.
  try { return await inspectSupplierPhoto(bytes); }
  catch { throw new WorkspaceAccessError(400, "Choose a complete PNG or JPEG case photo up to 10 MiB and 50 million pixels. Renaming another file does not change its type."); }
}
function uploadFailure(error: unknown) {
  if (error instanceof WorkspaceAccessError) return { reason: error.status < 500 ? "invalid_photo" : "storage_unavailable", error };
  if (error instanceof ArtworkStorageError && error.kind === "conflict") return { reason: "content_conflict", error: new WorkspaceAccessError(409, "The retained case photo differs from this upload. Select a new file attempt; earlier evidence is preserved.") };
  return { reason: "storage_unavailable", error: new WorkspaceAccessError(503, "The private case photo could not be retained and verified. Retry the unchanged photo; earlier evidence is preserved.") };
}

export function createCustomerCaseEvidenceService(configuration: { database: PrismaClient; storage: ArtworkStorage; inspect?: typeof inspectCustomerCaseEvidence; now?: () => Date }) {
  const { database, storage } = configuration, inspect = configuration.inspect ?? inspectCustomerCaseEvidence;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "Use a valid server time."); return at; }
  async function scoped<T>(actor: WorkspaceActor, workspaceId: string, caseId: string, work: (tx: Prisma.TransactionClient) => Promise<T>, mutation = false, requireOpen = mutation) {
    return database.$transaction(async (tx) => { await lockWorkspace(tx, workspaceId); const current = await getCustomerCaseInTransaction(tx, actor, workspaceId, caseId, now()); if (requireOpen && current.customerCase.status === "resolved") throw new WorkspaceAccessError(409, "Reopen this resolved case before adding or retrying evidence."); if (mutation) await customerCaseMutationSource(tx, workspaceId, actor.id, now()); return work(tx); });
  }
  async function failed(actor: WorkspaceActor, workspaceId: string, caseId: string, evidenceId: string, operationId: string, reason: string) {
    try { await scoped(actor, workspaceId, caseId, async (tx) => { await tx.customerCaseEvidence.updateMany({ where: { id: evidenceId, workspaceId, caseId, status: "processing", operationId }, data: { status: "failed", failureReason: reason, operationId: null, operationExpiresAt: null } }); }, true); }
    catch { /* A revoked grant cannot mutate even failure metadata. Lease expiry permits a later authorised retry. */ }
  }
  async function ready(tx: Prisma.TransactionClient, workspaceId: string, caseId: string, id: string) {
    const row = await tx.customerCaseEvidence.findFirst({ where: { id, workspaceId, caseId } });
    if (!row) throw new WorkspaceAccessError(404, "Evidence not found in this case.");
    if (row.status !== "completed" || !row.sha256 || !row.width || !row.height || row.byteSize < 1 || row.byteSize > CUSTOMER_CASE_EVIDENCE_MAX_BYTES || !["image/png", "image/jpeg"].includes(row.contentType)) throw new WorkspaceAccessError(409, "This case photo is incomplete. Retry its unchanged upload before using it as evidence.");
    return row;
  }
  async function download(actor: WorkspaceActor, workspaceId: string, caseValue: string, evidenceValue: string, revisionValue?: string) {
    const caseId = artworkUuid(caseValue, "case ID"), evidenceId = artworkUuid(evidenceValue, "case evidence ID"), revisionId = revisionValue === undefined ? undefined : artworkUuid(revisionValue, "replacement revision ID");
    async function select(outcome?:ActivityOutcome) {
      if (revisionId === undefined) return scoped(actor, workspaceId, caseId, async (tx) => {
        const row=await ready(tx,workspaceId,caseId,evidenceId);
        if(outcome){const person=await getVerifiedWorkspaceActor(tx,actor);await appendGovernanceAudit(tx,{workspaceId,actor:person,action:"private_case_evidence_download",subjectType:"case_evidence",subjectId:evidenceId,version:evidenceId,outcome,at:now()});}
        return row;
      });
      return database.$transaction(async (tx) => {
        await lockWorkspace(tx, workspaceId);
        const review = await getCustomerReplacementReviewAccess(tx, actor, workspaceId, caseId, revisionId, now());
        if (!review.evidenceIds.includes(evidenceId)) throw new WorkspaceAccessError(404, "This photo is not part of the exact replacement version you may review.");
        const row=await ready(tx,workspaceId,caseId,evidenceId);
        if(outcome){const person=await getVerifiedWorkspaceActor(tx,actor);await appendGovernanceAudit(tx,{workspaceId,actor:person,action:"private_case_evidence_download",subjectType:"case_evidence",subjectId:evidenceId,version:revisionId,outcome,at:now()});}
        return row;
      });
    }
    const selected = await select(); let bytes: Buffer;
    try { bytes = await storage.read(selected.objectKey, CUSTOMER_CASE_EVIDENCE_MAX_BYTES); if (bytes.length !== selected.byteSize || sha(bytes) !== selected.sha256) throw new Error(); }
    catch { await select("failed");throw new WorkspaceAccessError(503, "The private case photo could not be verified. Retry this download later."); }
    // File I/O holds no database lock. A fresh grant/assignment check after the
    // read catches membership or exact-review revocation while it was in flight.
    const current = await select("confirmed");
    if (current.id !== selected.id || current.objectKey !== selected.objectKey || current.sha256 !== selected.sha256 || current.byteSize !== selected.byteSize) throw new WorkspaceAccessError(409, "The case photo reference changed. Reopen the exact evidence record.");
    return { bytes, filename: selected.filename, contentType: selected.contentType as ArtworkContentType, sha256: selected.sha256! };
  }
  return {
    async authorizeUpload(actor: WorkspaceActor, workspaceId: string, caseValue: string) {
      await scoped(actor, workspaceId, artworkUuid(caseValue, "case ID"), async () => undefined, false, true);
    },
    async upload(actor: WorkspaceActor, workspaceId: string, caseValue: string, value: unknown): Promise<CustomerCaseEvidenceRecord> {
      const caseId = artworkUuid(caseValue, "case ID"); await scoped(actor, workspaceId, caseId, async () => undefined, false, true);
      const input = artworkFields(value, ["requestKey", "filename", "contentType", "bytes"]), requestKey = artworkUuid(input.requestKey, "case photo request key"), filename = artworkText(input.filename, "Original case photo filename", 240);
      if (/[\\/\u0000-\u001f\u007f]/u.test(filename) || filename === "." || filename === "..") throw new WorkspaceAccessError(400, "Use a photo filename without a directory path or control characters.");
      if (input.contentType !== "image/png" && input.contentType !== "image/jpeg") throw new WorkspaceAccessError(400, "Upload a PNG or JPEG case photo.");
      if (!Buffer.isBuffer(input.bytes) || input.bytes.length < 1 || input.bytes.length > CUSTOMER_CASE_EVIDENCE_MAX_BYTES) throw new WorkspaceAccessError(400, "Choose a complete PNG or JPEG case photo up to 10 MiB.");
      const bytes = Buffer.from(input.bytes), inputSha256 = sha(bytes), contentType = input.contentType;
      const claim = await scoped(actor, workspaceId, caseId, async (tx) => {
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now(), existing = await tx.customerCaseEvidence.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (existing) {
          if (existing.caseId !== caseId || existing.uploaderId !== person.id || existing.filename !== filename || existing.contentType !== contentType || existing.byteSize !== bytes.length || existing.inputSha256 !== inputSha256) throw new WorkspaceAccessError(409, "This retry key belongs to a different case photo. Retry the unchanged file or select it again for a new upload.");
          if (existing.status === "completed") return { row: existing, operationId: null };
          if (existing.createdAt.getTime() + CUSTOMER_CASE_EVIDENCE_RECOVERY_MS <= at.getTime()) throw new WorkspaceAccessError(409, "This case photo attempt expired. Select it again to start a new upload.");
          if (existing.status === "processing" && existing.operationExpiresAt && existing.operationExpiresAt > at) throw new WorkspaceAccessError(409, "This case photo is being checked. Wait, then retry the unchanged upload.");
          const operationId = randomUUID(), row = await tx.customerCaseEvidence.update({ where: { id: existing.id }, data: { status: "processing", operationId, operationExpiresAt: new Date(at.getTime() + CUSTOMER_CASE_EVIDENCE_LEASE_MS), failureReason: null } });
          return { row, operationId };
        }
        const id = randomUUID(), operationId = randomUUID(), row = await tx.customerCaseEvidence.create({ data: { id, workspaceId, caseId, requestKey, filename, contentType, byteSize: bytes.length, inputSha256, objectKey: `case-evidence/${workspaceId}/${caseId}/${id}/original`, uploaderId: person.id, uploaderName: person.name, status: "processing", operationId, operationExpiresAt: new Date(at.getTime() + CUSTOMER_CASE_EVIDENCE_LEASE_MS), createdAt: at } });
        return { row, operationId };
      }, true);
      if (!claim.operationId) return customerCaseEvidenceRecord(claim.row);
      const operationId = claim.operationId;
      try {
        const metadata = await inspect(bytes);
        if (metadata.contentType !== contentType || metadata.byteSize !== bytes.length || metadata.sha256 !== inputSha256 || !Number.isSafeInteger(metadata.width) || !Number.isSafeInteger(metadata.height) || metadata.width < 1 || metadata.height < 1 || metadata.width * metadata.height > CUSTOMER_CASE_EVIDENCE_MAX_PIXELS || typeof metadata.hasAlpha !== "boolean" || !Number.isSafeInteger(metadata.orientation) || metadata.orientation < 1 || metadata.orientation > 8) throw new WorkspaceAccessError(400, "The fully decoded case photo does not match the selected file's type, size or dimensions.");
        await scoped(actor, workspaceId, caseId, async (tx) => { const row = await tx.customerCaseEvidence.findFirst({ where: { id: claim.row.id, workspaceId, caseId } }); if (!row || row.status !== "processing" || row.operationId !== operationId || !row.operationExpiresAt || row.operationExpiresAt <= now()) throw new WorkspaceAccessError(409, "A newer case photo attempt replaced this upload. Retry the unchanged request."); }, false, true);
        try { await storage.writeImmutable({ key: claim.row.objectKey, bytes, contentType }); }
        catch (error) { if (!(error instanceof ArtworkStorageError) || error.kind !== "conflict") throw error; }
        const retained = await storage.read(claim.row.objectKey, CUSTOMER_CASE_EVIDENCE_MAX_BYTES);
        if (retained.length !== bytes.length || sha(retained) !== inputSha256) throw new ArtworkStorageError("conflict");
        return await scoped(actor, workspaceId, caseId, async (tx) => {
          const row = await tx.customerCaseEvidence.findFirst({ where: { id: claim.row.id, workspaceId, caseId } }); if (!row) throw new WorkspaceAccessError(404, "Evidence not found in this case.");
          if (row.status === "completed") return customerCaseEvidenceRecord(row);
          const at = now(); if (row.status !== "processing" || row.operationId !== operationId || !row.operationExpiresAt || row.operationExpiresAt <= at) throw new WorkspaceAccessError(409, "A newer case photo attempt replaced this upload. Retry the unchanged request.");
          const saved = await tx.customerCaseEvidence.update({ where: { id: row.id }, data: { status: "completed", width: metadata.width, height: metadata.height, sha256: metadata.sha256, hasAlpha: metadata.hasAlpha, orientation: metadata.orientation, completedAt: at, operationId: null, operationExpiresAt: null, failureReason: null } });
          const person = await getVerifiedWorkspaceActor(tx, actor);
          await customerCaseEvent(tx, { workspaceId, caseId, event: "evidence_added", actorId: person.id, actorName: person.name, data: { evidenceId: saved.id, filename: saved.filename, sha256: saved.sha256 }, at });
          return customerCaseEvidenceRecord(saved);
        }, true);
      } catch (error) { const result = uploadFailure(error); await failed(actor, workspaceId, caseId, claim.row.id, operationId, result.reason); throw result.error; }
    },
    download(actor: WorkspaceActor, workspaceId: string, caseId: string, evidenceId: string) { return download(actor, workspaceId, caseId, evidenceId); },
    downloadForProposal(actor: WorkspaceActor, workspaceId: string, caseId: string, revisionId: string, evidenceId: string) { return download(actor, workspaceId, caseId, evidenceId, revisionId); },
  };
}
