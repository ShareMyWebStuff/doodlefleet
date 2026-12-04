import "server-only";
import { captureBrandGuideUseInTransaction, readBrandGuideContextInTransaction } from "@/lib/brand-guides/work";
import { impactAvailable } from "@/lib/catalogue-impact/data";

import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ARTWORK_CONTENT_TYPES, ARTWORK_MAX_BYTES, ARTWORK_UPLOAD_SECONDS, type ArtworkContentType } from "@/lib/artwork/config";
import { ArtworkImageError, validateArtworkImage } from "@/lib/artwork/image";
import { ArtworkStorageError, type ArtworkStorage } from "@/lib/artwork/storage";
import { artworkFields, artworkId, artworkInteger, artworkText, artworkUuid, missingArtworkRights, normalizeArtworkRights, type ArtworkRightsContent } from "@/lib/artwork/policy";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { appendGovernanceAudit } from "@/lib/governance/audit";

const rightsInclude = { brief: { select: { id: true, title: true } } } as const;
const versionInclude = { rightsRevisions: { include: rightsInclude, orderBy: { revision: "desc" as const } } } as const;
type StoredRights = Prisma.ArtworkRightsRevisionGetPayload<{ include: typeof rightsInclude }>;
type StoredVersion = Prisma.ArtworkVersionGetPayload<{ include: typeof versionInclude }>;
export type ArtworkRightsRecord = ArtworkRightsContent & { revision: number; status: "draft" | "reviewed"; missing: string[]; actorId: string; actorName: string; createdAt: Date; brief: { id: string; title: string } | null };
export type ArtworkVersionRecord = { id: string; number: number; filename: string; contentType: ArtworkContentType; byteSize: number; width: number; height: number; sha256: string; hasAlpha: boolean; createdAt: Date; uploader: { id: string; name: string }; rights: ArtworkRightsRecord | null; rightsHistory: ArtworkRightsRecord[] };
function rightsRecord(row: StoredRights): ArtworkRightsRecord {
  const rights = normalizeArtworkRights(row.content);
  return { ...rights, revision: row.revision, status: row.status as "draft" | "reviewed", missing: missingArtworkRights(rights), actorId: row.actorId, actorName: row.actorName, createdAt: row.createdAt, brief: row.brief };
}
function versionRecord(row: StoredVersion): ArtworkVersionRecord {
  return { id: row.id, number: row.number, filename: row.filename, contentType: row.contentType as ArtworkContentType, byteSize: row.byteSize, width: row.width, height: row.height, sha256: row.sha256, hasAlpha: row.hasAlpha, createdAt: row.createdAt, uploader: { id: row.uploaderId, name: row.uploaderName }, rights: row.rightsRevisions[0] ? rightsRecord(row.rightsRevisions[0]) : null, rightsHistory: row.rightsRevisions.map(rightsRecord) };
}
async function artwork(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
  const head = await impactAvailable(tx);
  const row = await tx.artwork.findFirst({ where: { id: artworkId(id), workspaceId }, select: { id: true, title: true, ...(head ? { currentVersionId: true } : {}), createdAt: true, updatedAt: true } });
  if (!row) throw new WorkspaceAccessError(404, "Artwork not found."); return { ...row, currentVersionId: head ? (row as { currentVersionId?: string | null }).currentVersionId ?? null : null };
}
async function version(tx: Prisma.TransactionClient, workspaceId: string, artworkId: string, id: string) {
  const row = await tx.artworkVersion.findFirst({ where: { id: artworkUuid(id, "version ID"), workspaceId, artworkId }, include: versionInclude });
  if (!row) throw new WorkspaceAccessError(404, "Artwork version not found."); return row;
}
function safeFailure(error: unknown): { reason: string; error: WorkspaceAccessError } {
  if (error instanceof ArtworkImageError) return { reason: "invalid_file", error: new WorkspaceAccessError(400, error.message) };
  if (error instanceof ArtworkStorageError && error.kind === "missing") return { reason: "upload_incomplete", error: new WorkspaceAccessError(409, "The private upload has not arrived. Upload the file and retry completion.") };
  if (error instanceof ArtworkStorageError && error.kind === "too_large") return { reason: "invalid_file", error: new WorkspaceAccessError(400, "The artwork exceeds the 100 MiB upload limit.") };
  if (error instanceof ArtworkStorageError && error.kind === "conflict") return { reason: "version_conflict", error: new WorkspaceAccessError(409, "This upload's retained bytes differ from its immutable version. Start a new upload attempt.") };
  return { reason: "storage_unavailable", error: new WorkspaceAccessError(503, "Private artwork storage could not complete this request. Retry without replacing the current master.") };
}
function sameRights(left: Prisma.JsonValue, right: ArtworkRightsContent) { return JSON.stringify(normalizeArtworkRights(left)) === JSON.stringify(right); }

export function createArtworkService(configuration: { database: PrismaClient; storage: ArtworkStorage; inspect?: typeof validateArtworkImage; now?: () => Date }) {
  const { database, storage } = configuration;
  const inspect = configuration.inspect ?? validateArtworkImage;
  const clock = configuration.now ?? (() => new Date());
  function now() { const at = new Date(clock().getTime()); if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server time is required."); return at; }
  async function failUpload(actor: WorkspaceActor, workspaceId: string, uploadId: string, operationId: string | null, reason: string) {
    try { await withWorkspaceAccess(database, actor, workspaceId, "artwork:upload", async (tx) => {
      await tx.artworkUpload.updateMany({ where: { id: uploadId, workspaceId, status: { not: "completed" }, ...(operationId ? { operationId } : { operationId: null }) }, data: { status: "failed", failureReason: reason, operationId: null, operationExpiresAt: null } });
    }); } catch { /* A revoked grant cannot mutate even failure metadata. The expired lease remains retryable. */ }
  }
  return {
    async list(actor: WorkspaceActor, workspaceId: string, input: { q?: string; page?: number | string } = {}) {
      const q = input.q === undefined || input.q === "" ? "" : artworkText(input.q, "Search title");
      const pageValue = typeof input.page === "string" && /^\d+$/u.test(input.page) ? Number(input.page) : input.page ?? 1;
      const page = artworkInteger(pageValue, "page", 1_000_000, 1);
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async (tx, access) => {
        const where = { workspaceId, ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}) };
        const total = await tx.artwork.count({ where });
        const head = await impactAvailable(tx);
        const rows = await tx.artwork.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: (page - 1) * 20, take: 20, select: { id: true, title: true, createdAt: true, updatedAt: true, ...(head ? { currentVersion: { include: versionInclude } } : {}), versions: { orderBy: { number: "desc" }, take: 1, include: versionInclude }, _count: { select: { uploads: { where: { status: { not: "completed" } } } } } } });
        return { access, total, page, pages: Math.max(1, Math.ceil(total / 20)), items: rows.map((row) => { const current = (row as unknown as { currentVersion?: StoredVersion | null }).currentVersion ?? row.versions[0]; return { id: row.id, title: row.title, createdAt: row.createdAt, updatedAt: row.updatedAt, currentVersion: current ? versionRecord(current) : null, incompleteUploads: row._count.uploads }; }) };
      });
    },
    async get(actor: WorkspaceActor, workspaceId: string, id: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async (tx, access) => {
        const item = await artwork(tx, workspaceId, id);
        const versions = await tx.artworkVersion.findMany({ where: { artworkId: item.id, workspaceId }, orderBy: { number: "desc" }, include: versionInclude });
        const uploads = await tx.artworkUpload.findMany({ where: { artworkId: item.id, workspaceId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 });
        const briefs = await tx.brandBrief.findMany({ where: { workspaceId }, select: { id: true, title: true }, orderBy: [{ title: "asc" }, { id: "asc" }], take: 100 });
        const brandGuide = await readBrandGuideContextInTransaction(tx, workspaceId, { subjectKind: "artwork", subjectId: id });
        const selected = item.currentVersionId ? versions.find((version) => version.id === item.currentVersionId) : versions[0];
        return { access, brandGuide, artwork: item, currentVersion: selected ? versionRecord(selected) : null, versions: versions.map(versionRecord), uploads: uploads.map((row) => ({ id: row.id, status: row.status === "pending" && row.expiresAt <= now() ? "interrupted" : row.status, filename: row.filename, byteSize: row.byteSize, contentType: row.contentType, createdAt: row.createdAt, expiresAt: row.expiresAt, failureReason: row.failureReason, versionId: row.versionId, canComplete: row.status !== "completed" && row.uploaderId === actor.id && row.createdAt.getTime() + 86_400_000 > now().getTime() })), briefs, permissions: { canUpload: true, canEditRights: true, canReviewRights: access.role === "owner" } };
      });
    },
    async beginUpload(actor: WorkspaceActor, workspaceId: string, value: unknown) {
      const input = artworkFields(value, ["requestKey", "title", "artworkId", "filename", "contentType", "byteSize"]);
      const requestKey = artworkUuid(input.requestKey, "upload request key");
      const filename = artworkText(input.filename, "Original filename", 240);
      if (/[\\/\r\n]/u.test(filename) || filename === "." || filename === "..") throw new WorkspaceAccessError(400, "Use the original filename without a directory path.");
      if (!(ARTWORK_CONTENT_TYPES as readonly unknown[]).includes(input.contentType)) throw new WorkspaceAccessError(400, "Upload a PNG or JPEG master.");
      const contentType = input.contentType as ArtworkContentType;
      const byteSize = artworkInteger(input.byteSize, "file byte size", ARTWORK_MAX_BYTES, 1);
      const id = input.artworkId === undefined ? null : artworkId(input.artworkId);
      if (id && input.title !== undefined) throw new WorkspaceAccessError(400, "A replacement upload keeps the existing artwork title.");
      const title = id ? null : artworkText(input.title, "Artwork title");
      const claim = await withWorkspaceAccess(database, actor, workspaceId, "artwork:upload", async (tx) => {
        const current = await getVerifiedWorkspaceActor(tx, actor); const at = now();
        const existing = await tx.artworkUpload.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } }, include: { artwork: { select: { title: true } } } });
        if (existing) {
          if (existing.uploaderId !== current.id || existing.filename !== filename || existing.contentType !== contentType || existing.byteSize !== byteSize || (id ? existing.artworkId !== id : existing.artwork.title !== title)) throw new WorkspaceAccessError(409, "This request key already belongs to a different upload.");
          if (existing.status === "completed" || existing.expiresAt <= at || existing.status === "processing") throw new WorkspaceAccessError(409, "This upload has already progressed or expired. Open the artwork or start a new upload attempt.");
          return existing;
        }
        const item = id ? await artwork(tx, workspaceId, id) : await tx.artwork.create({ data: { workspaceId, title: title!, creatorId: current.id, creatorName: current.name, createdAt: at, updatedAt: at }, select: { id: true } });
        const uploadId = randomUUID(); const versionId = randomUUID();
        return tx.artworkUpload.create({ data: { id: uploadId, artworkId: item.id, workspaceId, requestKey, versionId, stagingKey: `artwork-staging/${workspaceId}/${item.id}/${uploadId}/${randomUUID()}`, finalKey: `artwork-versions/${workspaceId}/${item.id}/${versionId}/${randomUUID()}`, filename, contentType, byteSize, uploaderId: current.id, uploaderName: current.name, createdAt: at, expiresAt: new Date(at.getTime() + ARTWORK_UPLOAD_SECONDS * 1000) } });
      });
      try {
        const upload = await storage.signUpload({ key: claim.stagingKey, contentType, byteSize, expiresInSeconds: Math.max(1, Math.min(ARTWORK_UPLOAD_SECONDS, Math.floor((claim.expiresAt.getTime() - now().getTime()) / 1000))) });
        await withWorkspaceAccess(database, actor, workspaceId, "artwork:upload", async () => undefined);
        return { artworkId: claim.artworkId, uploadId: claim.id, versionId: claim.versionId, expiresAt: claim.expiresAt, upload };
      } catch (error) {
        if (error instanceof WorkspaceAccessError) throw error;
        const failed = safeFailure(error); await failUpload(actor, workspaceId, claim.id, null, failed.reason); throw failed.error;
      }
    },
    async completeUpload(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<ArtworkVersionRecord> {
      const input = artworkFields(value, ["uploadId"]); const uploadId = artworkUuid(input.uploadId, "upload ID");
      const claim = await withWorkspaceAccess(database, actor, workspaceId, "artwork:upload", async (tx) => {
        await artwork(tx, workspaceId, id);
        const upload = await tx.artworkUpload.findFirst({ where: { id: uploadId, artworkId: id, workspaceId } });
        if (!upload) throw new WorkspaceAccessError(404, "Artwork upload not found.");
        if (upload.status === "completed") return { completed: versionRecord(await version(tx, workspaceId, id, upload.versionId)), upload, operationId: null };
        if (upload.uploaderId !== actor.id) throw new WorkspaceAccessError(403, "Only the person who started this upload can complete it.");
        const at = now();
        if (upload.createdAt.getTime() + 86_400_000 <= at.getTime()) throw new WorkspaceAccessError(409, "This incomplete upload expired. Start a new upload attempt.");
        if (upload.status === "processing" && upload.operationExpiresAt && upload.operationExpiresAt > at) throw new WorkspaceAccessError(409, "This upload is being validated. Refresh the artwork before retrying.");
        const operationId = randomUUID();
        await tx.artworkUpload.update({ where: { id: upload.id }, data: { status: "processing", failureReason: null, operationId, operationExpiresAt: new Date(at.getTime() + 300_000) } });
        return { completed: null, upload, operationId };
      });
      if (claim.completed) return claim.completed;
      const upload = claim.upload;
      try {
        const bytes = await storage.read(upload.stagingKey, ARTWORK_MAX_BYTES);
        const metadata = await inspect(bytes, upload.contentType);
        if (metadata.byteSize !== upload.byteSize) throw new ArtworkImageError("The stored master size differs from the selected file. Start a new upload with the complete file.");
        try { await storage.writeImmutable({ key: upload.finalKey, bytes, contentType: metadata.contentType }); }
        catch (error) {
          if (!(error instanceof ArtworkStorageError) || error.kind !== "conflict") throw error;
          const retained = await storage.read(upload.finalKey, ARTWORK_MAX_BYTES);
          if (retained.length !== bytes.length || createHash("sha256").update(retained).digest("hex") !== metadata.sha256) throw error;
        }
        return await withWorkspaceAccess(database, actor, workspaceId, "artwork:upload", async (tx) => {
          const latest = await tx.artworkUpload.findFirst({ where: { id: upload.id, artworkId: id, workspaceId } });
          if (!latest) throw new WorkspaceAccessError(404, "Artwork upload not found.");
          if (latest.status === "completed") return versionRecord(await version(tx, workspaceId, id, latest.versionId));
          if (latest.operationId !== claim.operationId || latest.status !== "processing" || !latest.operationExpiresAt || latest.operationExpiresAt <= now()) throw new WorkspaceAccessError(409, "A newer completion attempt is in progress. Refresh before retrying.");
          const previous = await tx.artworkVersion.findFirst({ where: { artworkId: id, workspaceId }, orderBy: { number: "desc" }, select: { number: true } }); const at = now();
          const completed = await tx.artworkVersion.create({ data: { id: upload.versionId, artworkId: id, workspaceId, uploadId: upload.id, number: (previous?.number ?? 0) + 1, objectKey: upload.finalKey, filename: upload.filename, ...metadata, uploaderId: upload.uploaderId, uploaderName: upload.uploaderName, createdAt: at }, include: versionInclude });
          await tx.artworkUpload.update({ where: { id: upload.id }, data: { status: "completed", failureReason: null, operationId: null, operationExpiresAt: null, completedAt: at } });
          // Uploading another immutable master prepares a candidate. Only an
          // impact-confirmed replacement may adopt it over an existing head.
          if (await impactAvailable(tx)) await tx.artwork.updateMany({ where: { id, workspaceId, currentVersionId: null }, data: { currentVersionId: completed.id } });
          await tx.artwork.update({ where: { id }, data: { updatedAt: at }, select: { id: true } });
          return versionRecord(completed);
        });
      } catch (error) {
        if (error instanceof WorkspaceAccessError) throw error;
        const failed = safeFailure(error); await failUpload(actor, workspaceId, upload.id, claim.operationId, failed.reason); throw failed.error;
      }
    },
    async saveRights(actor: WorkspaceActor, workspaceId: string, id: string, versionId: string, value: unknown): Promise<ArtworkRightsRecord> {
      const input = artworkFields(value, ["revision", "rights", "review", "guideVersionId"]); const revision = artworkInteger(input.revision, "rights revision");
      const rights = normalizeArtworkRights(input.rights);
      if (input.review !== undefined && typeof input.review !== "boolean") throw new WorkspaceAccessError(400, "Choose whether to review this rights record.");
      return withWorkspaceAccess(database, actor, workspaceId, input.review ? "artwork:review" : "artwork:rights", async (tx) => {
        await artwork(tx, workspaceId, id); const stored = await version(tx, workspaceId, id, versionId); const current = stored.rightsRevisions[0];
        const person = await getVerifiedWorkspaceActor(tx, actor);
        if (rights.briefId && !await tx.brandBrief.findFirst({ where: { id: rights.briefId, workspaceId }, select: { id: true } })) throw new WorkspaceAccessError(400, "Choose a brand brief in this workspace.");
        if (current && sameRights(current.content, rights) && (!input.review || current.status === "reviewed")) return rightsRecord(current);
        if ((current?.revision ?? 0) !== revision) throw new WorkspaceAccessError(409, "The rights record changed. Refresh before saving.");
        if (input.review && missingArtworkRights(rights).length) throw new WorkspaceAccessError(400, "Complete the required rights fields before recording a rights review.");
        if (input.review) { const guide = await readBrandGuideContextInTransaction(tx, workspaceId, { subjectKind: "artwork", subjectId: id }); if ((guide.adopted?.id ?? null) !== (input.guideVersionId ?? null)) throw new WorkspaceAccessError(409, "This artwork's selected brand guide changed. Refresh and inspect it before reviewing the rights record."); }
        const at = now();
        const saved = await tx.artworkRightsRevision.create({ data: { versionId: stored.id, artworkId: id, workspaceId, revision: revision + 1, status: input.review ? "reviewed" : "draft", content: rights, briefId: rights.briefId, actorId: person.id, actorName: person.name, createdAt: at }, include: rightsInclude });
        if (input.review) await captureBrandGuideUseInTransaction(tx, { workspaceId, actorId: person.id, actorName: person.name, subjectKind: "artwork", subjectId: id, subjectVersion: `rights:${versionId}:${saved.revision}`, at });
        await tx.artwork.update({ where: { id }, data: { updatedAt: at }, select: { id: true } });
        return rightsRecord(saved);
      });
    },
    async download(actor: WorkspaceActor, workspaceId: string, id: string, versionId: string) {
      const selected = await withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async (tx) => { await artwork(tx, workspaceId, id); return version(tx, workspaceId, id, versionId); });
      let bytes: Buffer;
      try {
        bytes = await storage.read(selected.objectKey, ARTWORK_MAX_BYTES);
        if (bytes.length !== selected.byteSize || createHash("sha256").update(bytes).digest("hex") !== selected.sha256) throw new ArtworkStorageError("unavailable");
      } catch {
        await withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async (tx) => {
          const person=await getVerifiedWorkspaceActor(tx,actor);
          await appendGovernanceAudit(tx,{workspaceId,actor:person,action:"private_artwork_download",subjectType:"artwork",subjectId:id,version:versionId,outcome:"failed",at:now()});
        });
        throw new WorkspaceAccessError(503, "The retained artwork version could not be verified. Retry its download later.");
      }
      await withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async (tx) => {
        const person=await getVerifiedWorkspaceActor(tx,actor);
        await appendGovernanceAudit(tx,{workspaceId,actor:person,action:"private_artwork_download",subjectType:"artwork",subjectId:id,version:versionId,outcome:"confirmed",at:now()});
      });
      return { bytes, filename: selected.filename, contentType: selected.contentType as ArtworkContentType, sha256: selected.sha256 };
    },
  };
}
