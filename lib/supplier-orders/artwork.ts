import "server-only";

import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import { createHash, randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { artworkUuid } from "@/lib/artwork/policy";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { currentProofSourceInTransaction } from "@/lib/buyer-proofs/data";
import { authOrigin } from "@/lib/env";
import { lockWorkspace, WorkspaceAccessError } from "@/lib/workspaces/access";
import { getSupplierOrderAccessInTransaction } from "./access";
import { supplierOrderHash, type SupplierOrderSnapshot } from "./policy";
import { cancellationQuantities } from "@/lib/order-cancellations/quantities";
import { sentSupplierSnapshot } from "./cancellations";
import { PRINTSHRIMP_ORDER_FILE_MAX_BYTES } from "./provider";

const hash = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
type Input = { workspaceId: string; intentId: string; lineId: string; renderId: string; objectKey: string; checksum: string; contentType: string; byteSize: number; width: number; height: number; expiresAt?: Date };
function unavailable(status = 404): never { throw new WorkspaceAccessError(status, "This private supplier artwork link is unavailable or expired."); }

/** A capability serves only the exact immutable file pinned by one persisted
 * intent and line. The raw secret is neither retained nor returned to a seller
 * DTO; it is supplied only to the authorised supplier request. */
export function createSupplierArtworkDelivery(configuration: { database: PrismaClient; storage: ArtworkStorage; baseURL?: string; now?: () => Date }) {
  const { database, storage } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) unavailable(); return at; }
  async function authorised(tx: Prisma.TransactionClient, intentId: string, lineId: string, token: unknown) {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(token)) unavailable();
    const row = await tx.supplierSubmissionFile.findFirst({ where: { intentId, lineId, tokenHash: hash(token) }, include: { intent: true, render: true, line: { include: { receipt: { include: { order: true } } } } } });
    if (!row || row.expiresAt <= now()) unavailable(410);
    await assertHandoverConnectionOpen(tx, row.workspaceId, row.intent.connectionId);
    const { intent, render, line } = row;
    const deliveryState = ["running", "submitted", "needs_reconciliation"].includes(intent.status) || intent.status === "queued" && intent.phase === "reconciling";
    if (!intent.sendStartedAt || !deliveryState || intent.workspaceId !== row.workspaceId || intent.orderId !== line.receipt.orderId || !line.receipt.isPaid || ["cancelled", "refunded", "partially_refunded", "unpaid"].includes(line.receipt.order.status) || line.isDigital || line.mappingStatus !== "matched") unavailable(409);
    const requester = await tx.user.findUnique({ where: { id: intent.requesterId }, select: { id: true, role: true, emailVerified: true, banned: true } });
    if (!requester) unavailable();
    const authority = await getSupplierOrderAccessInTransaction(tx, requester, row.workspaceId, intent.shopId, now());
    if (authority.grantId !== intent.grantId) unavailable(409);
    const assignment = await tx.supplierShopFulfilment.findFirst({ where: { workspaceId: row.workspaceId, shopId: intent.shopId, connectionId: intent.connectionId } });
    const account = assignment ? await tx.supplierAccountConnection.findFirst({ where: { id: intent.connectionId, workspaceId: row.workspaceId, generation: intent.connectionGeneration, status: { not: "disconnected" } }, select: { id: true } }) : null;
    if (!account || supplierOrderHash(intent.snapshot) !== intent.snapshotHash) unavailable(409);
    const snapshot = await sentSupplierSnapshot(tx,intent), saved = snapshot.lines.find((item) => item.lineId === row.lineId), file = saved?.file,ledger=await cancellationQuantities(tx,intent.workspaceId,intent.orderId),remaining=Math.max(0,((line.originalSnapshot as {quantity?:number}).quantity??line.quantity)-(ledger.quantities.get(line.id)??0));
    if (!saved || !file || saved.quantity > line.quantity || saved.quantity > remaining || saved.variantId !== line.variantId || file.renderId !== row.renderId || file.objectKey !== row.objectKey || file.checksum !== row.checksum || file.contentType !== row.contentType || file.byteSize !== row.byteSize || file.width !== row.width || file.height !== row.height) unavailable(409);
    if (render.workspaceId !== row.workspaceId || render.status !== "completed" || render.outputKey !== row.objectKey || render.outputSha256 !== row.checksum || render.outputByteSize !== row.byteSize || render.outputContentType !== row.contentType || render.outputWidth !== row.width || render.outputHeight !== row.height || row.byteSize < 1 || row.byteSize > PRINTSHRIMP_ORDER_FILE_MAX_BYTES || !["image/png", "image/jpeg"].includes(row.contentType)) unavailable(409);
    if (file.proofVersionId) {
      const state = await tx.buyerProofState.findFirst({ where: { lineId: row.lineId, workspaceId: row.workspaceId, currentVersionId: file.proofVersionId, correctionRequired: false } });
      const version = state ? await tx.buyerProofVersion.findFirst({ where: { id: file.proofVersionId, workspaceId: row.workspaceId, lineId: row.lineId, stateId: state.id, productionRenderId: row.renderId }, include: { decision: true } }) : null;
      const decision = version?.decision;
      if (!version || decision?.decision !== "approved" || decision.productionReference !== row.objectKey || decision.contentHash !== row.checksum) unavailable(409);
      const current = await currentProofSourceInTransaction(tx, row.workspaceId, row.lineId);
      if (current.inputFingerprint !== version.inputFingerprint || current.policyVersion.id !== version.policyVersionId) unavailable(409);
    }
    return row;
  }
  return {
    async createInTransaction(tx: Prisma.TransactionClient, input: Input) {
      const at = now(), intentId = artworkUuid(input.intentId, "submission intent"), lineId = artworkUuid(input.lineId, "order line");
      const intent = await tx.supplierSubmissionIntent.findFirst({ where: { id: intentId, workspaceId: input.workspaceId } });
      if (!intent || intent.sendStartedAt || !["queued", "running"].includes(intent.status)) unavailable(409);
      const snapshot = intent.snapshot as unknown as SupplierOrderSnapshot, saved = snapshot.lines.find((line) => line.lineId === lineId)?.file;
      if (supplierOrderHash(snapshot) !== intent.snapshotHash || !saved || saved.renderId !== input.renderId || saved.objectKey !== input.objectKey || saved.checksum !== input.checksum || saved.byteSize !== input.byteSize || saved.contentType !== input.contentType || saved.width !== input.width || saved.height !== input.height || input.byteSize < 1 || input.byteSize > PRINTSHRIMP_ORDER_FILE_MAX_BYTES) unavailable(409);
      const expiresAt = input.expiresAt ?? new Date(at.getTime() + 60 * 60_000);
      if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= at || expiresAt.getTime() - at.getTime() > 24 * 60 * 60_000) unavailable(409);
      const token = randomBytes(32).toString("base64url"), tokenHash = hash(token), existing = await tx.supplierSubmissionFile.findUnique({ where: { intentId_lineId: { intentId, lineId } } });
      const data = { workspaceId: input.workspaceId, intentId, lineId, renderId: input.renderId, objectKey: input.objectKey, checksum: input.checksum, contentType: input.contentType, byteSize: input.byteSize, width: input.width, height: input.height, tokenHash, expiresAt };
      const record = existing ? await tx.supplierSubmissionFile.update({ where: { id: existing.id }, data: { renderId: input.renderId, objectKey: input.objectKey, checksum: input.checksum, contentType: input.contentType, byteSize: input.byteSize, width: input.width, height: input.height, tokenHash, expiresAt } }) : await tx.supplierSubmissionFile.create({ data: { ...data, createdAt: at } });
      const url = new URL(`/api/supplier-order-artwork/${intentId}/${lineId}`, configuration.baseURL ?? authOrigin());
      if (url.protocol !== "https:" || url.username || url.password) throw new WorkspaceAccessError(409, "Supplier artwork delivery requires the configured public HTTPS application origin.");
      url.searchParams.set("token", token);
      return { id: record.id, url: url.toString(), expiresAt };
    },
    async file(intentValue: string, lineValue: string, token: unknown) {
      const intentId = artworkUuid(intentValue, "submission intent"), lineId = artworkUuid(lineValue, "order line");
      const initial = await database.supplierSubmissionIntent.findUnique({ where: { id: intentId }, select: { workspaceId: true } });
      if (!initial) unavailable();
      async function inspect() { return database.$transaction(async (tx) => { await lockWorkspace(tx, initial!.workspaceId); return authorised(tx, intentId, lineId, token); }); }
      const row = await inspect(), bytes = await storage.read(row.objectKey, PRINTSHRIMP_ORDER_FILE_MAX_BYTES);
      if (bytes.byteLength !== row.byteSize || hash(bytes) !== row.checksum) throw new WorkspaceAccessError(503, "The retained supplier production file failed its exact-byte check.");
      const current = await inspect();
      if (current.id !== row.id || current.objectKey !== row.objectKey || current.checksum !== row.checksum) unavailable(409);
      return { bytes, filename: `supplier-production-${row.lineId}.${row.contentType === "image/png" ? "png" : "jpg"}`, contentType: row.contentType, sha256: row.checksum };
    },
  };
}
export type SupplierArtworkDelivery = ReturnType<typeof createSupplierArtworkDelivery>;
