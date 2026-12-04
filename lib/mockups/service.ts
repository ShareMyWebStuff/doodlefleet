import "server-only";
import { assertImpactReviewRequired } from "@/lib/catalogue-impact/guard";

import { createHash, randomUUID } from "node:crypto";
import type { MockupAsset, MockupTest, Prisma, PrismaClient } from "@/generated/prisma/client";
import { ARTWORK_CONTENT_TYPES, ARTWORK_MAX_BYTES, ARTWORK_UPLOAD_SECONDS, type ArtworkContentType } from "@/lib/artwork/config";
import { ArtworkStorageError, type ArtworkStorage } from "@/lib/artwork/storage";
import { type MockupOpening } from "@/lib/mockups/geometry";
import { inspectMockupSource, renderMockupPreview, MOCKUP_RENDERER_VERSION, MockupRenderError, MockupBusyError } from "@/lib/mockups/renderer";
import { canonicalMockupJson, mockupFields, mockupHash, mockupInteger, mockupOpenings, mockupOptionalId, mockupPage, mockupText, mockupUuid } from "@/lib/mockups/policy";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";

export type MockupSnapshot = { name: string; baseAssetId: string; overlayAssetId: string | null; openings: MockupOpening[] };
export type MockupAssetRecord = { id: string; kind: string; status: string; filename: string; contentType: string; byteSize: number; width: number | null; height: number | null; sha256: string | null; hasAlpha: boolean | null; orientation: number | null; uploader: { id: string; name: string }; createdAt: Date; completedAt: Date | null; expiresAt: Date; failureReason: string | null; canComplete: boolean; baseAssetId: string | null };
export type MockupTestRecord = { id: string; status: string; draftRevision: number; fingerprint: string; rendererVersion: string; createdAt: Date; completedAt: Date | null; failureReason: string | null; preview: { width: number; height: number; byteSize: number; sha256: string } | null; snapshot: MockupSnapshot };
export type MockupVersionRecord = { id: string; number: number; draftRevision: number; name: string; baseAssetId: string; overlayAssetId: string | null; openings: MockupOpening[]; testId: string; preview: { width: number; height: number; byteSize: number; sha256: string }; rendererVersion: string; actorName: string; createdAt: Date };
export type MockupDetail = {
  access: WorkspaceAccess;
  template: { id: string; name: string; revision: number; archivedAt: Date | null; createdAt: Date; updatedAt: Date };
  draft: { baseAssetId: string | null; overlayAssetId: string | null; openings: MockupOpening[] };
  assets: MockupAssetRecord[]; artworkVersions: { id: string; artworkId: string; artworkTitle: string; number: number; filename: string; width: number; height: number }[];
  currentTest: MockupTestRecord | null; versions: MockupVersionRecord[]; permissions: { canEdit: boolean };
};
// A synchronous editor test is deliberately bounded per Node process. This
// covers source reads as well as decoding/composition, before PP-017 batching.
let activeMockupTest = false;
function json<T>(value: unknown) { return JSON.parse(JSON.stringify(value)) as T; }
function sha(bytes: Buffer) { return createHash("sha256").update(bytes).digest("hex"); }
function assetRecord(row: MockupAsset, actorId: string, archived: boolean, at: Date): MockupAssetRecord {
  return { id: row.id, kind: row.kind, status: row.status === "pending" && row.expiresAt <= at ? "interrupted" : row.status, filename: row.filename, contentType: row.contentType, byteSize: row.byteSize, width: row.width, height: row.height, sha256: row.sha256, hasAlpha: row.hasAlpha, orientation: row.orientation, uploader: { id: row.uploaderId, name: row.uploaderName }, createdAt: row.createdAt, completedAt: row.completedAt, expiresAt: row.expiresAt, failureReason: row.failureReason, canComplete: !archived && row.status !== "completed" && row.uploaderId === actorId && row.createdAt.getTime() + 86_400_000 > at.getTime(), baseAssetId: row.baseAssetId };
}
function testRecord(row: MockupTest): MockupTestRecord { return { id: row.id, status: row.status, draftRevision: row.draftRevision, fingerprint: row.fingerprint, rendererVersion: row.rendererVersion, createdAt: row.createdAt, completedAt: row.completedAt, failureReason: row.failureReason, preview: row.status === "completed" && row.width && row.height && row.byteSize && row.sha256 ? { width: row.width, height: row.height, byteSize: row.byteSize, sha256: row.sha256 } : null, snapshot: json<MockupSnapshot>(row.snapshot) }; }
async function template(tx: Prisma.TransactionClient, workspaceId: string, value: string, editable = false) {
  const row = await tx.mockupTemplate.findFirst({ where: { id: mockupUuid(value, "template ID"), workspaceId } });
  if (!row) throw new WorkspaceAccessError(404, "Mockup template not found.");
  if (editable && row.archivedAt) throw new WorkspaceAccessError(409, "This template is archived. Its saved versions remain available, but it cannot be edited or selected for new work.");
  return row;
}
async function completedAsset(tx: Prisma.TransactionClient, workspaceId: string, templateId: string, id: string, kind: "base" | "overlay") {
  const row = await tx.mockupAsset.findFirst({ where: { id: mockupUuid(id, "source asset ID"), workspaceId, templateId, kind, status: "completed" } });
  if (!row || !row.width || !row.height || !row.sha256) throw new WorkspaceAccessError(400, `Choose a completed ${kind === "base" ? "room photograph" : "transparent overlay"} uploaded to this template.`);
  return row;
}
function revision(current: number, value: unknown) { if (mockupInteger(value, "draft revision", 2_147_483_647, 1) !== current) throw new WorkspaceAccessError(409, "The template draft changed. Refresh before saving, testing or archiving."); }
function alignment(base: MockupAsset, overlay: MockupAsset | null) { if (overlay && (base.width !== overlay.width || base.height !== overlay.height)) throw new WorkspaceAccessError(400, `Overlay size does not match the oriented room photograph (${base.width} × ${base.height}). Export a transparent PNG at those exact dimensions, including the same image orientation, and upload it again.`); }
async function checkArtworks(tx: Prisma.TransactionClient, workspaceId: string, openings: MockupOpening[]) {
  const ids = [...new Set(openings.flatMap((opening) => opening.placement.kind === "artwork" ? [opening.placement.versionId] : []))];
  const rows = ids.length ? await tx.artworkVersion.findMany({ where: { id: { in: ids }, workspaceId } }) : [];
  if (rows.length !== ids.length) throw new WorkspaceAccessError(400, "Choose artwork versions from this workspace for every named opening.");
  return rows;
}
async function snapshot(tx: Prisma.TransactionClient, workspaceId: string, row: Awaited<ReturnType<typeof template>>) {
  if (!row.baseAssetId) throw new WorkspaceAccessError(400, "Upload and select the room photograph before testing placement.");
  const base = await completedAsset(tx, workspaceId, row.id, row.baseAssetId, "base");
  const overlay = row.overlayAssetId ? await completedAsset(tx, workspaceId, row.id, row.overlayAssetId, "overlay") : null;
  alignment(base, overlay); const openings = mockupOpenings(row.openings, { width: base.width!, height: base.height! });
  if (!openings.length) throw new WorkspaceAccessError(400, "Add at least one named opening and its four inside corners before testing.");
  const artworks = await checkArtworks(tx, workspaceId, openings);
  return { snapshot: { name: row.name, baseAssetId: base.id, overlayAssetId: overlay?.id ?? null, openings } satisfies MockupSnapshot, base, overlay, artworks };
}
function failure(error: unknown): { reason: string; error: WorkspaceAccessError } {
  if (error instanceof ArtworkStorageError && error.kind === "missing") return { reason: "upload_incomplete", error: new WorkspaceAccessError(409, "The private source has not arrived. Upload the complete file, then retry.") };
  if (error instanceof ArtworkStorageError && error.kind === "conflict") return { reason: "content_conflict", error: new WorkspaceAccessError(409, "Retained private bytes differ from this attempt. Start a new upload or test instead of replacing the original.") };
  if (error instanceof ArtworkStorageError && error.kind === "too_large") return { reason: "too_large", error: new WorkspaceAccessError(400, "The private source or preview exceeds the supported size limit.") };
  return { reason: "storage_unavailable", error: new WorkspaceAccessError(503, "Private mockup storage could not finish this request. Retry; existing sources and saved versions remain available.") };
}

export function createMockupService(configuration: { database: PrismaClient; storage: ArtworkStorage; inspect?: typeof inspectMockupSource; render?: typeof renderMockupPreview; now?: () => Date }) {
  const { database, storage } = configuration; const inspect = configuration.inspect ?? inspectMockupSource; const render = configuration.render ?? renderMockupPreview;
  const clock = configuration.now ?? (() => new Date());
  function now() { const at = new Date(clock().getTime()); if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server time is required."); return at; }
  async function read(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, id: string): Promise<MockupDetail> {
    const row = await template(tx, access.id, id); const at = now();
    const versions = await tx.mockupTemplateVersion.findMany({ where: { templateId: row.id, workspaceId: access.id }, include: { test: true }, orderBy: { number: "desc" } });
    const sourceIds = [...new Set([row.baseAssetId, row.overlayAssetId, ...versions.flatMap((version) => [version.baseAssetId, version.overlayAssetId])].filter((value): value is string => Boolean(value)))];
    const selectedAssets = await tx.mockupAsset.findMany({ where: { workspaceId: access.id, templateId: row.id, id: { in: sourceIds } } });
    const recentAssets = await tx.mockupAsset.findMany({ where: { workspaceId: access.id, templateId: row.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 });
    const assets = [...new Map([...selectedAssets, ...recentAssets].map((asset) => [asset.id, asset])).values()];
    const tests = await tx.mockupTest.findMany({ where: { templateId: row.id, workspaceId: access.id, draftRevision: row.revision, rendererVersion: MOCKUP_RENDERER_VERSION }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 });
    const selectedVersionIds = [...new Set([json<MockupOpening[]>(row.openings), ...versions.map((version) => json<MockupOpening[]>(version.openings))].flatMap((openings) => openings.flatMap((opening) => opening.placement.kind === "artwork" ? [opening.placement.versionId] : [])))];
    const selectedChoices = selectedVersionIds.length ? await tx.artworkVersion.findMany({ where: { workspaceId: access.id, id: { in: selectedVersionIds } }, include: { artwork: { select: { title: true } } } }) : [];
    const recentChoices = await tx.artworkVersion.findMany({ where: { workspaceId: access.id }, include: { artwork: { select: { title: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 });
    const choices = [...new Map([...selectedChoices, ...recentChoices].map((version) => [version.id, version])).values()];
    return { access, template: { id: row.id, name: row.name, revision: row.revision, archivedAt: row.archivedAt, createdAt: row.createdAt, updatedAt: row.updatedAt }, draft: { baseAssetId: row.baseAssetId, overlayAssetId: row.overlayAssetId, openings: json<MockupOpening[]>(row.openings) }, assets: assets.map((asset) => assetRecord(asset, actor.id, Boolean(row.archivedAt), at)), artworkVersions: choices.map((version) => ({ id: version.id, artworkId: version.artworkId, artworkTitle: version.artwork.title, number: version.number, filename: version.filename, width: version.width, height: version.height })), currentTest: tests[0] ? testRecord(tests[0]) : null, versions: versions.map((version) => ({ id: version.id, number: version.number, draftRevision: version.draftRevision, name: version.name, baseAssetId: version.baseAssetId, overlayAssetId: version.overlayAssetId, openings: json<MockupOpening[]>(version.openings), testId: version.testId, preview: { width: version.test.width!, height: version.test.height!, byteSize: version.test.byteSize!, sha256: version.test.sha256! }, rendererVersion: version.rendererVersion, actorName: version.actorName, createdAt: version.createdAt })), permissions: { canEdit: !row.archivedAt } };
  }
  async function failAsset(actor: WorkspaceActor, workspaceId: string, assetId: string, operationId: string | null, reason: string) {
    try { await withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx) => { await tx.mockupAsset.updateMany({ where: { id: assetId, workspaceId, status: { not: "completed" }, operationId }, data: { status: "failed", failureReason: reason, operationId: null, operationExpiresAt: null } }); }); } catch { /* Revocation cannot mutate provenance, including failure state. */ }
  }
  return {
    async create(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<MockupDetail> {
      const input = mockupFields(value, ["requestKey", "name"]); const requestKey = mockupUuid(input.requestKey, "template request key"); const name = mockupText(input.name, "Template name");
      return withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx, access) => {
        const existing = await tx.mockupTemplate.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (existing) { if (existing.creatorId !== actor.id || existing.name !== name) throw new WorkspaceAccessError(409, "This request key belongs to another template."); return read(tx, access, actor, existing.id); }
        const person = await getVerifiedWorkspaceActor(tx, actor); const at = now();
        const row = await tx.mockupTemplate.create({ data: { workspaceId, name, requestKey, creatorId: person.id, creatorName: person.name, createdAt: at, updatedAt: at } });
        return read(tx, access, actor, row.id);
      });
    },
    async list(actor: WorkspaceActor, workspaceId: string, input: { page?: number | string; archived?: boolean } = {}) {
      const page = mockupPage(input.page); if (input.archived !== undefined && typeof input.archived !== "boolean") throw new WorkspaceAccessError(400, "Choose active or archived templates.");
      return withWorkspaceAccess(database, actor, workspaceId, "mockups:read", async (tx, access) => {
        const where = { workspaceId, archivedAt: input.archived ? { not: null } : null };
        const total = await tx.mockupTemplate.count({ where });
        const rows = await tx.mockupTemplate.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 20, take: 20, include: { versions: { orderBy: { number: "desc" }, take: 1 }, tests: { where: { status: "completed" }, orderBy: [{ completedAt: "desc" }, { id: "desc" }], take: 1 } } });
        return { access, total, page, pageSize: 20, records: rows.map((row) => ({ id: row.id, name: row.name, revision: row.revision, createdAt: row.createdAt, archivedAt: row.archivedAt, openingCount: Array.isArray(row.openings) ? row.openings.length : 0, latestVersion: row.versions[0]?.number ?? null, thumbnailTestId: row.versions[0]?.testId ?? row.tests[0]?.id ?? null })) };
      });
    },
    async get(actor: WorkspaceActor, workspaceId: string, id: string): Promise<MockupDetail> { return withWorkspaceAccess(database, actor, workspaceId, "mockups:read", (tx, access) => read(tx, access, actor, id)); },
    async saveDraft(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<MockupDetail> {
      const input = mockupFields(value, ["revision", "name", "baseAssetId", "overlayAssetId", "openings"]); const name = mockupText(input.name, "Template name"); const baseAssetId = mockupOptionalId(input.baseAssetId); const overlayAssetId = mockupOptionalId(input.overlayAssetId);
      return withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx, access) => {
        const row = await template(tx, workspaceId, id, true);
        const base = baseAssetId ? await completedAsset(tx, workspaceId, id, baseAssetId, "base") : null;
        const overlay = overlayAssetId ? await completedAsset(tx, workspaceId, id, overlayAssetId, "overlay") : null;
        if (overlay && !base) throw new WorkspaceAccessError(400, "Select the room photograph before adding its overlay.");
        if (base) alignment(base, overlay);
        let openings: MockupOpening[] = [];
        if (base) openings = Array.isArray(input.openings) && input.openings.length === 0 ? [] : mockupOpenings(input.openings, { width: base.width!, height: base.height! });
        else if (!Array.isArray(input.openings) || input.openings.length) throw new WorkspaceAccessError(400, "Select the room photograph before placing openings.");
        await checkArtworks(tx, workspaceId, openings);
        if (canonicalMockupJson({ name, baseAssetId, overlayAssetId, openings }) === canonicalMockupJson({ name: row.name, baseAssetId: row.baseAssetId, overlayAssetId: row.overlayAssetId, openings: row.openings })) return read(tx, access, actor, id);
        revision(row.revision, input.revision);
        await tx.mockupTemplate.update({ where: { id }, data: { name, baseAssetId, overlayAssetId, openings: json<Prisma.InputJsonArray>(openings), revision: { increment: 1 }, updatedAt: now() } });
        return read(tx, access, actor, id);
      });
    },
    async beginUpload(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown) {
      const input = mockupFields(value, ["requestKey", "kind", "filename", "contentType", "byteSize", "baseAssetId"]); const requestKey = mockupUuid(input.requestKey, "upload request key");
      if (!["base", "overlay"].includes(input.kind as string)) throw new WorkspaceAccessError(400, "Choose a room photograph or transparent overlay.");
      const kind = input.kind as "base" | "overlay"; const filename = mockupText(input.filename, "Original filename", 240);
      if (/[\\/\r\n]/u.test(filename) || filename === "." || filename === "..") throw new WorkspaceAccessError(400, "Use a filename without a directory path.");
      if (!(ARTWORK_CONTENT_TYPES as readonly unknown[]).includes(input.contentType) || (kind === "overlay" && input.contentType !== "image/png")) throw new WorkspaceAccessError(400, "Use PNG or JPEG for the room photograph and a transparent PNG for the overlay.");
      const contentType = input.contentType as ArtworkContentType; const byteSize = mockupInteger(input.byteSize, "source file size", ARTWORK_MAX_BYTES, 1); const baseAssetId = mockupOptionalId(input.baseAssetId);
      if (kind === "base" && baseAssetId) throw new WorkspaceAccessError(400, "A room photograph does not reference another base.");
      const claim = await withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx) => {
        await template(tx, workspaceId, id, true); if (kind === "overlay") { if (!baseAssetId) throw new WorkspaceAccessError(400, "Select a completed room photograph to align the overlay."); await completedAsset(tx, workspaceId, id, baseAssetId, "base"); }
        const existing = await tx.mockupAsset.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } }); const at = now();
        if (existing) { if (existing.templateId !== id || existing.uploaderId !== actor.id || existing.kind !== kind || existing.filename !== filename || existing.contentType !== contentType || existing.byteSize !== byteSize || existing.baseAssetId !== baseAssetId) throw new WorkspaceAccessError(409, "This request key belongs to another source upload."); if (existing.status === "completed" || existing.status === "processing" || existing.expiresAt <= at) throw new WorkspaceAccessError(409, "This upload progressed or expired. Open its retained source or start another upload."); return existing; }
        const person = await getVerifiedWorkspaceActor(tx, actor); const assetId = randomUUID();
        return tx.mockupAsset.create({ data: { id: assetId, workspaceId, templateId: id, requestKey, kind, baseAssetId, filename, contentType, byteSize, stagingKey: `artwork-staging/${workspaceId}/${id}/${assetId}/${randomUUID()}`, objectKey: `mockup-sources/${workspaceId}/${id}/${assetId}/original`, uploaderId: person.id, uploaderName: person.name, createdAt: at, expiresAt: new Date(at.getTime() + ARTWORK_UPLOAD_SECONDS * 1000) } });
      });
      try { const upload = await storage.signUpload({ key: claim.stagingKey, contentType, byteSize, expiresInSeconds: Math.max(1, Math.min(ARTWORK_UPLOAD_SECONDS, Math.floor((claim.expiresAt.getTime() - now().getTime()) / 1000))) }); await withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx) => { await template(tx, workspaceId, id, true); }); return { assetId: claim.id, expiresAt: claim.expiresAt, upload }; }
      catch (error) { if (error instanceof WorkspaceAccessError) throw error; const failed = failure(error); await failAsset(actor, workspaceId, claim.id, null, failed.reason); throw failed.error; }
    },
    async completeUpload(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<MockupAssetRecord> {
      const input = mockupFields(value, ["assetId"]); const assetId = mockupUuid(input.assetId, "source asset ID");
      const claim = await withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx) => {
        await template(tx, workspaceId, id, true); const row = await tx.mockupAsset.findFirst({ where: { id: assetId, templateId: id, workspaceId } }); if (!row) throw new WorkspaceAccessError(404, "Source upload not found.");
        const at = now(); if (row.status === "completed") return { row, completed: true, operationId: null, base: null };
        if (row.uploaderId !== actor.id) throw new WorkspaceAccessError(403, "Only the person who started this source upload can complete it.");
        if (row.createdAt.getTime() + 86_400_000 <= at.getTime()) throw new WorkspaceAccessError(409, "This source upload expired. Select the file again for a new upload.");
        if (row.status === "processing" && row.operationExpiresAt && row.operationExpiresAt > at) throw new WorkspaceAccessError(409, "This source is being checked. Refresh before retrying completion.");
        const base = row.baseAssetId ? await completedAsset(tx, workspaceId, id, row.baseAssetId, "base") : null; const operationId = randomUUID();
        await tx.mockupAsset.update({ where: { id: assetId }, data: { status: "processing", failureReason: null, operationId, operationExpiresAt: new Date(at.getTime() + 360_000) } }); return { row, completed: false, operationId, base };
      });
      if (claim.completed) return assetRecord(claim.row, actor.id, false, now());
      try {
        const bytes = await storage.read(claim.row.stagingKey, ARTWORK_MAX_BYTES); let metadata;
        try { metadata = await inspect(bytes, claim.row.kind as "base" | "overlay", claim.base ? { width: claim.base.width!, height: claim.base.height! } : undefined); }
        catch (error) { throw new WorkspaceAccessError(400, error instanceof MockupRenderError ? error.message : "The room source could not be verified. Re-export a complete PNG or JPEG and retry."); }
        if (metadata.byteSize !== claim.row.byteSize || metadata.contentType !== claim.row.contentType) throw new WorkspaceAccessError(400, "The stored source differs from the selected file's type or byte length. Upload the complete file again.");
        try { await storage.writeImmutable({ key: claim.row.objectKey, bytes, contentType: metadata.contentType }); } catch (error) { if (!(error instanceof ArtworkStorageError) || error.kind !== "conflict") throw error; }
        const retained = await storage.read(claim.row.objectKey, ARTWORK_MAX_BYTES); if (retained.length !== bytes.length || sha(retained) !== metadata.sha256) throw new ArtworkStorageError("conflict");
        return await withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx) => {
          await template(tx, workspaceId, id, true); const row = await tx.mockupAsset.findUniqueOrThrow({ where: { id: assetId } });
          if (row.status === "completed") return assetRecord(row, actor.id, false, now());
          if (row.operationId !== claim.operationId || row.status !== "processing" || !row.operationExpiresAt || row.operationExpiresAt <= now()) throw new WorkspaceAccessError(409, "A newer source completion replaced this attempt. Refresh before retrying.");
          const saved = await tx.mockupAsset.update({ where: { id: assetId }, data: { width: metadata.width, height: metadata.height, sha256: metadata.sha256, hasAlpha: metadata.hasAlpha, orientation: metadata.orientation, status: "completed", completedAt: now(), failureReason: null, operationId: null, operationExpiresAt: null } }); return assetRecord(saved, actor.id, false, now());
        });
      } catch (error) { const failed = error instanceof WorkspaceAccessError ? { error, reason: "invalid_source" } : failure(error); await failAsset(actor, workspaceId, assetId, claim.operationId, failed.reason); throw failed.error; }
    },
    async testPlacement(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<MockupDetail> {
      const input = mockupFields(value, ["revision", "requestKey"]); const requestKey = mockupUuid(input.requestKey, "placement test request key");
      const claim = await withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx, access) => {
        const row = await template(tx, workspaceId, id, true); revision(row.revision, input.revision); const prepared = await snapshot(tx, workspaceId, row);
        if (prepared.base.byteSize + (prepared.overlay?.byteSize ?? 0) + prepared.artworks.reduce((sum, artwork) => sum + artwork.byteSize, 0) > 256 * 1024 * 1024) throw new WorkspaceAccessError(400, "The selected test inputs exceed 256 MiB. Use smaller room/overlay files or fewer distinct artwork sources.");
        const fingerprint = mockupHash({ revision: row.revision, ...prepared.snapshot, rendererVersion: MOCKUP_RENDERER_VERSION }); const at = now();
        const byRequest = await tx.mockupTest.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } }); if (byRequest && (byRequest.templateId !== id || byRequest.fingerprint !== fingerprint || byRequest.actorId !== actor.id)) throw new WorkspaceAccessError(409, "This request key belongs to another placement test.");
        const existing = byRequest ?? await tx.mockupTest.findUnique({ where: { templateId_fingerprint_rendererVersion: { templateId: id, fingerprint, rendererVersion: MOCKUP_RENDERER_VERSION } } });
        if (existing?.status === "completed") return { complete: await read(tx, access, actor, id), test: existing, ...prepared, operationId: null };
        if (existing?.status === "processing" && existing.operationExpiresAt && existing.operationExpiresAt > at) throw new WorkspaceAccessError(409, "This placement test is already running. Refresh to retrieve its saved result.");
        const operationId = randomUUID(); const person = await getVerifiedWorkspaceActor(tx, actor); const testId = existing?.id ?? randomUUID();
        const test = existing ? await tx.mockupTest.update({ where: { id: existing.id }, data: { status: "processing", failureReason: null, operationId, operationExpiresAt: new Date(at.getTime() + 900_000) } }) : await tx.mockupTest.create({ data: { id: testId, templateId: id, workspaceId, draftRevision: row.revision, fingerprint, rendererVersion: MOCKUP_RENDERER_VERSION, requestKey, baseAssetId: prepared.base.id, overlayAssetId: prepared.overlay?.id ?? null, snapshot: json<Prisma.InputJsonObject>(prepared.snapshot), objectKey: `mockup-previews/${workspaceId}/${id}/${testId}/preview`, operationId, operationExpiresAt: new Date(at.getTime() + 900_000), actorId: person.id, actorName: person.name, createdAt: at } });
        if (!existing) for (const artwork of prepared.artworks) await tx.mockupTestArtwork.create({ data: { testId, templateId: id, workspaceId, versionId: artwork.id, artworkId: artwork.artworkId } });
        return { complete: null, test, ...prepared, operationId };
      });
      if (claim.complete) return claim.complete;
      let ownsTestSlot = false;
      try {
        if (activeMockupTest) throw new WorkspaceAccessError(503, "Another room placement test is using this server. Retry shortly; the draft and previous versions are retained.");
        activeMockupTest = true; ownsTestSlot = true;
        let total = 0;
        async function sourceBytes(row: { objectKey: string; byteSize: number; sha256: string | null }) { const bytes = await storage.read(row.objectKey, ARTWORK_MAX_BYTES); total += bytes.length; if (total > 256 * 1024 * 1024) throw new WorkspaceAccessError(400, "The selected test inputs exceed 256 MiB. Use smaller room/overlay files or fewer distinct artwork sources."); if (bytes.length !== row.byteSize || sha(bytes) !== row.sha256) throw new WorkspaceAccessError(503, "A retained source failed its integrity check. Restore that exact source before testing again."); return bytes; }
        const base = await sourceBytes(claim.base); const overlay = claim.overlay ? await sourceBytes(claim.overlay) : undefined; const artworks: Record<string, Buffer> = {};
        for (const artwork of claim.artworks) artworks[artwork.id] = await sourceBytes(artwork);
        let preview; try { preview = await render({ base, overlay, openings: claim.snapshot.openings, artworks }); } catch (error) { throw new WorkspaceAccessError(error instanceof MockupBusyError ? 503 : 400, error instanceof MockupRenderError ? error.message : "The placement test could not be rendered. Check the room and opening shapes."); }
        if (!Buffer.isBuffer(preview.bytes) || preview.contentType !== "image/png" || preview.bytes.length !== preview.byteSize || sha(preview.bytes) !== preview.sha256) throw new WorkspaceAccessError(503, "The placement renderer did not produce a verifiable private PNG.");
        await withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx) => { const current = await template(tx, workspaceId, id, true); revision(current.revision, claim.test.draftRevision); });
        try { await storage.writeImmutable({ key: claim.test.objectKey, bytes: preview.bytes, contentType: "image/png" }); } catch (error) { if (!(error instanceof ArtworkStorageError) || error.kind !== "conflict") throw error; }
        const retained = await storage.read(claim.test.objectKey, ARTWORK_MAX_BYTES); if (retained.length !== preview.byteSize || sha(retained) !== preview.sha256) throw new ArtworkStorageError("conflict");
        return await withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx, access) => {
          const current = await template(tx, workspaceId, id, true); revision(current.revision, claim.test.draftRevision); const test = await tx.mockupTest.findUniqueOrThrow({ where: { id: claim.test.id } });
          if (test.status === "completed") return read(tx, access, actor, id);
          if (test.operationId !== claim.operationId || test.status !== "processing" || !test.operationExpiresAt || test.operationExpiresAt <= now()) throw new WorkspaceAccessError(409, "A newer placement attempt replaced this test. Refresh before continuing.");
          await tx.mockupTest.update({ where: { id: test.id }, data: { status: "completed", width: preview.width, height: preview.height, byteSize: preview.byteSize, sha256: preview.sha256, completedAt: now(), operationId: null, operationExpiresAt: null, failureReason: null } });
          return read(tx, access, actor, id);
        });
      } catch (error) {
        const failed = error instanceof WorkspaceAccessError ? { error, reason: error.status === 409 ? "draft_changed" : "test_failed" } : failure(error);
        try { await withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx) => { await tx.mockupTest.updateMany({ where: { id: claim.test.id, workspaceId, operationId: claim.operationId, status: "processing" }, data: { status: "failed", failureReason: failed.reason, operationId: null, operationExpiresAt: null } }); }); } catch { /* Revocation cannot mutate the failed test or expose an output. */ }
        throw failed.error;
      } finally { if (ownsTestSlot) activeMockupTest = false; }
    },
    async saveVersion(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<MockupDetail> {
      const input = mockupFields(value, ["revision", "testId"]); const testId = mockupUuid(input.testId, "placement test ID");
      return withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx, access) => {
        const row = await template(tx, workspaceId, id, true); revision(row.revision, input.revision); const prepared = await snapshot(tx, workspaceId, row); const fingerprint = mockupHash({ revision: row.revision, ...prepared.snapshot, rendererVersion: MOCKUP_RENDERER_VERSION });
        const test = await tx.mockupTest.findFirst({ where: { id: testId, templateId: id, workspaceId, status: "completed", fingerprint, draftRevision: row.revision, rendererVersion: MOCKUP_RENDERER_VERSION } }); if (!test) throw new WorkspaceAccessError(409, "Test this exact draft, source files and placements successfully before saving a version.");
        const existing = await tx.mockupTemplateVersion.findUnique({ where: { testId } }); if (existing) return read(tx, access, actor, id);
        const previous = await tx.mockupTemplateVersion.findFirst({ where: { templateId: id }, orderBy: { number: "desc" }, select: { number: true } }); const person = await getVerifiedWorkspaceActor(tx, actor);
        await tx.mockupTemplateVersion.create({ data: { templateId: id, workspaceId, number: (previous?.number ?? 0) + 1, draftRevision: row.revision, testId, name: prepared.snapshot.name, baseAssetId: prepared.snapshot.baseAssetId, overlayAssetId: prepared.snapshot.overlayAssetId, openings: json<Prisma.InputJsonArray>(prepared.snapshot.openings), rendererVersion: test.rendererVersion, actorId: person.id, actorName: person.name, createdAt: now() } });
        return read(tx, access, actor, id);
      });
    },
    async archive(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<MockupDetail> {
      const input = mockupFields(value, ["revision"]);
      return withWorkspaceAccess(database, actor, workspaceId, "mockups:edit", async (tx, access) => { const row = await template(tx, workspaceId, id); if (row.archivedAt) return read(tx, access, actor, id); revision(row.revision, input.revision); const savedVersion = await tx.mockupTemplateVersion.findFirst({ where: { templateId: id, workspaceId }, orderBy: { number: "desc" }, select: { id: true } }); if (savedVersion) await assertImpactReviewRequired(tx, workspaceId, { sourceKind: "template_version", sourceId: savedVersion.id, operation: "archive" }); await tx.mockupTemplate.update({ where: { id }, data: { archivedAt: now(), revision: { increment: 1 }, updatedAt: now() } }); return read(tx, access, actor, id); });
    },
    async downloadAsset(actor: WorkspaceActor, workspaceId: string, id: string, assetId: string) {
      const selected = await withWorkspaceAccess(database, actor, workspaceId, "mockups:read", async (tx) => { await template(tx, workspaceId, id); const row = await tx.mockupAsset.findFirst({ where: { id: mockupUuid(assetId, "source asset ID"), workspaceId, templateId: id, status: "completed" } }); if (!row || !row.sha256) throw new WorkspaceAccessError(404, "Completed mockup source not found."); return row; });
      let bytes: Buffer; try { bytes = await storage.read(selected.objectKey, ARTWORK_MAX_BYTES); if (bytes.length !== selected.byteSize || sha(bytes) !== selected.sha256) throw new Error(); } catch { throw new WorkspaceAccessError(503, "The retained room source could not be verified. Retry its download later."); }
      await withWorkspaceAccess(database, actor, workspaceId, "mockups:read", async () => undefined); return { bytes, filename: selected.filename, contentType: selected.contentType, sha256: selected.sha256! };
    },
    async downloadPreview(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown) {
      const input = mockupFields(value, ["testId", "version"]); if (Boolean(input.testId) === (input.version !== undefined)) throw new WorkspaceAccessError(400, "Choose one exact placement test or saved template version.");
      const selected = await withWorkspaceAccess(database, actor, workspaceId, "mockups:read", async (tx) => { await template(tx, workspaceId, id); let test: MockupTest | null; if (input.version !== undefined) { const version = await tx.mockupTemplateVersion.findUnique({ where: { templateId_number: { templateId: id, number: mockupInteger(input.version, "template version", 2_147_483_647, 1) } }, include: { test: true } }); test = version?.workspaceId === workspaceId ? version.test : null; } else test = await tx.mockupTest.findFirst({ where: { id: mockupUuid(input.testId, "placement test ID"), workspaceId, templateId: id } }); if (!test || test.status !== "completed" || !test.sha256 || !test.byteSize) throw new WorkspaceAccessError(404, "Completed private mockup preview not found."); return test; });
      let bytes: Buffer; try { bytes = await storage.read(selected.objectKey, ARTWORK_MAX_BYTES); if (bytes.length !== selected.byteSize || sha(bytes) !== selected.sha256) throw new Error(); } catch { throw new WorkspaceAccessError(503, "The retained mockup preview could not be verified. Retry later."); }
      await withWorkspaceAccess(database, actor, workspaceId, "mockups:read", async () => undefined); return { bytes, filename: `mockup-${id}-${input.version === undefined ? selected.id : `v${input.version}`}.png`, contentType: "image/png", sha256: selected.sha256! };
    },
  };
}
