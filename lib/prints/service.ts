import "server-only";
import { captureBrandGuideUseInTransaction, readBrandGuideContextInTransaction } from "@/lib/brand-guides/work";
import type { GuideSummary, GuideWorkContext } from "@/lib/brand-guides/policy";

import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ARTWORK_MAX_BYTES } from "@/lib/artwork/config";
import { artworkFields, artworkId, artworkInteger, artworkText, artworkUuid } from "@/lib/artwork/policy";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { createPrintRenderSettings, PrintGeometryError, type PrintGeometry, type PrintSettings } from "@/lib/prints/geometry";
import { PRINT_RENDERER_VERSION } from "@/lib/prints/renderer";
import { preparePrintSettings, printChecksum, printHash, printNotes, printPurpose } from "@/lib/prints/policy";
import { enqueueRenderJobInTransaction } from "@/lib/render-jobs/service";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";

const sourceSelect = { id: true, number: true, filename: true, width: true, height: true, sha256: true } as const;
const revisionInclude = { inputVersion: { select: sourceSelect }, renders: { include: { render: true }, orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }] }, review: true, approval: true } satisfies Prisma.PrintRevisionInclude;
type StoredRevision = Prisma.PrintRevisionGetPayload<{ include: typeof revisionInclude }>;
type Source = Prisma.ArtworkVersionGetPayload<{ select: typeof sourceSelect }>;
type StoredLink = StoredRevision["renders"][number];
export type PrintOutput = { renderId: string; jobId: string; status: string; attempts: number; lastError: string | null; result: { width: number; height: number; byteSize: number; sha256: string; contentType: string } | null };
export type PrintRevisionRecord = {
  id: string; number: number; title: string; version: Source; settings: PrintSettings; geometry: PrintGeometry; settingsHash: string; actorName: string; createdAt: Date;
  preview: PrintOutput | null; full: PrintOutput | null;
  review: { id: string; actorName: string; createdAt: Date; previewChecksum: string; clippingConfirmed: boolean; notes: string | null } | null;
  approval: { brandGuide?: GuideSummary; id: string; actorName: string; createdAt: Date; outputChecksum: string; renderId: string } | null;
  checks: { resolutionPassed: boolean; trimPassed: boolean; visualReviewed: boolean; cropChangedSinceReview: boolean; failures: string[] }; approved: boolean;
};
export type PrintDetail = {
  brandGuide?: GuideWorkContext;
  access: WorkspaceAccess;
  preparation: { id: string; title: string; artwork: { id: string; title: string }; currentRevision: number; createdAt: Date; updatedAt: Date };
  versions: Source[]; current: PrintRevisionRecord; history: PrintRevisionRecord[];
  requirements: { merchantDefaultPpi: 300; verifiedSupplier: null };
  permissions: { canEdit: boolean; canReview: boolean; canApprove: boolean };
};
function clone<T>(value: unknown) { return JSON.parse(JSON.stringify(value)) as T; }
function output(link: StoredLink | undefined): PrintOutput | null {
  if (!link) return null;
  const row = link.render;
  return { renderId: row.id, jobId: link.jobId, status: row.status, attempts: row.attemptCount, lastError: row.lastError, result: row.status === "completed" && row.outputWidth && row.outputHeight && row.outputByteSize && row.outputSha256 && row.outputContentType ? { width: row.outputWidth, height: row.outputHeight, byteSize: row.outputByteSize, sha256: row.outputSha256, contentType: row.outputContentType } : null };
}
function retainedLink(row: StoredRevision, purpose: "preview" | "full") {
  const renderId = purpose === "preview" ? row.review?.renderId : row.approval?.renderId;
  return row.renders.find((link) => link.purpose === purpose && (!renderId || link.renderId === renderId));
}
function revisionRecord(row: StoredRevision, earlierReview: boolean): PrintRevisionRecord {
  const geometry = clone<PrintGeometry>(row.geometry); const previewLink = retainedLink(row, "preview"); const fullLink = retainedLink(row, "full"); const preview = output(previewLink);
  const rendererMatches = !fullLink || !previewLink || fullLink.render.rendererVersion === previewLink.render.rendererVersion;
  const visualReviewed = Boolean(row.review && row.review.settingsHash === row.settingsHash && row.review.clippingConfirmed && row.review.previewChecksum === preview?.result?.sha256 && rendererMatches);
  const failures = [...geometry.failures];
  if (!visualReviewed) failures.push("Inspect the rendered print preview and record a clipping check before approval.");
  if (earlierReview && !visualReviewed) failures.push("The master, crop or print settings changed since an earlier review. Review this exact revision again.");
  if (!rendererMatches) failures.push("The full file and reviewed preview used different renderer versions. Start a new print preparation and review its current output before approval.");
  return {
    id: row.id, number: row.number, title: row.title, version: row.inputVersion, settings: clone<PrintSettings>(row.settings), geometry, settingsHash: row.settingsHash, actorName: row.actorName, createdAt: row.createdAt,
    preview, full: output(fullLink),
    review: row.review ? { id: row.review.id, actorName: row.review.actorName, createdAt: row.review.createdAt, previewChecksum: row.review.previewChecksum, clippingConfirmed: row.review.clippingConfirmed, notes: row.review.notes } : null,
    approval: row.approval ? { id: row.approval.id, actorName: row.approval.actorName, createdAt: row.approval.createdAt, outputChecksum: row.approval.outputChecksum, renderId: row.approval.renderId } : null,
    checks: { resolutionPassed: geometry.qualityPass, trimPassed: geometry.trimIssues.length === 0, visualReviewed, cropChangedSinceReview: earlierReview && !visualReviewed, failures }, approved: Boolean(row.approval),
  };
}
async function preparation(transaction: Prisma.TransactionClient, workspaceId: string, value: string) {
  const row = await transaction.printPreparation.findFirst({ where: { id: artworkUuid(value, "print preparation ID"), workspaceId }, include: { artwork: { select: { id: true, title: true } } } });
  if (!row) throw new WorkspaceAccessError(404, "Print preparation not found."); return row;
}
async function source(transaction: Prisma.TransactionClient, workspaceId: string, id: string, versionId: unknown) {
  const row = await transaction.artworkVersion.findFirst({ where: { id: artworkUuid(versionId, "master version ID"), workspaceId, artworkId: id }, select: sourceSelect });
  if (!row) throw new WorkspaceAccessError(404, "Choose a completed master version in this artwork and workspace."); return row;
}
async function selectedRevision(transaction: Prisma.TransactionClient, workspaceId: string, preparationId: string, number: unknown) {
  const revision = artworkInteger(number, "print revision", 2_147_483_647, 1);
  const row = await transaction.printRevision.findFirst({ where: { preparationId, workspaceId, number: revision }, include: revisionInclude });
  if (!row) throw new WorkspaceAccessError(404, "Print revision not found."); return row;
}
async function readDetail(transaction: Prisma.TransactionClient, access: WorkspaceAccess, id: string): Promise<PrintDetail> {
  const row = await preparation(transaction, access.id, id);
  const revisions = await transaction.printRevision.findMany({ where: { preparationId: row.id, workspaceId: access.id }, include: revisionInclude, orderBy: { number: "desc" } });
  const current = revisions.find((revision) => revision.number === row.currentRevision);
  if (!current) throw new WorkspaceAccessError(503, "The print preparation is incomplete. Refresh before continuing.");
  const brandGuide = await readBrandGuideContextInTransaction(transaction, access.id, { subjectKind: "artwork", subjectId: row.artworkId });
  const records: PrintRevisionRecord[] = [];
  for (const revision of revisions) {
    const record = revisionRecord(revision, revisions.some((earlier) => earlier.number < revision.number && earlier.review !== null));
    if (record.approval) {
      const guide = await readBrandGuideContextInTransaction(transaction, access.id, { subjectKind: "artwork", subjectId: row.artworkId, subjectVersion: `print:${record.approval.id}` });
      if (guide.recorded) record.approval.brandGuide = guide.recorded;
    }
    records.push(record);
  }
  const versions = await transaction.artworkVersion.findMany({ where: { artworkId: row.artworkId, workspaceId: access.id }, select: sourceSelect, orderBy: { number: "desc" } });
  return { access, brandGuide, preparation: { id: row.id, title: row.title, artwork: row.artwork, currentRevision: row.currentRevision, createdAt: row.createdAt, updatedAt: row.updatedAt }, versions, current: records.find((revision) => revision.number === row.currentRevision)!, history: records, requirements: { merchantDefaultPpi: 300, verifiedSupplier: null }, permissions: { canEdit: true, canReview: true, canApprove: access.role === "owner" } };
}
function currentRevision(current: number, requested: number) { if (current !== requested) throw new WorkspaceAccessError(409, `This print preparation changed. Current revision: ${current}. Refresh before reviewing, queuing or approving.`); }

export function createPrintService(configuration: { database: PrismaClient; storage: ArtworkStorage; now?: () => Date }) {
  const { database, storage } = configuration; const clock = configuration.now ?? (() => new Date());
  function now() { const at = new Date(clock().getTime()); if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server time is required."); return at; }
  return {
    async create(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<PrintDetail> {
      const input = artworkFields(value, ["requestKey", "artworkId", "versionId", "settings", "title"]);
      const requestKey = artworkUuid(input.requestKey, "preparation request key"); const id = artworkId(input.artworkId);
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:upload", async (transaction, access) => {
        const artwork = await transaction.artwork.findFirst({ where: { id, workspaceId }, select: { title: true } });
        if (!artwork) throw new WorkspaceAccessError(404, "Artwork not found.");
        const version = await source(transaction, workspaceId, id, input.versionId); const prepared = preparePrintSettings(input.settings, version);
        const title = input.title === undefined ? artworkText(`${artwork.title.slice(0, 180)} print`, "Print preparation name") : artworkText(input.title, "Print preparation name");
        const fingerprint = printHash({ artworkId: id, versionId: version.id, title, settings: prepared.settings });
        const existing = await transaction.printPreparation.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (existing) { if (existing.creatorId !== actor.id || existing.requestFingerprint !== fingerprint) throw new WorkspaceAccessError(409, "This request key belongs to another print preparation."); return readDetail(transaction, access, existing.id); }
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        const row = await transaction.printPreparation.create({ data: { workspaceId, artworkId: id, requestKey, requestFingerprint: fingerprint, title, creatorId: person.id, creatorName: person.name, createdAt: at, updatedAt: at } });
        await transaction.printRevision.create({ data: { preparationId: row.id, artworkId: id, workspaceId, inputVersionId: version.id, number: 1, title, settings: prepared.settings, geometry: clone<Prisma.InputJsonObject>(prepared.geometry), settingsHash: printHash({ versionId: version.id, ...prepared }), actorId: person.id, actorName: person.name, createdAt: at } });
        return readDetail(transaction, access, row.id);
      });
    },
    async get(actor: WorkspaceActor, workspaceId: string, id: string): Promise<PrintDetail> { return withWorkspaceAccess(database, actor, workspaceId, "artwork:read", (transaction, access) => readDetail(transaction, access, id)); },
    async listForArtwork(actor: WorkspaceActor, workspaceId: string, id: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async (transaction, access) => {
        const artwork = await transaction.artwork.findFirst({ where: { id: artworkId(id), workspaceId }, select: { id: true } }); if (!artwork) throw new WorkspaceAccessError(404, "Artwork not found.");
        const rows = await transaction.printPreparation.findMany({ where: { workspaceId, artworkId: id }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 100, select: { id: true, title: true, currentRevision: true, createdAt: true, updatedAt: true, revisions: { where: { approval: { isNot: null } }, select: { number: true }, orderBy: { number: "desc" }, take: 1 } } });
        return { access, records: rows.map(({ revisions, ...row }) => ({ ...row, latestApprovedRevision: revisions[0]?.number ?? null })) };
      });
    },
    async save(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<PrintDetail> {
      const input = artworkFields(value, ["revision", "versionId", "settings", "title"]); const expected = artworkInteger(input.revision, "print revision", 2_147_483_647, 1);
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:upload", async (transaction, access) => {
        const row = await preparation(transaction, workspaceId, id); const old = await selectedRevision(transaction, workspaceId, id, row.currentRevision);
        const version = await source(transaction, workspaceId, row.artworkId, input.versionId); const prepared = preparePrintSettings(input.settings, version);
        const title = input.title === undefined ? row.title : artworkText(input.title, "Print preparation name"); const settingsHash = printHash({ versionId: version.id, ...prepared });
        if (old.settingsHash === settingsHash && title === row.title) return readDetail(transaction, access, id);
        currentRevision(row.currentRevision, expected); const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        await transaction.printRevision.create({ data: { preparationId: id, artworkId: row.artworkId, workspaceId, inputVersionId: version.id, number: row.currentRevision + 1, title, settings: prepared.settings, geometry: clone<Prisma.InputJsonObject>(prepared.geometry), settingsHash, actorId: person.id, actorName: person.name, createdAt: at } });
        await transaction.printPreparation.update({ where: { id }, data: { currentRevision: row.currentRevision + 1, title, updatedAt: at } });
        return readDetail(transaction, access, id);
      });
    },
    async queue(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<PrintDetail & { jobId: string }> {
      const input = artworkFields(value, ["revision", "purpose", "requestKey"]); const expected = artworkInteger(input.revision, "print revision", 2_147_483_647, 1); const purpose = printPurpose(input.purpose); const requestKey = artworkUuid(input.requestKey, "render request key");
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:upload", async (transaction, access) => {
        const row = await preparation(transaction, workspaceId, id); currentRevision(row.currentRevision, expected); const revision = await selectedRevision(transaction, workspaceId, id, expected);
        let settings;
        try { settings = createPrintRenderSettings(revision.inputVersion, clone<PrintSettings>(revision.settings), purpose === "preview" ? "print-preview" : "print-full"); }
        catch (error) { if (error instanceof PrintGeometryError) throw new WorkspaceAccessError(400, error.message); throw error; }
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        const job = await enqueueRenderJobInTransaction(transaction, access, person, { requestKey, versionIds: [revision.inputVersionId], settings, rendererVersion: PRINT_RENDERER_VERSION, outputPrefix: "artwork-prints", fingerprint: printHash({ preparationId: id, revisionId: revision.id, purpose, settings, rendererVersion: PRINT_RENDERER_VERSION }) }, at);
        if ((purpose === "preview" && revision.review && revision.review.renderId !== job.items[0].id) || (purpose === "full" && revision.approval && revision.approval.renderId !== job.items[0].id)) throw new WorkspaceAccessError(409, "This revision retains an exact reviewed or approved file. Start a new print preparation to use a different renderer.");
        if (purpose === "full" && revision.review && retainedLink(revision, "preview")?.render.rendererVersion !== PRINT_RENDERER_VERSION) throw new WorkspaceAccessError(409, "The renderer changed after this preview was reviewed. Start a new print preparation and review its current preview.");
        const existing = await transaction.printRenderLink.findUnique({ where: { revisionId_purpose_jobId: { revisionId: revision.id, purpose, jobId: job.job.id } } });
        if (!existing) await transaction.printRenderLink.create({ data: { revisionId: revision.id, workspaceId, purpose, renderId: job.items[0].id, jobId: job.job.id, createdAt: at } });
        return { ...await readDetail(transaction, access, id), jobId: job.job.id };
      });
    },
    async review(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<PrintDetail> {
      const input = artworkFields(value, ["revision", "previewChecksum", "clippingConfirmed", "notes"]); const expected = artworkInteger(input.revision, "print revision", 2_147_483_647, 1); const checksum = printChecksum(input.previewChecksum); const notes = printNotes(input.notes);
      if (input.clippingConfirmed !== true) throw new WorkspaceAccessError(400, "Inspect the print preview and explicitly confirm its text, protected areas and clipping check.");
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:upload", async (transaction, access) => {
        const row = await preparation(transaction, workspaceId, id); currentRevision(row.currentRevision, expected); const revision = await selectedRevision(transaction, workspaceId, id, expected);
        const preview = retainedLink(revision, "preview");
        if (!preview || preview.render.status !== "completed" || preview.render.outputSha256 !== checksum) throw new WorkspaceAccessError(409, "Wait for this revision's preview, inspect it and use its exact checksum for review.");
        if (revision.review) { if (revision.review.previewChecksum !== checksum || revision.review.notes !== notes) throw new WorkspaceAccessError(409, "This exact preview already has a retained visual review."); return readDetail(transaction, access, id); }
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        await transaction.printVisualReview.create({ data: { revisionId: revision.id, workspaceId, renderId: preview.renderId, previewChecksum: checksum, settingsHash: revision.settingsHash, clippingConfirmed: true, notes, actorId: person.id, actorName: person.name, createdAt: now() } });
        return readDetail(transaction, access, id);
      });
    },
    async approve(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<PrintDetail> {
      const input = artworkFields(value, ["revision", "outputChecksum", "inspectedOutput", "guideVersionId"]); const expected = artworkInteger(input.revision, "print revision", 2_147_483_647, 1); const checksum = printChecksum(input.outputChecksum);
      if (input.inspectedOutput !== true) throw new WorkspaceAccessError(400, "Inspect the exact full-resolution file before approving its checksum.");
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:review", async (transaction, access) => {
        const row = await preparation(transaction, workspaceId, id); const revision = await selectedRevision(transaction, workspaceId, id, expected);
        if (revision.approval) { if (revision.approval.outputChecksum !== checksum) throw new WorkspaceAccessError(409, "A different file cannot replace this retained approval."); return readDetail(transaction, access, id); }
        currentRevision(row.currentRevision, expected); const record = revisionRecord(revision, false);
        if (!record.checks.resolutionPassed || !record.checks.trimPassed || !record.geometry.outputWithinLimits || !record.checks.visualReviewed) throw new WorkspaceAccessError(409, "Approval is blocked. Resolve the source-resolution or trim failures and record the required visual review for this exact revision.");
        const full = retainedLink(revision, "full");
        if (!full || full.render.status !== "completed" || full.render.outputSha256 !== checksum) throw new WorkspaceAccessError(409, "Wait for this revision's full-resolution file, inspect it and approve its exact checksum.");
        const guide = await readBrandGuideContextInTransaction(transaction, workspaceId, { subjectKind: "artwork", subjectId: row.artworkId });
        if ((guide.adopted?.id ?? null) !== (input.guideVersionId ?? null)) throw new WorkspaceAccessError(409, "The selected brand guide changed. Refresh and inspect the guide before approving this print file.");
        const person = await getVerifiedWorkspaceActor(transaction, actor), at = now();
        const approval = await transaction.printApproval.create({ data: { revisionId: revision.id, workspaceId, renderId: full.renderId, reviewId: revision.review!.id, outputChecksum: checksum, settingsHash: revision.settingsHash, actorId: person.id, actorName: person.name, createdAt: at } });
        await captureBrandGuideUseInTransaction(transaction, { workspaceId, actorId: person.id, actorName: person.name, subjectKind: "artwork", subjectId: row.artworkId, subjectVersion: `print:${approval.id}`, at });
        return readDetail(transaction, access, id);
      });
    },
    async download(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown) {
      const input = artworkFields(value, ["revision", "purpose"]); const number = artworkInteger(input.revision, "print revision", 2_147_483_647, 1); const purpose = printPurpose(input.purpose);
      const selected = await withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async (transaction) => {
        await preparation(transaction, workspaceId, id); const revision = await selectedRevision(transaction, workspaceId, id, number); const link = retainedLink(revision, purpose);
        if (!link || link.render.status !== "completed" || !link.render.outputSha256 || !link.render.outputByteSize || !link.render.outputContentType) throw new WorkspaceAccessError(409, "This print file has not completed yet.");
        return { render: link.render, filename: revision.inputVersion.filename };
      });
      let bytes: Buffer;
      try { bytes = await storage.read(selected.render.outputKey, ARTWORK_MAX_BYTES); if (bytes.length !== selected.render.outputByteSize || createHash("sha256").update(bytes).digest("hex") !== selected.render.outputSha256) throw new Error(); }
      catch { throw new WorkspaceAccessError(503, "The private print file could not be verified. Retry its download later."); }
      await withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async () => undefined);
      return { bytes, filename: `${selected.filename.replace(/\.[^.]*$/u, "").slice(0, 160)}-print-r${number}-${purpose}.${selected.render.outputContentType === "image/jpeg" ? "jpg" : "png"}`, contentType: selected.render.outputContentType!, sha256: selected.render.outputSha256! };
    },
  };
}
