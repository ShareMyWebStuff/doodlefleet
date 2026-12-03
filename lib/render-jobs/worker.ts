import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { ArtworkRender, ArtworkVersion, Prisma, PrismaClient } from "@/generated/prisma/client";
import { ARTWORK_MAX_BYTES } from "@/lib/artwork/config";
import { validateArtworkImage } from "@/lib/artwork/image";
import { ArtworkStorageError, type ArtworkStorage } from "@/lib/artwork/storage";
import { lockWorkspace } from "@/lib/workspaces/access";
import { findRenderAuthority, normalizePreviewSettings } from "@/lib/render-jobs/policy";
import { PREVIEW_MAX_BYTES, PREVIEW_RENDERER_VERSION, PreviewRenderError, renderArtworkPreview } from "@/lib/render-jobs/renderer";
import { computePrintGeometry, createPrintRenderSettings, normalizePrintRenderSettings, normalizePrintSettings, PrintGeometryError } from "@/lib/prints/geometry";
import { PRINT_MAX_BYTES, PRINT_PROOF_MAX_EDGE, PRINT_RENDERER_VERSION, PrintRenderError, renderPrintArtwork, validatePrintOutput } from "@/lib/prints/renderer";
import { normalizeMockupOpenings } from "@/lib/mockups/geometry";
import { MOCKUP_MAX_INPUT_BYTES } from "@/lib/mockups/renderer";
import { normalizeSceneRenderSettings, scenePaperRatioMatches, type SceneRenderSettings } from "@/lib/scenes/settings";
import { renderSceneArtwork, SCENE_MAX_BYTES, SCENE_RENDERER_VERSION, SceneRenderError } from "@/lib/scenes/renderer";
import { BUYER_PROOF_RENDERER_VERSION, BUYER_PROOF_PREVIEW_KIND, isBuyerProofRender, normalizeBuyerProofRenderSettings } from "@/lib/buyer-proofs/render-settings";
import { buyerProofRenderSourceInTransaction, BuyerProofRenderError } from "@/lib/buyer-proofs/render-source";
import { renderPersonalisationProduction, PersonalisationRenderError } from "@/lib/personalisation/renderer";
import { finishRenderMeasurement, startRenderMeasurement } from "@/lib/service-measurements/render-attempt";

export type RenderClaim = { id: string; workspaceId: string; leaseId: string; outputKey: string; inputVersion: ArtworkVersion };
export type RenderProcessResult = { id: string; status: "completed" | "queued" | "failed" | "lost" };
type StoredRender = ArtworkRender & { inputVersion: ArtworkVersion };
const permissionError = "The requesting workspace grant is no longer available. An authorised owner or Operator can retry this item.";
const attemptsError = "The worker stopped before a verified result was recorded and automatic attempts are exhausted. Retry this item to resume.";
class RenderWorkError extends Error { constructor(message: string, readonly terminal: boolean) { super(message); } }

export function createRenderWorker(configuration: {
  database: PrismaClient;
  storage: ArtworkStorage;
  render?: typeof renderArtworkPreview;
  printRender?: typeof renderPrintArtwork;
  sceneRender?: typeof renderSceneArtwork;
  now?: () => Date;
  leaseMs?: number;
  retryDelayMs?: number;
  maxAttempts?: number;
  concurrency?: number;
}) {
  const { database, storage } = configuration;
  const render = configuration.render ?? renderArtworkPreview;
  const printRender = configuration.printRender ?? renderPrintArtwork;
  const sceneRender = configuration.sceneRender ?? renderSceneArtwork;
  const clock = configuration.now ?? (() => new Date());
  const leaseMs = configuration.leaseMs ?? 360_000;
  const retryDelayMs = configuration.retryDelayMs ?? 5_000;
  const maxAttempts = configuration.maxAttempts ?? 3;
  const concurrency = configuration.concurrency ?? 1;
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 900_000 || !Number.isSafeInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > 300_000 || !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 3 || !Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 4) throw new Error("Use bounded render worker concurrency, leases and retries.");
  function now() { const value = new Date(clock().getTime()); if (!Number.isFinite(value.getTime())) throw new Error("A valid worker time is required."); return value; }
  function due(row: ArtworkRender, at: Date) { return (row.status === "queued" && row.nextAttemptAt <= at) || (row.status === "running" && row.leaseExpiresAt !== null && row.leaseExpiresAt <= at); }
  async function failWithoutLease(tx: Prisma.TransactionClient, row: ArtworkRender, message: string, at: Date) {
    await finishRenderMeasurement(tx, row.workspaceId, row.id, row.leaseId, "failed", at);
    await tx.artworkRender.update({ where: { id: row.id }, data: { status: "failed", leaseId: null, leaseExpiresAt: null, lastError: message, updatedAt: at } });
  }
  async function current(tx: Prisma.TransactionClient, claim: RenderClaim): Promise<{ row: StoredRender | null; revoked: boolean }> {
    await lockWorkspace(tx, claim.workspaceId);
    const row = await tx.artworkRender.findUnique({ where: { id: claim.id }, include: { inputVersion: true } });
    const at = now();
    if (!row || row.workspaceId !== claim.workspaceId || row.status !== "running" || row.leaseId !== claim.leaseId || !row.leaseExpiresAt || row.leaseExpiresAt <= at) return { row: null, revoked: false };
    const scene = row.settings && typeof row.settings === "object" && !Array.isArray(row.settings) && row.settings.kind === "scene";
    if (isBuyerProofRender(row.settings)) {
      try { await buyerProofRenderSourceInTransaction(tx, row); }
      catch { await failWithoutLease(tx, row, "The current owner, order status or purchased buyer inputs no longer authorise this proof. Open the private Proof queue.", at); return { row: null, revoked: true }; }
    } else if (!await findRenderAuthority(tx, claim.workspaceId, row.id, scene ? "scenes:render" : "artwork:upload")) { await failWithoutLease(tx, row, permissionError, at); return { row: null, revoked: true }; }
    return { row, revoked: false };
  }
  async function authorised(claim: RenderClaim) { return database.$transaction((tx) => current(tx, claim)); }
  async function failure(claim: RenderClaim, error: unknown): Promise<RenderProcessResult> {
    return database.$transaction(async (tx) => {
      const selected = await current(tx, claim);
      if (!selected.row) return { id: claim.id, status: selected.revoked ? "failed" : "lost" };
      const row = selected.row; const at = now();
      const terminal = error instanceof PreviewRenderError || error instanceof PrintRenderError || error instanceof PrintGeometryError || error instanceof SceneRenderError || error instanceof BuyerProofRenderError || error instanceof PersonalisationRenderError || (error instanceof RenderWorkError && error.terminal) || row.retryAttempt >= maxAttempts;
      const message = error instanceof PreviewRenderError || error instanceof PrintRenderError || error instanceof PrintGeometryError || error instanceof SceneRenderError || error instanceof BuyerProofRenderError || error instanceof PersonalisationRenderError || error instanceof RenderWorkError ? error.message : "Private storage could not produce a verified image. Automatic retries are bounded; retry this item if it needs attention.";
      await tx.artworkRender.updateMany({ where: { id: row.id, status: "running", leaseId: claim.leaseId }, data: {
        status: terminal ? "failed" : "queued", leaseId: null, leaseExpiresAt: null, lastError: message,
        nextAttemptAt: new Date(at.getTime() + Math.min(retryDelayMs * 2 ** Math.max(0, row.retryAttempt - 1), 300_000)), updatedAt: at,
      } });
      await finishRenderMeasurement(tx, row.workspaceId, row.id, claim.leaseId, "failed", at);
      return { id: claim.id, status: terminal ? "failed" : "queued" };
    });
  }
  async function claim(): Promise<RenderClaim | null> {
    const at = now();
    // Candidate discovery takes no row locks. Every mutation follows the same
    // workspace -> logical-render order as web retries and membership revoke.
    const candidates = await database.artworkRender.findMany({ where: { OR: [{ status: "queued", nextAttemptAt: { lte: at } }, { status: "running", leaseExpiresAt: { lte: at } }] }, orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }, { id: "asc" }], take: 50, select: { id: true, workspaceId: true } });
    for (const candidate of candidates) {
      const selected = await database.$transaction(async (tx) => {
        const lockedWorkspace = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM workspaces WHERE id = ${candidate.workspaceId} FOR UPDATE`;
        if (!lockedWorkspace.length) return null;
        const lockedRender = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM artwork_renders WHERE id = ${candidate.id}::uuid FOR UPDATE SKIP LOCKED`;
        if (!lockedRender.length) return null;
        const row = await tx.artworkRender.findUnique({ where: { id: candidate.id }, include: { inputVersion: true } });
        const checkedAt = now();
        if (!row || !due(row, checkedAt)) return null;
        if (row.status === "running" && row.leaseExpiresAt) await finishRenderMeasurement(tx, row.workspaceId, row.id, row.leaseId, "abandoned", row.leaseExpiresAt);
        const kind = row.settings && typeof row.settings === "object" && !Array.isArray(row.settings) ? row.settings.kind : null;
        if (isBuyerProofRender(row.settings)) {
          try {
            const proof = await buyerProofRenderSourceInTransaction(tx, row);
            if (proof.settings.kind === BUYER_PROOF_PREVIEW_KIND && proof.production.status !== "completed") {
              if (proof.production.status === "failed") await failWithoutLease(tx, row, "The exact production file failed. Retry that file in the Proof queue before deriving its buyer preview.", checkedAt);
              return null;
            }
          } catch { await failWithoutLease(tx, row, "This private buyer proof is superseded, cancelled or no longer authorised. Open the current order line before retrying.", checkedAt); return null; }
        } else if (!await findRenderAuthority(tx, row.workspaceId, row.id, kind === "scene" ? "scenes:render" : "artwork:upload")) { await failWithoutLease(tx, row, permissionError, checkedAt); return null; }
        if (row.retryAttempt >= maxAttempts) { await failWithoutLease(tx, row, attemptsError, checkedAt); return null; }
        const leaseId = randomUUID();
        const claimLeaseMs = configuration.leaseMs ?? (kind === "scene" ? 900_000 : kind === "print-preview" || kind === "print-full" || isBuyerProofRender(row.settings) ? 480_000 : leaseMs);
        await tx.artworkRender.update({ where: { id: row.id }, data: { status: "running", leaseId, leaseExpiresAt: new Date(checkedAt.getTime() + claimLeaseMs), attemptCount: { increment: 1 }, retryAttempt: { increment: 1 }, lastError: null, updatedAt: checkedAt } });
        await startRenderMeasurement(tx, row, leaseId, checkedAt);
        return { id: row.id, workspaceId: row.workspaceId, leaseId, outputKey: row.outputKey, inputVersion: row.inputVersion };
      });
      if (selected) return selected;
    }
    return null;
  }
  async function sceneSources(claimed: RenderClaim, settings: SceneRenderSettings) {
    return database.$transaction(async (tx) => {
      const selected = await current(tx, claimed);
      if (!selected.row) return { ...selected, snapshot: null };
      const saved = await tx.mockupTemplateVersion.findFirst({ where: { id: settings.templateVersionId, workspaceId: claimed.workspaceId }, include: { test: { include: { baseAsset: true, overlayAsset: true } } } });
      if (!saved || saved.test.status !== "completed" || saved.test.baseAssetId !== saved.baseAssetId || saved.test.overlayAssetId !== saved.overlayAssetId) throw new SceneRenderError("The exact saved template and its completed private sources are unavailable. Choose a tested template version.");
      const base = saved.test.baseAsset; const overlay = saved.test.overlayAsset;
      if (base.status !== "completed" || base.kind !== "base" || !base.width || !base.height || !base.sha256 || (overlay && (overlay.status !== "completed" || overlay.kind !== "overlay" || !overlay.sha256 || overlay.width !== base.width || overlay.height !== base.height))) throw new SceneRenderError("The saved room photograph or aligned overlay is not complete.");
      let openings;
      try { openings = normalizeMockupOpenings(saved.openings, { width: base.width, height: base.height }); }
      catch { throw new SceneRenderError("The immutable template contains unusable frame openings. Save a corrected template version before rendering."); }
      if (openings.length !== settings.assignments.length || openings.some((opening, index) => settings.assignments[index].openingId !== opening.id)) throw new SceneRenderError("The scene assignments no longer match the exact saved template's opening order.");
      const approvalIds = [...new Set(settings.assignments.map((assignment) => assignment.printApprovalId))];
      const approvals = await tx.printApproval.findMany({ where: { id: { in: approvalIds }, workspaceId: claimed.workspaceId }, include: { revision: { include: { inputVersion: true } }, render: true } });
      if (approvals.length !== approvalIds.length) throw new SceneRenderError("Choose approved print files belonging to this workspace for every opening.");
      const links = await tx.printRenderLink.findMany({ where: { workspaceId: claimed.workspaceId, purpose: "full", OR: approvals.map((approval) => ({ revisionId: approval.revisionId, renderId: approval.renderId })) }, select: { revisionId: true, renderId: true } });
      const papers = settings.assignments.map((assignment, index) => {
        const approval = approvals.find((approval) => approval.id === assignment.printApprovalId)!; const paper = approval.render; const revision = approval.revision; const opening = openings[index];
        if (paper.workspaceId !== claimed.workspaceId || revision.workspaceId !== claimed.workspaceId || paper.status !== "completed" || !paper.outputByteSize || !paper.outputWidth || !paper.outputHeight || !paper.outputSha256 || !["image/png", "image/jpeg"].includes(paper.outputContentType ?? "") || approval.outputChecksum !== paper.outputSha256 || approval.settingsHash !== revision.settingsHash || paper.inputVersionId !== revision.inputVersionId || !links.some((link) => link.revisionId === revision.id && link.renderId === paper.id)) throw new SceneRenderError(`${opening.name}: this approval does not identify a completed full-resolution print file.`);
        const actual = normalizePrintRenderSettings(paper.settings); const expected = createPrintRenderSettings(revision.inputVersion, normalizePrintSettings(revision.settings), "print-full");
        if (actual.kind !== "print-full" || JSON.stringify(actual) !== JSON.stringify(expected)) throw new SceneRenderError(`${opening.name}: the retained print settings differ from its approved revision.`);
        const geometry = computePrintGeometry(actual.source, actual.print);
        if (paper.outputWidth !== geometry.outputPixels.width || paper.outputHeight !== geometry.outputPixels.height || !scenePaperRatioMatches(opening.ratio, paper.outputWidth, paper.outputHeight)) throw new SceneRenderError(`${opening.name}: prepare and approve a print matching this opening's paper ratio. Its full border and crop are preserved in the scene.`);
        return { openingId: opening.id, objectKey: paper.outputKey, byteSize: paper.outputByteSize, sha256: approval.outputChecksum };
      });
      const firstApproval = approvals.find((approval) => approval.id === settings.assignments[0].printApprovalId)!;
      if (selected.row.inputVersionId !== firstApproval.revision.inputVersionId) throw new SceneRenderError("The scene's primary source differs from its first approved print assignment.");
      const sources = [{ objectKey: base.objectKey, byteSize: base.byteSize, sha256: base.sha256 }, ...(overlay ? [{ objectKey: overlay.objectKey, byteSize: overlay.byteSize, sha256: overlay.sha256! }] : []), ...papers];
      const unique = [...new Map(sources.map((source) => [source.objectKey, source])).values()];
      if (unique.some((source) => source.byteSize < 1 || source.byteSize > ARTWORK_MAX_BYTES) || unique.reduce((sum, source) => sum + source.byteSize, 0) > MOCKUP_MAX_INPUT_BYTES) throw new SceneRenderError("The scene's combined private inputs exceed 256 MiB. Use smaller sources or fewer distinct print files.");
      return { ...selected, snapshot: { base, overlay, openings, papers, sources: unique } };
    });
  }
  async function process(claimed: RenderClaim): Promise<RenderProcessResult> {
    try {
      const initial = await authorised(claimed);
      if (!initial.row) return { id: claimed.id, status: initial.revoked ? "failed" : "lost" };
      const row = initial.row;
      const kind = row.settings && typeof row.settings === "object" && !Array.isArray(row.settings) ? row.settings.kind : null;
      const isPrint = kind === "print-preview" || kind === "print-full";
      const isScene = kind === "scene";
      const isProof = isBuyerProofRender(row.settings);
      if (row.rendererVersion !== (isProof ? BUYER_PROOF_RENDERER_VERSION : isScene ? SCENE_RENDERER_VERSION : isPrint ? PRINT_RENDERER_VERSION : PREVIEW_RENDERER_VERSION)) throw new RenderWorkError("This renderer version is no longer installed. Queue a new render with the current renderer.", true);
      const printSettings = isPrint ? normalizePrintRenderSettings(row.settings) : null;
      const sceneSettings = isScene ? normalizeSceneRenderSettings(row.settings) : null;
      const proofSettings = isProof ? normalizeBuyerProofRenderSettings(row.settings) : null;
      const settings = printSettings || sceneSettings || proofSettings ? null : normalizePreviewSettings(row.settings);
      if (printSettings && (printSettings.source.width !== row.inputVersion.width || printSettings.source.height !== row.inputVersion.height)) throw new PrintRenderError("This saved print uses different source dimensions. Choose the correct master version and review its crop again.");
      let preview: Awaited<ReturnType<typeof renderPrintArtwork>>;
      let proofDimensions: { width: number; height: number } | null = null;
      if (proofSettings) {
        const selected = await database.$transaction(async (tx) => {
          const currentRow = await current(tx, claimed);
          return currentRow.row ? buyerProofRenderSourceInTransaction(tx, currentRow.row) : null;
        });
        if (!selected) return { id: claimed.id, status: "lost" };
        if (proofSettings.kind === BUYER_PROOF_PREVIEW_KIND) {
          const production = selected.production;
          if (production.status !== "completed" || !production.outputByteSize || !production.outputSha256 || production.outputContentType !== "image/png") throw new BuyerProofRenderError("The exact production file is not complete. Retry production before its buyer preview.");
          const bytes = await storage.read(production.outputKey, ARTWORK_MAX_BYTES);
          if (bytes.length !== production.outputByteSize || createHash("sha256").update(bytes).digest("hex") !== production.outputSha256) throw new BuyerProofRenderError("The retained production file failed its exact-byte check. Its buyer preview cannot be generated from a different image.");
          preview = await render(bytes, normalizePreviewSettings());
        } else {
          const bytes = await storage.read(selected.base.outputKey, ARTWORK_MAX_BYTES);
          if (bytes.length !== selected.base.outputByteSize || createHash("sha256").update(bytes).digest("hex") !== selected.snapshot.basePrint.checksum) throw new BuyerProofRenderError("The purchased print failed its exact-byte integrity check. Restore that retained source before retrying.");
          preview = await renderPersonalisationProduction({ base: bytes, snapshot: selected.snapshot.policy, text: selected.snapshot.text });
          proofDimensions = { width: selected.snapshot.basePrint.width, height: selected.snapshot.basePrint.height };
        }
      } else if (sceneSettings) {
        const selected = await sceneSources(claimed, sceneSettings);
        if (!selected.row || !selected.snapshot) return { id: claimed.id, status: selected.revoked ? "failed" : "lost" };
        const snapshot = selected.snapshot; const bytes = new Map<string, Buffer>();
        // Private reads and image processing happen after the scoped metadata
        // transaction; each immutable source is fetched and checked only once.
        for (const source of snapshot.sources) {
          const body = await storage.read(source.objectKey, ARTWORK_MAX_BYTES);
          if (body.length !== source.byteSize || createHash("sha256").update(body).digest("hex") !== source.sha256) throw new SceneRenderError("A saved template source or approved print failed its exact-byte integrity check. Restore that retained file before retrying.");
          bytes.set(source.objectKey, body);
        }
        preview = await sceneRender({ base: bytes.get(snapshot.base.objectKey)!, overlay: snapshot.overlay ? bytes.get(snapshot.overlay.objectKey)! : null, openings: snapshot.openings, papers: Object.fromEntries(snapshot.papers.map((paper) => [paper.openingId, bytes.get(paper.objectKey)!])) });
      } else {
        const source = await storage.read(row.inputVersion.objectKey, ARTWORK_MAX_BYTES);
        if (source.length !== row.inputVersion.byteSize || createHash("sha256").update(source).digest("hex") !== row.inputVersion.sha256) throw new RenderWorkError("The original master failed its integrity check. Restore that exact master before retrying.", true);
        preview = printSettings ? await printRender(source, printSettings) : await render(source, settings!);
      }
      const proofProduction = Boolean(proofSettings && proofSettings.kind !== BUYER_PROOF_PREVIEW_KIND);
      const maximumBytes = proofProduction ? ARTWORK_MAX_BYTES : sceneSettings ? SCENE_MAX_BYTES : printSettings ? PRINT_MAX_BYTES : PREVIEW_MAX_BYTES;
      const contentType = printSettings?.kind === "print-full" && printSettings.print.format === "jpeg" ? "image/jpeg" : "image/png";
      if (!Buffer.isBuffer(preview.bytes) || preview.bytes.length < 1 || preview.bytes.length > maximumBytes || preview.contentType !== contentType || preview.sha256 !== createHash("sha256").update(preview.bytes).digest("hex")) throw new RenderWorkError("The renderer did not produce a verifiable image for these settings. Retry this item.", true);
      const beforeWrite = await authorised(claimed);
      if (!beforeWrite.row) return { id: claimed.id, status: beforeWrite.revoked ? "failed" : "lost" };
      try { await storage.writeImmutable({ key: row.outputKey, bytes: preview.bytes, contentType }); }
      catch (error) { if (!(error instanceof ArtworkStorageError) || error.kind !== "conflict") throw error; }
      // Readback also recovers an earlier worker's uploaded file after a crash.
      // The deterministic render and exact checksum prevent attaching a wrong
      // object even when an output already exists at its permanent key.
      const retained = await storage.read(row.outputKey, maximumBytes);
      const verified = printSettings || proofProduction ? await validatePrintOutput(retained, contentType) : await validateArtworkImage(retained, contentType);
      const printGeometry = printSettings ? computePrintGeometry(printSettings.source, printSettings.print) : null;
      const wrongSize = proofSettings ? proofProduction && proofDimensions ? verified.width !== proofDimensions.width || verified.height !== proofDimensions.height : verified.width > 1600 || verified.height > 1600 : sceneSettings ? verified.width > sceneSettings.maxEdge || verified.height > sceneSettings.maxEdge : printSettings && printGeometry
        ? printSettings.kind === "print-full" ? verified.width !== printGeometry.outputPixels.width || verified.height !== printGeometry.outputPixels.height : verified.width > PRINT_PROOF_MAX_EDGE || verified.height > PRINT_PROOF_MAX_EDGE
        : verified.width > settings!.maxEdge || verified.height > settings!.maxEdge;
      if (verified.sha256 !== preview.sha256 || verified.byteSize !== preview.bytes.length || verified.width !== preview.width || verified.height !== preview.height || wrongSize) throw new RenderWorkError("The stored image differs from this version's verified render. Contact support before retrying.", true);
      return database.$transaction(async (tx) => {
        const final = await current(tx, claimed);
        if (!final.row) return { id: claimed.id, status: final.revoked ? "failed" : "lost" };
        const completedAt = now();
        const updated = await tx.artworkRender.updateMany({ where: { id: row.id, status: "running", leaseId: claimed.leaseId }, data: {
          status: "completed", outputByteSize: verified.byteSize, outputWidth: verified.width, outputHeight: verified.height, outputSha256: verified.sha256, outputContentType: contentType, completedAt,
          leaseId: null, leaseExpiresAt: null, lastError: null, updatedAt: completedAt,
        } });
        if (updated.count === 1) await finishRenderMeasurement(tx, row.workspaceId, row.id, claimed.leaseId, "completed", completedAt);
        return { id: claimed.id, status: updated.count === 1 ? "completed" : "lost" };
      });
    } catch (error) { return failure(claimed, error); }
  }
  async function runOnce(options: { concurrency?: number } = {}) {
    const parallel = options.concurrency ?? concurrency;
    if (!Number.isSafeInteger(parallel) || parallel < 1 || parallel > 4) throw new Error("Use worker concurrency from 1 to 4.");
    const claims: RenderClaim[] = [];
    // Claim sequentially so separate transactions never share one pg client;
    // processing is bounded independently and happens outside transactions.
    for (let index = 0; index < parallel; index++) { const item = await claim(); if (!item) break; claims.push(item); }
    const results = await Promise.all(claims.map((item) => process(item)));
    return { claimed: claims.length, completed: results.filter((item) => item.status === "completed").length, failed: results.filter((item) => item.status === "failed").length, queued: results.filter((item) => item.status === "queued").length, lost: results.filter((item) => item.status === "lost").length, results };
  }
  return { claim, process, runOnce };
}
