import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ARTWORK_MAX_BYTES } from "@/lib/artwork/config";
import { artworkFields, artworkUuid } from "@/lib/artwork/policy";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { normalizePreviewSettings, renderPage, type PreviewSettings } from "@/lib/render-jobs/policy";
import { normalizePrintRenderSettings, computePrintGeometry, type PrintRenderSettings } from "@/lib/prints/geometry";
import { PREVIEW_RENDERER_VERSION } from "@/lib/render-jobs/renderer";
import { normalizeSceneRenderSettings, type SceneRenderSettings } from "@/lib/scenes/settings";
import { isBuyerProofRender, BUYER_PROOF_PRODUCTION_KIND, BUYER_PROOF_PREVIEW_KIND } from "@/lib/buyer-proofs/render-settings";
import { assertWorkspacePermission, getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";

const inputInclude = { artwork: { select: { id: true, title: true } } } as const;
const itemInclude = { render: { include: { inputVersion: { include: inputInclude } } } } as const;
const jobInclude = { items: { include: itemInclude, orderBy: { renderId: "asc" as const } }, printLinks: { select: { renderId: true, revision: { select: { preparationId: true, number: true, artworkId: true } } } } } as const;
type StoredJob = Prisma.RenderJobGetPayload<{ include: typeof jobInclude }>;
type StoredItem = StoredJob["items"][number];
export type RenderStatus = "queued" | "running" | "completed" | "failed";
export type RenderCounts = { total: number; queued: number; running: number; completed: number; failed: number };
export type RenderJobSummary = { id: string; requester: { id: string; name: string }; createdAt: Date; status: RenderStatus; counts: RenderCounts };
export type RenderJobItemRecord = {
  id: string; artwork: { id: string; title: string }; inputVersion: { id: string; number: number; filename: string };
  kind: "preview" | "print-preview" | "print-full" | "scene";
  settings: PreviewSettings | (PrintRenderSettings & { maxEdge: number }) | SceneRenderSettings; rendererVersion: string; status: RenderStatus; attempts: number;
  lastError: string | null; nextAttemptAt: Date; completedAt: Date | null; canRetry: boolean;
  result: { contentType: string; byteSize: number; width: number; height: number; sha256: string } | null;
  printPreparation?: { id: string; revision: number; artworkId: string };
  scene?: { id: string; batchId: string; revision: number };
};
export type RenderJobDetail = { access: WorkspaceAccess; job: RenderJobSummary; items: RenderJobItemRecord[]; permissions: { canQueue: boolean } };
function summary(row: StoredJob): RenderJobSummary {
  const counts: RenderCounts = { total: row.items.length, queued: 0, running: 0, completed: 0, failed: 0 };
  for (const item of row.items) counts[item.render.status as RenderStatus]++;
  const status: RenderStatus = counts.running ? "running" : counts.queued ? "queued" : counts.failed ? "failed" : "completed";
  return { id: row.id, requester: { id: row.requesterId, name: row.requesterName }, createdAt: row.createdAt, status, counts };
}
function itemRecord(item: StoredItem): RenderJobItemRecord {
  const row = item.render; const source = row.inputVersion;
  const raw = row.settings as Record<string, unknown>;
  const isPrint = raw.kind === "print-preview" || raw.kind === "print-full";
  const scene = raw.kind === "scene" ? normalizeSceneRenderSettings(row.settings) : null;
  const normalized = scene ?? (isPrint ? normalizePrintRenderSettings(row.settings) : normalizePreviewSettings(row.settings));
  const print = isPrint ? normalized as PrintRenderSettings : null;
  const geometry = print ? computePrintGeometry(print.source, print.print) : null;
  const settings = scene ?? (print ? { ...print, maxEdge: print.kind === "print-preview" ? 1600 : Math.max(geometry!.outputPixels.width, geometry!.outputPixels.height) } : normalized as PreviewSettings);
  return {
    id: row.id, artwork: source.artwork, inputVersion: { id: source.id, number: source.number, filename: source.filename },
    kind: scene ? "scene" : print?.kind ?? "preview", settings, rendererVersion: row.rendererVersion, status: row.status as RenderStatus,
    attempts: row.attemptCount, lastError: row.lastError, nextAttemptAt: row.nextAttemptAt, completedAt: row.completedAt,
    canRetry: row.status === "failed", result: row.status === "completed" && row.outputByteSize !== null && row.outputWidth !== null && row.outputHeight !== null && row.outputSha256 && row.outputContentType ? { contentType: row.outputContentType, byteSize: row.outputByteSize, width: row.outputWidth, height: row.outputHeight, sha256: row.outputSha256 } : null,
  };
}
async function storedJob(transaction: Prisma.TransactionClient, workspaceId: string, id: string) {
  const row = await transaction.renderJob.findFirst({ where: { id: artworkUuid(id, "job ID"), workspaceId }, include: jobInclude });
  if (!row) throw new WorkspaceAccessError(404, "Render job not found.");
  return row;
}
async function detail(row: StoredJob, access: WorkspaceAccess, transaction: Prisma.TransactionClient): Promise<RenderJobDetail> {
  // Earlier genuine migrations still seed ordinary preview/print jobs before
  // the scene tables exist. Only scene outputs need the additional relation.
  const sceneIds = row.items.filter((item) => (item.render.settings as Record<string, unknown>).kind === "scene").map((item) => item.renderId);
  const scenes = sceneIds.length ? await transaction.sceneRevision.findMany({ where: { jobId: row.id, workspaceId: access.id, renderId: { in: sceneIds } }, select: { renderId: true, imageId: true, batchId: true, number: true, image: { select: { displayOrder: true } } } }) : [];
  return { access, job: summary(row), items: row.items.map((item) => {
    const record = itemRecord(item); const scene = scenes.filter((link) => link.renderId === item.renderId).sort((a, b) => a.image.displayOrder - b.image.displayOrder || a.number - b.number || a.imageId.localeCompare(b.imageId))[0];
    if (scene) return { ...record, scene: { id: scene.imageId, batchId: scene.batchId, revision: scene.number } };
    const link = row.printLinks.find((link) => link.renderId === item.renderId);
    return link ? { ...record, printPreparation: { id: link.revision.preparationId, revision: link.revision.number, artworkId: link.revision.artworkId } } : record;
  }), permissions: { canQueue: true } };
}
function sceneAccess(row: StoredJob, access: WorkspaceAccess, operation: "read" | "render" = "read") {
  if (row.items.some((item) => isBuyerProofRender(item.render.settings))) throw new WorkspaceAccessError(403, "Use the private Proof queue to inspect or retry buyer files.");
  if (row.items.some((item) => (item.render.settings as Record<string, unknown>).kind === "scene")) assertWorkspacePermission(access, operation === "read" ? "scenes:read" : "scenes:render");
}
function hash(value: string) { return createHash("sha256").update(value).digest("hex"); }

export async function enqueueRenderJobInTransaction(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: { id: string; name: string }, input: { requestKey: string; versionIds: string[]; settings: PreviewSettings | PrintRenderSettings; rendererVersion: string; outputPrefix: "artwork-previews" | "artwork-prints"; fingerprint?: string }, at: Date): Promise<RenderJobDetail> {
  const workspaceId = access.id;
  const versionIds = [...new Set(input.versionIds)].sort();
  const settingsHash = hash(JSON.stringify(input.settings));
  const fingerprint = input.fingerprint ?? hash(JSON.stringify({ versionIds, settings: input.settings, rendererVersion: input.rendererVersion }));
  const existing = await transaction.renderJob.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey: input.requestKey } }, include: jobInclude });
  if (existing) {
    if (existing.requesterId !== actor.id || existing.requestFingerprint !== fingerprint) throw new WorkspaceAccessError(409, "This request key already belongs to another render request.");
    return detail(existing, access, transaction);
  }
  const versions = await transaction.artworkVersion.findMany({ where: { id: { in: versionIds }, workspaceId }, select: { id: true, artworkId: true } });
  if (versions.length !== versionIds.length) throw new WorkspaceAccessError(404, "Choose completed artwork versions in this workspace.");
  const job = await transaction.renderJob.create({ data: { workspaceId, requesterId: actor.id, requesterName: actor.name, requestKey: input.requestKey, requestFingerprint: fingerprint, createdAt: at } });
  for (const versionId of versionIds) {
    let output = await transaction.artworkRender.findUnique({ where: { workspaceId_inputVersionId_settingsHash_rendererVersion: { workspaceId, inputVersionId: versionId, settingsHash, rendererVersion: input.rendererVersion } } });
    if (!output) {
      const id = randomUUID(); const source = versions.find((version) => version.id === versionId)!;
      output = await transaction.artworkRender.create({ data: { id, workspaceId, artworkId: source.artworkId, inputVersionId: versionId, settings: input.settings, settingsHash, rendererVersion: input.rendererVersion, outputKey: `${input.outputPrefix}/${workspaceId}/${id}/output`, nextAttemptAt: at, createdAt: at, updatedAt: at } });
    }
    await transaction.renderJobItem.create({ data: { jobId: job.id, renderId: output.id, workspaceId } });
  }
  return detail(await storedJob(transaction, workspaceId, job.id), access, transaction);
}

export function createRenderJobService(configuration: { database: PrismaClient; storage: ArtworkStorage; now?: () => Date }) {
  const { database, storage } = configuration;
  const clock = configuration.now ?? (() => new Date());
  function now() { const at = new Date(clock().getTime()); if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server time is required."); return at; }
  return {
    async queue(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<RenderJobDetail> {
      const input = artworkFields(value, ["requestKey", "versionIds", "settings"]);
      const requestKey = artworkUuid(input.requestKey, "render request key");
      if (!Array.isArray(input.versionIds) || input.versionIds.length < 1 || input.versionIds.length > 25) throw new WorkspaceAccessError(400, "Select between 1 and 25 completed artwork versions.");
      const versionIds = [...new Set(input.versionIds.map((id) => artworkUuid(id, "artwork version ID")))].sort();
      const settings = normalizePreviewSettings(input.settings);
      const fingerprint = hash(JSON.stringify({ versionIds, settings, rendererVersion: PREVIEW_RENDERER_VERSION }));
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:upload", async (transaction, access) => {
        const current = await getVerifiedWorkspaceActor(transaction, actor);
        return enqueueRenderJobInTransaction(transaction, access, current, { requestKey, versionIds, settings, rendererVersion: PREVIEW_RENDERER_VERSION, outputPrefix: "artwork-previews", fingerprint }, now());
      });
    },
    async list(actor: WorkspaceActor, workspaceId: string, input: { page?: number | string } = {}) {
      const page = renderPage(input.page);
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async (transaction, access) => {
        // Buyer proof jobs contain private order work. Artwork membership is
        // intentionally insufficient, including for aggregate job counts.
        const where: Prisma.RenderJobWhereInput = { workspaceId, items: { none: { render: { OR: [{ settings: { path: ["kind"], equals: BUYER_PROOF_PRODUCTION_KIND } }, { settings: { path: ["kind"], equals: BUYER_PROOF_PREVIEW_KIND } }] } } } };
        const total = await transaction.renderJob.count({ where });
        const rows = await transaction.renderJob.findMany({ where, include: jobInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20, skip: (page - 1) * 20 });
        for (const row of rows) sceneAccess(row, access);
        return { access, total, page, pageSize: 20, records: rows.map(summary) };
      });
    },
    async get(actor: WorkspaceActor, workspaceId: string, jobId: string): Promise<RenderJobDetail> {
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async (transaction, access) => { const row = await storedJob(transaction, workspaceId, jobId); sceneAccess(row, access); return detail(row, access, transaction); });
    },
    async retry(actor: WorkspaceActor, workspaceId: string, jobId: string, renderId: string): Promise<RenderJobDetail> {
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:upload", async (transaction, access) => {
        const job = await storedJob(transaction, workspaceId, jobId); const id = artworkUuid(renderId, "render item ID");
        sceneAccess(job, access, "render");
        const item = job.items.find((item) => item.renderId === id);
        if (!item) throw new WorkspaceAccessError(404, "Render item not found in this job.");
        if (item.render.status !== "failed") throw new WorkspaceAccessError(409, "Only failed items can be retried. Refresh the job to see its current progress.");
        const current = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        const updated = await transaction.artworkRender.updateMany({ where: { id, workspaceId, status: "failed" }, data: { status: "queued", retryAttempt: 0, nextAttemptAt: at, lastError: null, leaseId: null, leaseExpiresAt: null, updatedAt: at } });
        if (updated.count !== 1) throw new WorkspaceAccessError(409, "This item has already progressed. Refresh the job.");
        await transaction.renderRetry.create({ data: { workspaceId, renderId: id, actorId: current.id, actorName: current.name, createdAt: at } });
        return detail(await storedJob(transaction, workspaceId, jobId), access, transaction);
      });
    },
    async download(actor: WorkspaceActor, workspaceId: string, jobId: string, renderId: string) {
      const selected = await withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async (transaction, access) => {
        const job = await storedJob(transaction, workspaceId, jobId); const item = job.items.find((item) => item.renderId === artworkUuid(renderId, "render item ID"));
        sceneAccess(job, access);
        if (!item) throw new WorkspaceAccessError(404, "Render item not found in this job.");
        if (item.render.status !== "completed" || !item.render.outputSha256 || !item.render.outputByteSize || !item.render.outputContentType) throw new WorkspaceAccessError(409, "This preview has not completed yet.");
        return item.render;
      });
      let bytes: Buffer;
      try { bytes = await storage.read(selected.outputKey, ARTWORK_MAX_BYTES); if (bytes.length !== selected.outputByteSize || createHash("sha256").update(bytes).digest("hex") !== selected.outputSha256) throw new Error(); }
      catch { throw new WorkspaceAccessError(503, "The private preview could not be verified. Retry the download later."); }
      await withWorkspaceAccess(database, actor, workspaceId, (selected.settings as Record<string, unknown>).kind === "scene" ? "scenes:read" : "artwork:read", async () => undefined);
      const extension = selected.outputContentType === "image/jpeg" ? "jpg" : "png";
      const print = (selected.settings as Record<string, unknown>).kind;
      const label = print === "scene" ? "scene" : print === "print-full" ? "print" : print === "print-preview" ? "print-preview" : "preview";
      const name = selected.inputVersion.filename.replace(/\.[^.]*$/u, "").slice(0, 180);
      return { bytes, filename: `${name}-version-${selected.inputVersion.number}-${label}.${extension}`, contentType: selected.outputContentType!, sha256: selected.outputSha256! };
    },
  };
}
