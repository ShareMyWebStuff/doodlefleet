import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { ArtworkRender, ArtworkVersion, Prisma, PrismaClient } from "@/generated/prisma/client";
import { ARTWORK_MAX_BYTES } from "@/lib/artwork/config";
import { validateArtworkImage } from "@/lib/artwork/image";
import { ArtworkStorageError, type ArtworkStorage } from "@/lib/artwork/storage";
import { lockWorkspace } from "@/lib/workspaces/access";
import { findRenderAuthority, normalizePreviewSettings } from "@/lib/render-jobs/policy";
import { PREVIEW_MAX_BYTES, PREVIEW_RENDERER_VERSION, PreviewRenderError, renderArtworkPreview } from "@/lib/render-jobs/renderer";
import { computePrintGeometry, normalizePrintRenderSettings, PrintGeometryError } from "@/lib/prints/geometry";
import { PRINT_MAX_BYTES, PRINT_PROOF_MAX_EDGE, PRINT_RENDERER_VERSION, PrintRenderError, renderPrintArtwork, validatePrintOutput } from "@/lib/prints/renderer";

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
  now?: () => Date;
  leaseMs?: number;
  retryDelayMs?: number;
  maxAttempts?: number;
  concurrency?: number;
}) {
  const { database, storage } = configuration;
  const render = configuration.render ?? renderArtworkPreview;
  const printRender = configuration.printRender ?? renderPrintArtwork;
  const clock = configuration.now ?? (() => new Date());
  const leaseMs = configuration.leaseMs ?? 360_000;
  const retryDelayMs = configuration.retryDelayMs ?? 5_000;
  const maxAttempts = configuration.maxAttempts ?? 3;
  const concurrency = configuration.concurrency ?? 1;
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 900_000 || !Number.isSafeInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > 300_000 || !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 3 || !Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 4) throw new Error("Use bounded render worker concurrency, leases and retries.");
  function now() { const value = new Date(clock().getTime()); if (!Number.isFinite(value.getTime())) throw new Error("A valid worker time is required."); return value; }
  function due(row: ArtworkRender, at: Date) { return (row.status === "queued" && row.nextAttemptAt <= at) || (row.status === "running" && row.leaseExpiresAt !== null && row.leaseExpiresAt <= at); }
  async function failWithoutLease(tx: Prisma.TransactionClient, row: ArtworkRender, message: string, at: Date) {
    await tx.artworkRender.update({ where: { id: row.id }, data: { status: "failed", leaseId: null, leaseExpiresAt: null, lastError: message, updatedAt: at } });
  }
  async function current(tx: Prisma.TransactionClient, claim: RenderClaim): Promise<{ row: StoredRender | null; revoked: boolean }> {
    await lockWorkspace(tx, claim.workspaceId);
    const row = await tx.artworkRender.findUnique({ where: { id: claim.id }, include: { inputVersion: true } });
    const at = now();
    if (!row || row.workspaceId !== claim.workspaceId || row.status !== "running" || row.leaseId !== claim.leaseId || !row.leaseExpiresAt || row.leaseExpiresAt <= at) return { row: null, revoked: false };
    if (!await findRenderAuthority(tx, claim.workspaceId, row.id)) { await failWithoutLease(tx, row, permissionError, at); return { row: null, revoked: true }; }
    return { row, revoked: false };
  }
  async function authorised(claim: RenderClaim) { return database.$transaction((tx) => current(tx, claim)); }
  async function failure(claim: RenderClaim, error: unknown): Promise<RenderProcessResult> {
    return database.$transaction(async (tx) => {
      const selected = await current(tx, claim);
      if (!selected.row) return { id: claim.id, status: selected.revoked ? "failed" : "lost" };
      const row = selected.row; const at = now();
      const terminal = error instanceof PreviewRenderError || error instanceof PrintRenderError || error instanceof PrintGeometryError || (error instanceof RenderWorkError && error.terminal) || row.retryAttempt >= maxAttempts;
      const message = error instanceof PreviewRenderError || error instanceof PrintRenderError || error instanceof PrintGeometryError || error instanceof RenderWorkError ? error.message : "Private storage could not produce a verified image. Automatic retries are bounded; retry this item if it needs attention.";
      await tx.artworkRender.updateMany({ where: { id: row.id, status: "running", leaseId: claim.leaseId }, data: {
        status: terminal ? "failed" : "queued", leaseId: null, leaseExpiresAt: null, lastError: message,
        nextAttemptAt: new Date(at.getTime() + Math.min(retryDelayMs * 2 ** Math.max(0, row.retryAttempt - 1), 300_000)), updatedAt: at,
      } });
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
        if (!await findRenderAuthority(tx, row.workspaceId, row.id)) { await failWithoutLease(tx, row, permissionError, checkedAt); return null; }
        if (row.retryAttempt >= maxAttempts) { await failWithoutLease(tx, row, attemptsError, checkedAt); return null; }
        const leaseId = randomUUID();
        const kind = row.settings && typeof row.settings === "object" && !Array.isArray(row.settings) ? row.settings.kind : null;
        const claimLeaseMs = configuration.leaseMs ?? (kind === "print-preview" || kind === "print-full" ? 480_000 : leaseMs);
        await tx.artworkRender.update({ where: { id: row.id }, data: { status: "running", leaseId, leaseExpiresAt: new Date(checkedAt.getTime() + claimLeaseMs), attemptCount: { increment: 1 }, retryAttempt: { increment: 1 }, lastError: null, updatedAt: checkedAt } });
        return { id: row.id, workspaceId: row.workspaceId, leaseId, outputKey: row.outputKey, inputVersion: row.inputVersion };
      });
      if (selected) return selected;
    }
    return null;
  }
  async function process(claimed: RenderClaim): Promise<RenderProcessResult> {
    try {
      const initial = await authorised(claimed);
      if (!initial.row) return { id: claimed.id, status: initial.revoked ? "failed" : "lost" };
      const row = initial.row;
      const kind = row.settings && typeof row.settings === "object" && !Array.isArray(row.settings) ? row.settings.kind : null;
      const isPrint = kind === "print-preview" || kind === "print-full";
      if (row.rendererVersion !== (isPrint ? PRINT_RENDERER_VERSION : PREVIEW_RENDERER_VERSION)) throw new RenderWorkError("This renderer version is no longer installed. Queue a new render with the current renderer.", true);
      const printSettings = isPrint ? normalizePrintRenderSettings(row.settings) : null;
      const settings = printSettings ? null : normalizePreviewSettings(row.settings);
      if (printSettings && (printSettings.source.width !== row.inputVersion.width || printSettings.source.height !== row.inputVersion.height)) throw new PrintRenderError("This saved print uses different source dimensions. Choose the correct master version and review its crop again.");
      const source = await storage.read(row.inputVersion.objectKey, ARTWORK_MAX_BYTES);
      if (source.length !== row.inputVersion.byteSize || createHash("sha256").update(source).digest("hex") !== row.inputVersion.sha256) throw new RenderWorkError("The original master failed its integrity check. Restore that exact master before retrying.", true);
      const preview = printSettings ? await printRender(source, printSettings) : await render(source, settings!);
      const maximumBytes = printSettings ? PRINT_MAX_BYTES : PREVIEW_MAX_BYTES;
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
      const verified = printSettings ? await validatePrintOutput(retained, contentType) : await validateArtworkImage(retained, contentType);
      const printGeometry = printSettings ? computePrintGeometry(printSettings.source, printSettings.print) : null;
      const wrongSize = printSettings && printGeometry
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
