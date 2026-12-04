import "server-only";
import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ARTWORK_MAX_BYTES } from "@/lib/artwork/config";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { receiptFields, receiptHash, receiptId, receiptUuid } from "@/lib/etsy-receipts/policy";
import { readinessText, readinessTime } from "@/lib/order-readiness/policy";
import { computeOrderReadiness, type SupplierReleaseCheck } from "@/lib/order-readiness/data";
import { getSupplierConnectionService } from "@/lib/supplier-connections/runtime";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { digitalOrderFilesAvailable } from "./binding";
import { privateDigitalManifestFile } from "./data";
import type { DigitalPackManifest } from "./policy";
import { DigitalDeliveryValidationError, type DigitalOrderDetail } from "./delivery-policy";

export function createDigitalOrderService(configuration: { database: PrismaClient; storage?: ArtworkStorage; now?: () => Date; supplierRelease?: SupplierReleaseCheck }) {
  const { database, storage } = configuration;
  const supplierRelease: SupplierReleaseCheck = configuration.supplierRelease ?? ((tx, access, shopId, at) => getSupplierConnectionService().releaseInTransaction(tx, access, shopId, at));
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new DigitalDeliveryValidationError("time", "Use a valid server time."); return at; }
  async function selectedOrder(tx: Prisma.TransactionClient, workspaceId: string, orderId: string) {
    const order = await tx.order.findFirst({ where: { id: receiptId(orderId, "orderId"), workspaceId }, include: { shop: true, etsyReceipt: true } });
    if (!order) throw new WorkspaceAccessError(404, "Order not found in this workspace.");
    return order;
  }
  async function detail(tx: Prisma.TransactionClient, access: WorkspaceAccess, orderId: string): Promise<DigitalOrderDetail> {
    const order = await selectedOrder(tx, access.id, orderId), receipt = order.etsyReceipt;
    const lines = receipt ? await tx.etsyOrderTransaction.findMany({ where: { workspaceId: access.id, receiptId: receipt.id, isDigital: true }, orderBy: [{ purchaseAt: "asc" }, { transactionId: "asc" }] }) : [];
    const bindings = await digitalOrderFilesAvailable(tx) ? await tx.digitalOrderFileBinding.findMany({ where: { workspaceId: access.id, orderId }, include: { revision: { select: { number: true, releasedAt: true, fingerprint: true } }, deliveries: { orderBy: [{ occurredAt: "asc" }, { id: "asc" }] } } }) : [];
    return { access, order: { id: order.id, shopId: order.shopId, shopName: order.shop.name, receiptId: receipt?.receiptId ?? null, status: receipt?.status ?? order.status }, lines: lines.map((line) => {
      const binding = bindings.find((row) => row.lineId === line.id);
      return { lineId: line.id, transactionId: line.transactionId, sku: line.sku, title: line.title, quantity: line.quantity, purchaseAt: line.purchaseAt,
        binding: binding ? { id: binding.id, packId: binding.packId, revisionId: binding.revisionId, listingId: binding.listingId, purchaseAt: binding.purchaseAt, resolution: binding.resolution, manifest: binding.manifest as unknown as DigitalPackManifest, version: binding.revision?.number ?? null, releasedAt: binding.revision?.releasedAt ?? null, fingerprint: binding.revision?.fingerprint ?? null } : null,
        deliveries: binding?.deliveries.map((delivery) => ({ id: delivery.id, kind: delivery.kind, source: delivery.source, channel: delivery.channel, reference: delivery.reference, permissionReference: delivery.permissionReference, actorName: delivery.actorName, occurredAt: delivery.occurredAt, createdAt: delivery.createdAt })) ?? [],
        canRecordHandoff: Boolean(binding?.revisionId && binding.resolution === "resolved" && receipt?.isPaid && !["cancelled", "unpaid", "refunded", "partially_refunded"].includes(receipt.status) && order.status !== "cancelled" && line.quantity > 0),
      };
    }) };
  }
  async function selectedBinding(tx: Prisma.TransactionClient, access: WorkspaceAccess, orderId: string, lineId: string) {
    const order = await selectedOrder(tx, access.id, orderId), receipt = order.etsyReceipt;
    const line = receipt ? await tx.etsyOrderTransaction.findFirst({ where: { id: receiptUuid(lineId, "lineId"), workspaceId: access.id, receiptId: receipt.id, isDigital: true } }) : null;
    if (!line) throw new WorkspaceAccessError(404, "Digital order line not found in this receipt and workspace.");
    const binding = await tx.digitalOrderFileBinding.findFirst({ where: { workspaceId: access.id, orderId, shopId: order.shopId, lineId: line.id } });
    if (!binding?.revisionId || binding.resolution !== "resolved") throw new DigitalDeliveryValidationError("revisionId", "No released digital file pack was effective at this line's purchase time. Review its original listing and purchase-time evidence; a later pack cannot be substituted.", 409);
    return { order, receipt: receipt!, line, binding };
  }
  return {
    get(actor: WorkspaceActor, workspaceId: string, orderId: string) { return withWorkspaceAccess(database, actor, workspaceId, "manage", (tx, access) => detail(tx, access, orderId)); },
    recordHandoff(actor: WorkspaceActor, workspaceId: string, orderId: string, lineId: string, value: unknown) {
      const input = receiptFields(value, ["requestKey", "revisionId", "channel", "reference", "permissionReference", "occurredAt", "confirmed"]), requestKey = receiptUuid(input.requestKey, "requestKey"), revisionId = receiptUuid(input.revisionId, "revisionId");
      if (input.confirmed !== true) throw new DigitalDeliveryValidationError("confirmed", "Confirm that these exact purchased files were made available through the recorded permitted channel.");
      if (!["etsy_manual", "merchant_agreed"].includes(String(input.channel))) throw new DigitalDeliveryValidationError("channel", "Choose a manual Etsy handoff or a merchant-agreed channel.");
      const channel = String(input.channel), reference = readinessText(input.reference, "handoff reference", 300), permissionReference = readinessText(input.permissionReference, "permitted channel reference", 1000), occurredAt = readinessTime(input.occurredAt, "handoff time");
      const fingerprint = receiptHash({ orderId, lineId, revisionId, channel, reference, permissionReference, occurredAt: occurredAt.toISOString(), kind: "manual_handoff" });
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const selected = await selectedBinding(tx, access, orderId, lineId);
        if (selected.binding.revisionId !== revisionId) throw new DigitalDeliveryValidationError("revisionId", "Record delivery only against this line's immutable purchase-time pack version.", 409);
        const prior = await tx.digitalFileDelivery.findFirst({ where: { workspaceId, OR: [{ requestKey }, { lineId: selected.line.id, channel, reference, kind: "manual_handoff" }] } });
        if (prior) { if (prior.fingerprint !== fingerprint || prior.lineId !== selected.line.id || prior.bindingId !== selected.binding.id) throw new DigitalDeliveryValidationError("reference", "This handoff reference or retry key already belongs to different evidence.", 409); return detail(tx, access, orderId); }
        const at = now();
        if (occurredAt > at || occurredAt < selected.line.purchaseAt) throw new DigitalDeliveryValidationError("occurredAt", "Record a completed handoff time between the original purchase and the current server time.");
        const current = await computeOrderReadiness(tx, access, orderId, at, supplierRelease), ready = current.lines.find((line) => line.id === selected.line.id);
        if (!ready?.ready) throw new DigitalDeliveryValidationError("readiness", ready?.blockers.map((blocker) => blocker.message).join(" ") || "Resolve this digital line's current holds before making its files available.", 409);
        const person = await getVerifiedWorkspaceActor(tx, actor);
        const delivery = await tx.digitalFileDelivery.create({ data: { workspaceId, orderId, lineId: selected.line.id, bindingId: selected.binding.id, revisionId, kind: "manual_handoff", source: "merchant", channel, reference, permissionReference, actorId: person.id, actorName: person.name, occurredAt, createdAt: at, requestKey, fingerprint } });
        await appendGovernanceAudit(tx, { workspaceId, actor: person, action: "digital_files_made_available", subjectType: "digital_delivery", subjectId: delivery.id, version: revisionId, outcome: "confirmed", at, requestKey });
        return detail(tx, access, orderId);
      });
    },
    async download(actor: WorkspaceActor, workspaceId: string, orderId: string, lineId: string, itemId: string) {
      if (!storage) throw new WorkspaceAccessError(503, "Private file storage is unavailable.");
      const selected = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const source = await selectedBinding(tx, access, orderId, lineId);
        return privateDigitalManifestFile(tx, workspaceId, source.binding.manifest as unknown as DigitalPackManifest, itemId);
      });
      let bytes: Buffer;
      try { bytes = await storage.read(selected.objectKey, ARTWORK_MAX_BYTES); if (bytes.length !== selected.byteSize || createHash("sha256").update(bytes).digest("hex") !== selected.checksum) throw new Error(); }
      catch { throw new WorkspaceAccessError(503, "The private purchased file could not be verified. Its recorded version has not been replaced."); }
      await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => { await selectedBinding(tx, access, orderId, lineId); });
      return { bytes, filename: selected.filename, contentType: selected.contentType, sha256: selected.checksum };
    },
  };
}
