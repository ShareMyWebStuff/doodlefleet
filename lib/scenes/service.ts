import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ARTWORK_MAX_BYTES } from "@/lib/artwork/config";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { normalizeMockupOpenings, type MockupOpening } from "@/lib/mockups/geometry";
import { normalizePrintSettings, type PrintSettings } from "@/lib/prints/geometry";
import { createSceneRenderSettings, scenePaperRatioMatches, type SceneAssignment, type SceneRenderSettings } from "@/lib/scenes/settings";
import { SCENE_RENDERER_VERSION } from "@/lib/scenes/renderer";
import { sceneChecksum, sceneFields, sceneHash, sceneNotes, scenePage, sceneRevision, sceneText, sceneUuid } from "@/lib/scenes/policy";
import { assertWorkspacePermission, getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";

const printInclude = { render: true, revision: { include: { inputVersion: { include: { artwork: { select: { id: true, title: true } } } } } } } as const;
const templateInclude = { template: { select: { archivedAt: true } }, test: { include: { baseAsset: true, overlayAsset: true } } } as const;
const revisionInclude = { templateVersion: true, render: true, assignments: { include: { printApproval: { include: printInclude } } }, inspection: true, decision: true } as const;
const imageInclude = { revisions: { include: revisionInclude, orderBy: { number: "desc" as const } } } as const;
type StoredPrint = Prisma.PrintApprovalGetPayload<{ include: typeof printInclude }>;
type StoredRevision = Prisma.SceneRevisionGetPayload<{ include: typeof revisionInclude }>;
type StoredImage = Prisma.SceneImageGetPayload<{ include: typeof imageInclude }>;
type RenderState = "queued" | "running" | "completed" | "failed";
export type SceneCounts = { total: number; queued: number; running: number; completed: number; failed: number; approved: number; rejected: number; awaitingReview: number };
export type ScenePrintOption = { id: string; title: string; preparationId: string; revision: number; artworkId: string; artworkTitle: string; versionId: string; versionNumber: number; width: number; height: number; checksum: string; size: PrintSettings["size"]; border: PrintSettings["border"] };
export type SceneOptions = { access: WorkspaceAccess; templates: { id: string; templateId: string; name: string; number: number; openings: MockupOpening[] }[]; prints: ScenePrintOption[]; permissions: { canRender: boolean; canApprove: boolean } };
export type SceneRevisionRecord = {
  id: string; number: number; template: { id: string; templateId: string; name: string; number: number };
  assignments: { openingId: string; openingName: string; printApprovalId: string; print: Omit<ScenePrintOption, "id"> }[];
  settings: SceneRenderSettings; settingsHash: string; jobId: string; renderId: string; rendererVersion: string; status: RenderState; attempts: number; lastError: string | null; createdAt: Date; actorName: string;
  result: { width: number; height: number; byteSize: number; sha256: string; contentType: string } | null;
  inspection: { id: string; actorName: string; createdAt: Date; outputChecksum: string; notes: string | null } | null;
  decision: { id: string; decision: "approved" | "rejected"; reason: string | null; actorName: string; createdAt: Date; outputChecksum: string } | null;
};
export type SceneDetail = { access: WorkspaceAccess; batch: { id: string; name: string; creatorName: string; createdAt: Date }; images: { id: string; displayOrder: number; currentRevision: number; current: SceneRevisionRecord; history: SceneRevisionRecord[] }[]; counts: SceneCounts; permissions: { canRender: boolean; canApprove: boolean } };
function clone<T>(value: unknown): T { return JSON.parse(JSON.stringify(value)) as T; }
function permissions(access: WorkspaceAccess) { return { canRender: true, canApprove: access.role === "owner" }; }
function printOption(row: StoredPrint): ScenePrintOption {
  const settings = normalizePrintSettings(row.revision.settings); const source = row.revision.inputVersion;
  return { id: row.id, title: row.revision.title, preparationId: row.revision.preparationId, revision: row.revision.number, artworkId: row.revision.artworkId, artworkTitle: source.artwork.title, versionId: source.id, versionNumber: source.number, width: row.render.outputWidth!, height: row.render.outputHeight!, checksum: row.outputChecksum, size: settings.size, border: settings.border };
}
function validPrint(row: StoredPrint): boolean {
  const render = row.render;
  return render.status === "completed" && render.outputSha256 === row.outputChecksum && render.outputWidth !== null && render.outputWidth > 0 && render.outputHeight !== null && render.outputHeight > 0 && render.outputByteSize !== null && render.outputByteSize > 0 && ["image/png", "image/jpeg"].includes(render.outputContentType ?? "") && row.settingsHash === row.revision.settingsHash && (render.settings as Record<string, unknown>).kind === "print-full";
}
function revisionRecord(row: StoredRevision): SceneRevisionRecord {
  const render = row.render; const openings = clone<MockupOpening[]>(row.templateVersion.openings);
  const settings = clone<SceneRenderSettings>(row.settings);
  return {
    id: row.id, number: row.number, template: { id: row.templateVersion.id, templateId: row.templateVersion.templateId, name: row.templateVersion.name, number: row.templateVersion.number },
    assignments: settings.assignments.map((assignment) => { const link = row.assignments.find((link) => link.openingId === assignment.openingId)!; const { id: _id, ...print } = printOption(link.printApproval); void _id; return { openingId: assignment.openingId, openingName: openings.find((opening) => opening.id === assignment.openingId)?.name ?? assignment.openingId, printApprovalId: link.printApprovalId, print }; }),
    settings, settingsHash: row.settingsHash, jobId: row.jobId, renderId: row.renderId, rendererVersion: render.rendererVersion, status: render.status as RenderState, attempts: render.attemptCount, lastError: render.lastError, createdAt: row.createdAt, actorName: row.actorName,
    result: render.status === "completed" && render.outputWidth && render.outputHeight && render.outputByteSize && render.outputSha256 && render.outputContentType ? { width: render.outputWidth, height: render.outputHeight, byteSize: render.outputByteSize, sha256: render.outputSha256, contentType: render.outputContentType } : null,
    inspection: row.inspection ? { id: row.inspection.id, actorName: row.inspection.actorName, createdAt: row.inspection.createdAt, outputChecksum: row.inspection.outputChecksum, notes: row.inspection.notes } : null,
    decision: row.decision ? { id: row.decision.id, decision: row.decision.decision as "approved" | "rejected", reason: row.decision.reason, actorName: row.decision.actorName, createdAt: row.decision.createdAt, outputChecksum: row.decision.outputChecksum } : null,
  };
}
function counts(images: StoredImage[]): SceneCounts {
  const result: SceneCounts = { total: images.length, queued: 0, running: 0, completed: 0, failed: 0, approved: 0, rejected: 0, awaitingReview: 0 };
  for (const image of images) { const revision = image.revisions.find((revision) => revision.number === image.currentRevision); if (!revision) throw new WorkspaceAccessError(503, "This scene batch is incomplete. Refresh before continuing."); result[revision.render.status as RenderState]++; if (revision.decision) result[revision.decision.decision as "approved" | "rejected"]++; else if (revision.render.status === "completed") result.awaitingReview++; }
  return result;
}
async function batch(transaction: Prisma.TransactionClient, workspaceId: string, id: string) {
  const row = await transaction.sceneBatch.findFirst({ where: { id: sceneUuid(id, "scene batch ID"), workspaceId } });
  if (!row) throw new WorkspaceAccessError(404, "Scene batch not found."); return row;
}
async function read(transaction: Prisma.TransactionClient, access: WorkspaceAccess, id: string): Promise<SceneDetail> {
  const row = await batch(transaction, access.id, id); const images = await transaction.sceneImage.findMany({ where: { batchId: row.id, workspaceId: access.id }, include: imageInclude, orderBy: { displayOrder: "asc" } });
  return { access, batch: { id: row.id, name: row.name, creatorName: row.creatorName, createdAt: row.createdAt }, images: images.map((image) => { const history = image.revisions.map(revisionRecord); const current = history.find((revision) => revision.number === image.currentRevision); if (!current) throw new WorkspaceAccessError(503, "This scene batch is incomplete. Refresh before continuing."); return { id: image.id, displayOrder: image.displayOrder, currentRevision: image.currentRevision, current, history }; }), counts: counts(images), permissions: permissions(access) };
}
async function image(transaction: Prisma.TransactionClient, workspaceId: string, batchId: string, imageId: string) {
  await batch(transaction, workspaceId, batchId); const row = await transaction.sceneImage.findFirst({ where: { id: sceneUuid(imageId, "scene image ID"), batchId, workspaceId }, include: imageInclude });
  if (!row) throw new WorkspaceAccessError(404, "Scene image not found in this batch."); return row;
}
function selectedRevision(row: StoredImage, number: number) { const revision = row.revisions.find((revision) => revision.number === number); if (!revision) throw new WorkspaceAccessError(404, "Scene revision not found."); return revision; }
function current(row: StoredImage, number: number) { if (row.currentRevision !== number) throw new WorkspaceAccessError(409, `This scene changed. Current revision: ${row.currentRevision}. Open that revision before continuing.`); }
function completed(row: StoredRevision, checksum: string) { if (row.render.status !== "completed" || !row.render.outputByteSize || row.render.outputSha256 !== checksum) throw new WorkspaceAccessError(409, "Wait for this exact scene output, inspect its full image and use its displayed checksum."); }

async function prepare(transaction: Prisma.TransactionClient, workspaceId: string, value: unknown, allowArchived = false) {
  const input = sceneFields(value, ["templateVersionId", "assignments"]); const templateVersionId = sceneUuid(input.templateVersionId, "saved template version ID");
  const template = await transaction.mockupTemplateVersion.findFirst({ where: { id: templateVersionId, workspaceId }, include: templateInclude });
  if (!template || (template.template.archivedAt && !allowArchived)) throw new WorkspaceAccessError(400, "Choose a saved, active template version in this workspace.");
  const base = template.test.baseAsset; const overlay = template.test.overlayAsset;
  if (template.test.status !== "completed" || base.status !== "completed" || !base.width || !base.height || (overlay && (overlay.status !== "completed" || overlay.width !== base.width || overlay.height !== base.height))) throw new WorkspaceAccessError(400, "This saved template has incomplete room sources. Open a successfully tested template version before queuing scenes.");
  const openings = normalizeMockupOpenings(template.openings, { width: base.width, height: base.height });
  const requested = createSceneRenderSettings(template.id, input.assignments as SceneAssignment[]);
  if (requested.assignments.length !== openings.length || requested.assignments.some((assignment) => !openings.some((opening) => opening.id === assignment.openingId))) throw new WorkspaceAccessError(400, "Assign one approved print to every opening in this saved template.");
  const assignments = openings.map((opening) => requested.assignments.find((assignment) => assignment.openingId === opening.id)!);
  const ids = [...new Set(assignments.map((assignment) => assignment.printApprovalId))];
  const prints = await transaction.printApproval.findMany({ where: { id: { in: ids }, workspaceId }, include: printInclude });
  if (prints.length !== ids.length || prints.some((print) => !validPrint(print))) throw new WorkspaceAccessError(400, "Choose approved full print files from this workspace. A preview or unapproved file cannot be placed in a scene.");
  for (const opening of openings) { const selected = prints.find((print) => print.id === assignments.find((assignment) => assignment.openingId === opening.id)!.printApprovalId)!; if (!scenePaperRatioMatches(opening.ratio, selected.render.outputWidth!, selected.render.outputHeight!)) throw new WorkspaceAccessError(400, `${opening.name}: choose an approved print with the same paper ratio and orientation. Prepare and approve another print instead of stretching or recropping it.`); }
  if (base.byteSize + (overlay?.byteSize ?? 0) + prints.reduce((total, print) => total + print.render.outputByteSize!, 0) > 256 * 1024 * 1024) throw new WorkspaceAccessError(400, "This scene exceeds the 256 MiB combined source-file limit. Choose smaller prepared files or a smaller room photograph.");
  const settings = createSceneRenderSettings(template.id, assignments); const settingsHash = sceneHash(settings);
  const first = prints.find((print) => print.id === assignments[0].printApprovalId)!;
  return { template, settings, settingsHash, first };
}
type Prepared = Awaited<ReturnType<typeof prepare>>;
async function addRender(transaction: Prisma.TransactionClient, workspaceId: string, jobId: string, prepared: Prepared, at: Date) {
  const inputVersionId = prepared.first.render.inputVersionId;
  let render = await transaction.artworkRender.findUnique({ where: { workspaceId_inputVersionId_settingsHash_rendererVersion: { workspaceId, inputVersionId, settingsHash: prepared.settingsHash, rendererVersion: SCENE_RENDERER_VERSION } } });
  if (!render) { const id = randomUUID(); render = await transaction.artworkRender.create({ data: { id, workspaceId, artworkId: prepared.first.render.artworkId, inputVersionId, settings: prepared.settings, settingsHash: prepared.settingsHash, rendererVersion: SCENE_RENDERER_VERSION, outputKey: `scene-images/${workspaceId}/${id}/output`, nextAttemptAt: at, createdAt: at, updatedAt: at } }); }
  const link = await transaction.renderJobItem.findUnique({ where: { jobId_renderId: { jobId, renderId: render.id } } }); if (!link) await transaction.renderJobItem.create({ data: { jobId, renderId: render.id, workspaceId } });
  return render;
}
async function addRevision(transaction: Prisma.TransactionClient, workspaceId: string, batchId: string, imageId: string, number: number, prepared: Prepared, jobId: string, requestKey: string, fingerprint: string, actor: { id: string; name: string }, at: Date) {
  const render = await addRender(transaction, workspaceId, jobId, prepared, at);
  const revision = await transaction.sceneRevision.create({ data: { workspaceId, batchId, imageId, number, templateVersionId: prepared.template.id, settings: prepared.settings, settingsHash: prepared.settingsHash, renderId: render.id, jobId, requestKey, requestFingerprint: fingerprint, actorId: actor.id, actorName: actor.name, createdAt: at } });
  for (const assignment of prepared.settings.assignments) await transaction.sceneAssignment.create({ data: { revisionId: revision.id, workspaceId, openingId: assignment.openingId, printApprovalId: assignment.printApprovalId } });
  return revision;
}

// Impact confirmation already owns the workspace lock and rechecked the saved
// dependency graph. Reuse the exact placement and durable render path while
// retaining every existing media-pack reference and terminal scene decision.
export async function queueImpactSceneReplacementInTransaction(
  transaction: Prisma.TransactionClient,
  access: WorkspaceAccess,
  input: { sourceRevisionId: string; templateVersionId: string; requestKey: string; actor: { id: string; name: string }; at: Date },
) {
  assertWorkspacePermission(access, "scenes:render");
  const source = await transaction.sceneRevision.findFirst({ where: { id: input.sourceRevisionId, workspaceId: access.id }, include: { image: true, assignments: true } });
  if (!source) throw new WorkspaceAccessError(404, "The affected scene version is no longer available in this workspace.");
  const href = `/workspaces/${access.id}/scene-images/${source.batchId}`;
  const existing = await transaction.sceneRevision.findUnique({ where: { workspaceId_requestKey: { workspaceId: access.id, requestKey: input.requestKey } } });
  if (existing) {
    if (existing.imageId !== source.imageId || existing.templateVersionId !== input.templateVersionId) throw new WorkspaceAccessError(409, "This impact render key belongs to a different scene replacement.");
    return { status: "queued", resultId: existing.id, jobId: existing.jobId, href, reason: "This exact replacement scene is already queued for review." };
  }
  if (source.image.currentRevision !== source.number) return { status: "needs_review", resultId: source.id, jobId: null, href, reason: "A newer scene revision already exists. Review that version; this impact cannot replace its later edits." };
  let prepared: Prepared;
  try { prepared = await prepare(transaction, access.id, { templateVersionId: input.templateVersionId, assignments: source.assignments.map((assignment) => ({ openingId: assignment.openingId, printApprovalId: assignment.printApprovalId })) }); }
  catch (error) {
    if (!(error instanceof WorkspaceAccessError) || error.status !== 400) throw error;
    return { status: "needs_selection", resultId: source.id, jobId: null, href: `/workspaces/${access.id}/scene-images#new-scene-images`, reason: "The replacement template's openings or paper ratios need explicit print assignments. Select the saved template and approved prints in a new scene before review; the existing media is unchanged." };
  }
  if (prepared.settingsHash === source.settingsHash) return { status: "retained", resultId: source.id, jobId: null, href, reason: "The exact saved scene settings already match this replacement." };
  const fingerprint = sceneHash({ impactSourceRevisionId: source.id, imageId: source.imageId, previousRevision: source.number, settings: prepared.settings, rendererVersion: SCENE_RENDERER_VERSION });
  const job = await transaction.renderJob.create({ data: { workspaceId: access.id, requesterId: input.actor.id, requesterName: input.actor.name, requestKey: input.requestKey, requestFingerprint: fingerprint, createdAt: input.at } });
  const revision = await addRevision(transaction, access.id, source.batchId, source.imageId, source.number + 1, prepared, job.id, input.requestKey, fingerprint, input.actor, input.at);
  await transaction.sceneImage.update({ where: { id: source.imageId }, data: { currentRevision: revision.number, updatedAt: input.at } });
  return { status: "queued", resultId: revision.id, jobId: job.id, href, reason: "A new scene version is queued. Inspect and approve it before changing any listing media." };
}

export function createSceneService(configuration: { database: PrismaClient; storage: ArtworkStorage; now?: () => Date }) {
  const { database, storage } = configuration; const clock = configuration.now ?? (() => new Date());
  function now() { const at = new Date(clock().getTime()); if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server time is required."); return at; }
  return {
    async options(actor: WorkspaceActor, workspaceId: string): Promise<SceneOptions> {
      return withWorkspaceAccess(database, actor, workspaceId, "scenes:read", async (transaction, access) => {
        const templates = await transaction.mockupTemplateVersion.findMany({ where: { workspaceId, template: { archivedAt: null } }, include: { template: { select: { archivedAt: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 });
        const prints = await transaction.printApproval.findMany({ where: { workspaceId, render: { status: "completed" } }, include: printInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 });
        return { access, templates: templates.map((template) => ({ id: template.id, templateId: template.templateId, name: template.name, number: template.number, openings: clone<MockupOpening[]>(template.openings) })), prints: prints.filter(validPrint).map(printOption), permissions: permissions(access) };
      });
    },
    async list(actor: WorkspaceActor, workspaceId: string, input: { page?: number | string } = {}) {
      const page = scenePage(input.page);
      return withWorkspaceAccess(database, actor, workspaceId, "scenes:read", async (transaction, access) => {
        const total = await transaction.sceneBatch.count({ where: { workspaceId } }); const rows = await transaction.sceneBatch.findMany({ where: { workspaceId }, include: { images: { include: imageInclude } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20, skip: (page - 1) * 20 });
        return { access, total, page, pageSize: 20, records: rows.map((row) => ({ id: row.id, name: row.name, creatorName: row.creatorName, createdAt: row.createdAt, counts: counts(row.images) })), permissions: permissions(access) };
      });
    },
    async get(actor: WorkspaceActor, workspaceId: string, id: string): Promise<SceneDetail> { return withWorkspaceAccess(database, actor, workspaceId, "scenes:read", (transaction, access) => read(transaction, access, id)); },
    async queue(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<SceneDetail> {
      const input = sceneFields(value, ["requestKey", "name", "scenes"]); const requestKey = sceneUuid(input.requestKey, "scene batch request key"); const name = sceneText(input.name, "Scene batch name");
      if (!Array.isArray(input.scenes) || input.scenes.length < 1 || input.scenes.length > 20) throw new WorkspaceAccessError(400, "Choose between 1 and 20 scenes in display order.");
      return withWorkspaceAccess(database, actor, workspaceId, "scenes:render", async (transaction, access) => {
        const existing = await transaction.sceneBatch.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        const prepared: Prepared[] = []; for (const value of input.scenes as unknown[]) prepared.push(await prepare(transaction, workspaceId, value, Boolean(existing)));
        const fingerprint = sceneHash({ name, scenes: prepared.map((scene) => scene.settings), rendererVersion: SCENE_RENDERER_VERSION });
        if (existing) { if (existing.creatorId !== actor.id || existing.requestFingerprint !== fingerprint) throw new WorkspaceAccessError(409, "This request key belongs to another scene batch."); return read(transaction, access, existing.id); }
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        const row = await transaction.sceneBatch.create({ data: { workspaceId, name, requestKey, requestFingerprint: fingerprint, creatorId: person.id, creatorName: person.name, createdAt: at } });
        const job = await transaction.renderJob.create({ data: { workspaceId, requesterId: person.id, requesterName: person.name, requestKey: randomUUID(), requestFingerprint: fingerprint, createdAt: at } });
        for (let index = 0; index < prepared.length; index++) { const scene = await transaction.sceneImage.create({ data: { batchId: row.id, workspaceId, displayOrder: index + 1, createdAt: at, updatedAt: at } }); await addRevision(transaction, workspaceId, row.id, scene.id, 1, prepared[index], job.id, randomUUID(), fingerprint, person, at); }
        return read(transaction, access, row.id);
      });
    },
    async revise(actor: WorkspaceActor, workspaceId: string, batchId: string, imageId: string, value: unknown): Promise<SceneDetail> {
      const input = sceneFields(value, ["revision", "requestKey", "templateVersionId", "assignments"]); const expected = sceneRevision(input.revision); const requestKey = sceneUuid(input.requestKey, "scene revision request key");
      return withWorkspaceAccess(database, actor, workspaceId, "scenes:render", async (transaction, access) => {
        const row = await image(transaction, workspaceId, batchId, imageId); const existing = await transaction.sceneRevision.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        const prepared = await prepare(transaction, workspaceId, { templateVersionId: input.templateVersionId, assignments: input.assignments }, Boolean(existing));
        const fingerprint = sceneHash({ imageId, previousRevision: expected, settings: prepared.settings, rendererVersion: SCENE_RENDERER_VERSION });
        if (existing) { if (existing.imageId !== imageId || existing.actorId !== actor.id || existing.requestFingerprint !== fingerprint) throw new WorkspaceAccessError(409, "This request key belongs to another scene revision."); return read(transaction, access, batchId); }
        current(row, expected); const old = selectedRevision(row, expected); if (old.decision?.decision !== "rejected") throw new WorkspaceAccessError(409, "Only a rejected scene can be revised. Preserve approved images and review unfinished images first.");
        if (old.settingsHash === prepared.settingsHash && old.render.rendererVersion === SCENE_RENDERER_VERSION) throw new WorkspaceAccessError(400, "Choose changed approved print files or a different saved template version to address the rejection.");
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now(); const job = await transaction.renderJob.create({ data: { workspaceId, requesterId: person.id, requesterName: person.name, requestKey: randomUUID(), requestFingerprint: fingerprint, createdAt: at } });
        await addRevision(transaction, workspaceId, batchId, imageId, expected + 1, prepared, job.id, requestKey, fingerprint, person, at); await transaction.sceneImage.update({ where: { id: imageId }, data: { currentRevision: expected + 1, updatedAt: at } });
        return read(transaction, access, batchId);
      });
    },
    async inspect(actor: WorkspaceActor, workspaceId: string, batchId: string, imageId: string, value: unknown): Promise<SceneDetail> {
      const input = sceneFields(value, ["revision", "outputChecksum", "fullImageReviewed", "notes"]); const expected = sceneRevision(input.revision); const checksum = sceneChecksum(input.outputChecksum); const notes = sceneNotes(input.notes);
      if (input.fullImageReviewed !== true) throw new WorkspaceAccessError(400, "Open the complete scene image and explicitly confirm its paper borders, placement and scale before recording inspection.");
      return withWorkspaceAccess(database, actor, workspaceId, "scenes:render", async (transaction, access) => {
        const row = await image(transaction, workspaceId, batchId, imageId); const revision = selectedRevision(row, expected); completed(revision, checksum);
        if (revision.inspection) { if (revision.inspection.outputChecksum !== checksum || revision.inspection.notes !== notes) throw new WorkspaceAccessError(409, "This exact scene already has a retained inspection."); return read(transaction, access, batchId); }
        current(row, expected); const person = await getVerifiedWorkspaceActor(transaction, actor);
        await transaction.sceneInspection.create({ data: { revisionId: revision.id, workspaceId, renderId: revision.renderId, outputChecksum: checksum, settingsHash: revision.settingsHash, fullImageReviewed: true, notes, actorId: person.id, actorName: person.name, createdAt: now() } });
        return read(transaction, access, batchId);
      });
    },
    async decide(actor: WorkspaceActor, workspaceId: string, batchId: string, imageId: string, value: unknown): Promise<SceneDetail> {
      const input = sceneFields(value, ["revision", "outputChecksum", "decision", "reason", "inspectedOutput"]); const expected = sceneRevision(input.revision); const checksum = sceneChecksum(input.outputChecksum); const reason = sceneNotes(input.reason);
      if (!["approved", "rejected"].includes(input.decision as string)) throw new WorkspaceAccessError(400, "Approve or reject this exact scene version."); const decision = input.decision as "approved" | "rejected";
      if (decision === "rejected" && !reason) throw new WorkspaceAccessError(400, "Explain what needs correcting before rejecting this scene.");
      if (input.inspectedOutput !== true) throw new WorkspaceAccessError(400, "Inspect the exact full scene image before deciding its checksum.");
      return withWorkspaceAccess(database, actor, workspaceId, "scenes:approve", async (transaction, access) => {
        const row = await image(transaction, workspaceId, batchId, imageId); const revision = selectedRevision(row, expected); completed(revision, checksum);
        if (revision.decision) { if (revision.decision.decision !== decision || revision.decision.outputChecksum !== checksum || revision.decision.reason !== reason) throw new WorkspaceAccessError(409, "This scene already has one retained terminal decision. Refresh to see that outcome."); return read(transaction, access, batchId); }
        current(row, expected); if (!revision.inspection || !revision.inspection.fullImageReviewed || revision.inspection.outputChecksum !== checksum || revision.inspection.settingsHash !== revision.settingsHash) throw new WorkspaceAccessError(409, "Record a full-image inspection of this exact scene before approving or rejecting it.");
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        await transaction.sceneDecision.create({ data: { revisionId: revision.id, workspaceId, inspectionId: revision.inspection.id, renderId: revision.renderId, outputChecksum: checksum, settingsHash: revision.settingsHash, decision, reason, actorId: person.id, actorName: person.name, createdAt: now() } });
        return read(transaction, access, batchId);
      });
    },
    async retry(actor: WorkspaceActor, workspaceId: string, batchId: string, imageId: string, value: unknown): Promise<SceneDetail> {
      const input = sceneFields(value, ["revision"]); const expected = sceneRevision(input.revision);
      return withWorkspaceAccess(database, actor, workspaceId, "scenes:render", async (transaction, access) => {
        const row = await image(transaction, workspaceId, batchId, imageId); current(row, expected); const revision = selectedRevision(row, expected); if (revision.render.status !== "failed" || revision.decision) throw new WorkspaceAccessError(409, "Only a failed, undecided current scene can be retried. Successful siblings remain available.");
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        await transaction.artworkRender.update({ where: { id: revision.renderId }, data: { status: "queued", retryAttempt: 0, nextAttemptAt: at, lastError: null, leaseId: null, leaseExpiresAt: null, updatedAt: at } });
        await transaction.renderRetry.create({ data: { workspaceId, renderId: revision.renderId, actorId: person.id, actorName: person.name, createdAt: at } });
        return read(transaction, access, batchId);
      });
    },
    async download(actor: WorkspaceActor, workspaceId: string, batchId: string, imageId: string, number: unknown) {
      const expected = sceneRevision(typeof number === "string" && /^\d+$/u.test(number) ? Number(number) : number);
      const selected = await withWorkspaceAccess(database, actor, workspaceId, "scenes:read", async (transaction) => { const row = await image(transaction, workspaceId, batchId, imageId); const revision = selectedRevision(row, expected); if (revision.render.status !== "completed" || !revision.render.outputSha256 || !revision.render.outputByteSize || !revision.render.outputContentType) throw new WorkspaceAccessError(409, "This exact private scene output has not completed yet."); return revision.render; });
      let bytes: Buffer; try { bytes = await storage.read(selected.outputKey, ARTWORK_MAX_BYTES); if (bytes.length !== selected.outputByteSize || createHash("sha256").update(bytes).digest("hex") !== selected.outputSha256) throw new Error(); } catch { throw new WorkspaceAccessError(503, "The retained private scene could not be verified. Retry its download later."); }
      await withWorkspaceAccess(database, actor, workspaceId, "scenes:read", async () => undefined);
      return { bytes, filename: `scene-${imageId}-v${expected}.png`, contentType: "image/png", sha256: selected.outputSha256! };
    },
  };
}
