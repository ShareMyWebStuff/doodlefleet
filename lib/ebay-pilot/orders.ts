import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { ebayHash, ebayInstant, ebayInteger, ebayJson, ebayText, type EbayPilotAttemptSnapshot } from "./data";
import type { EbayPilotFinancialCategory, EbayPilotFinancialFact, EbayPilotReceipt } from "./provider";

export type EbayPilotAttemptRow = Prisma.EbayPilotAttemptGetPayload<Record<string, never>>;
export type EbayPilotExecutionPayload = EbayPilotAttemptSnapshot & {
  accountProof: { accountId: string; permissions: string[]; checkedAt: string };
  externalListing: { id: string; url: string } | null;
  externalOrder: { id: string; lines: { id: string; externalLineId: string; variantId: string; sku: string; quantity: number; unitPriceMinor: number; currency: string }[] } | null;
  production: { variantId: string; supplierOptionId: string; printApprovalId: string; approvedFileId: string; approvedFileSha256: string }[];
};
const categories: EbayPilotFinancialCategory[] = ["gross", "discount", "buyer_postage", "tax", "marketplace_fee", "supplier_production", "supplier_postage", "supplier_charge", "refund"];
function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value)) throw new WorkspaceAccessError(409, "The provider outcome is not a usable pilot receipt. Check its original reference."); return value as Record<string, unknown>; }
function instant(value: unknown, label: string, at: Date) { const result = ebayInstant(value, label); if (result > at) throw new WorkspaceAccessError(409, "The provider's recorded time is ahead of the observation. Reconcile its original outcome."); return result.toISOString(); }
function currency(value: unknown, expected: string) { if (value !== expected) throw new WorkspaceAccessError(409, "The provider outcome does not use the exact authorised currency."); return expected; }
export function normaliseEbayPilotReceipt(value: unknown, attempt: EbayPilotAttemptRow, at: Date): EbayPilotReceipt {
  const input = object(value), snapshot = attempt.snapshot as unknown as EbayPilotAttemptSnapshot, payload = attempt.requestPayload as unknown as EbayPilotExecutionPayload;
  if (input.kind !== attempt.kind || input.reference !== attempt.reference || input.accountId !== snapshot.config.sellerAccountId) throw new WorkspaceAccessError(409, "The provider receipt belongs to another operation, reference or seller account.");
  const receipt: EbayPilotReceipt = { kind: input.kind as EbayPilotReceipt["kind"], reference: attempt.reference, accountId: snapshot.config.sellerAccountId, confirmedAt: instant(input.confirmedAt, "Provider confirmation time", at) };
  if (attempt.kind === "listing") {
    const listing = object(input.listing), id = ebayText(listing.externalListingId, "Provider listing ID", 200), url = new URL(ebayText(listing.url, "Provider listing URL", 2000));
    if (listing.state !== "active" || url.protocol !== "https:" || url.username || url.password) throw new WorkspaceAccessError(409, "The listing outcome is not a confirmed active, safely linked listing.");
    if (attempt.origin !== "fixture" && !(attempt.origin === "live" ? ["www.ebay.com", "www.ebay.co.uk"] : ["www.sandbox.ebay.com", "www.sandbox.ebay.co.uk"]).includes(url.hostname)) throw new WorkspaceAccessError(409, "The listing URL does not belong to the exact authorised eBay environment.");
    receipt.listing = { externalListingId: id, url: url.origin + url.pathname, state: "active" };
  }
  if (attempt.kind === "paid_order") {
    const order = object(input.order), externalOrderId = ebayText(order.externalOrderId, "Provider order ID", 200), purchaseAt = instant(order.purchaseAt, "Purchase time", at), sourceUpdatedAt = instant(order.sourceUpdatedAt, "Order observation time", at);
    if (!Array.isArray(order.lines) || !order.lines.length || order.lines.length > 50 || typeof order.paid !== "boolean" || typeof order.cancelled !== "boolean" || sourceUpdatedAt < purchaseAt) throw new WorkspaceAccessError(409, "The provider order is incomplete. Read back its exact original order.");
    const selected = snapshot.source.variants.find(variant => variant.variantId === snapshot.scope.variantId);
    if (!selected || !payload?.externalListing?.id) throw new WorkspaceAccessError(409, "The paid test has no exact approved variant or confirmed listing.");
    const lines = order.lines.map(value => {
      const line = object(value), externalLineId = ebayText(line.externalLineId, "Provider line ID", 200), externalListingId = ebayText(line.externalListingId, "Purchased listing ID", 200), sku = ebayText(line.sku, "Purchased SKU", 80), quantity = ebayInteger(line.quantity, "Purchased quantity", 1, 999), unitPriceMinor = ebayInteger(line.unitPriceMinor, "Purchased unit price");
      if (sku !== selected.sku || externalListingId !== payload.externalListing!.id || unitPriceMinor !== selected.priceMinor) throw new WorkspaceAccessError(409, "The purchased listing, SKU or price differs from the exact owner-authorised test.");
      return { externalLineId, externalListingId, sku, quantity, unitPriceMinor, currency: currency(line.currency, snapshot.currency) };
    });
    if (new Set(lines.map(line => line.externalLineId)).size !== lines.length || lines.reduce((sum, line) => sum + line.quantity, 0) !== snapshot.scope.quantity) throw new WorkspaceAccessError(409, "The provider test order has duplicate line identities or a different authorised quantity.");
    receipt.order = { externalOrderId, purchaseAt, sourceUpdatedAt, paid: order.paid, cancelled: order.cancelled, currency: currency(order.currency, snapshot.currency), lines };
  }
  if (attempt.kind === "dispatch") {
    const shipment = object(input.shipment), externalOrderId = ebayText(shipment.externalOrderId, "Dispatched order ID", 200);
    if (!payload?.externalOrder || externalOrderId !== payload.externalOrder.id || !Array.isArray(shipment.lines) || !shipment.lines.length || shipment.lines.length > 50) throw new WorkspaceAccessError(409, "The parcel does not identify this exact authorised order and its affected lines.");
    const lines = shipment.lines.map(value => {
      const line = object(value), externalLineId = ebayText(line.externalLineId, "Dispatched line ID", 200), quantity = ebayInteger(line.quantity, "Dispatched quantity", 1, 999), purchased = payload.externalOrder!.lines.find(row => row.externalLineId === externalLineId), source = payload.production.find(row => row.variantId === purchased?.variantId);
      if (!purchased || quantity !== purchased.quantity || !source || line.supplierOptionId !== source.supplierOptionId || line.approvedFileId !== source.approvedFileId || line.approvedFileSha256 !== source.approvedFileSha256) throw new WorkspaceAccessError(409, "The parcel's line, supplier option or exact approved file does not match the pinned production source. Reconcile any split or changed artwork before a channel update.");
      return { externalLineId, quantity, supplierOptionId: source.supplierOptionId, approvedFileId: source.approvedFileId, approvedFileSha256: source.approvedFileSha256 };
    });
    if (new Set(lines.map(line => line.externalLineId)).size !== lines.length) throw new WorkspaceAccessError(409, "A parcel line is repeated. Reconcile the exact shipped quantities.");
    receipt.shipment = { externalOrderId, externalShipmentId: ebayText(shipment.externalShipmentId, "Channel shipment ID", 200), externalSupplierOrderId: ebayText(shipment.externalSupplierOrderId, "Supplier order reference", 200), externalParcelId: ebayText(shipment.externalParcelId, "Supplier parcel reference", 200), carrier: ebayText(shipment.carrier, "Confirmed carrier", 100), trackingNumber: ebayText(shipment.trackingNumber, "Confirmed tracking reference", 200), dispatchedAt: instant(shipment.dispatchedAt, "Confirmed supplier dispatch time", at), channelConfirmedAt: instant(shipment.channelConfirmedAt, "Channel shipment confirmation time", at), lines };
    if (receipt.shipment.channelConfirmedAt < receipt.shipment.dispatchedAt) throw new WorkspaceAccessError(409, "A channel tracking update cannot precede its confirmed supplier dispatch evidence.");
  }
  if (attempt.kind === "cancellation") {
    const cancellation = object(input.cancellation), externalOrderId = ebayText(cancellation.externalOrderId, "Cancelled order ID", 200);
    if (!payload?.externalOrder || externalOrderId !== payload.externalOrder.id || cancellation.status !== "cancelled") throw new WorkspaceAccessError(409, "A requested cancellation or refund is not a confirmed cancellation of this exact order.");
    receipt.cancellation = { externalOrderId, externalCancellationId: ebayText(cancellation.externalCancellationId, "Cancellation reference", 200), cancelledAt: instant(cancellation.cancelledAt, "Confirmed cancellation time", at), status: "cancelled" };
  }
  if (input.financial !== undefined) {
    if (!Array.isArray(input.financial) || input.financial.length > 100) throw new WorkspaceAccessError(409, "The source financial observations require reconciliation.");
    receipt.financial = input.financial.map(value => {
      const fact = object(value), category = ebayText(fact.category, "Financial category", 40) as EbayPilotFinancialCategory;
      if (!categories.includes(category)) throw new WorkspaceAccessError(409, "The provider returned an unsupported financial category.");
      return { source: ebayText(fact.source, "Financial source", 40), reference: ebayText(fact.reference, "Stable financial reference", 150), category, amountMinor: ebayInteger(fact.amountMinor, "Actual amount"), currency: currency(fact.currency, snapshot.currency), occurredAt: instant(fact.occurredAt, "Financial occurrence time", at), ...(fact.externalOrderId === undefined ? {} : { externalOrderId: ebayText(fact.externalOrderId, "Financial order reference", 200) }), ...(fact.externalLineId === undefined ? {} : { externalLineId: ebayText(fact.externalLineId, "Financial line reference", 200) }) } satisfies EbayPilotFinancialFact;
    });
    if (new Set(receipt.financial.map(fact => `${fact.source}\u0000${fact.reference}`)).size !== receipt.financial.length) throw new WorkspaceAccessError(409, "A stable financial source reference is repeated in this outcome.");
    const expectedOrder = receipt.order?.externalOrderId ?? payload?.externalOrder?.id;
    for (const fact of receipt.financial) {
      if (fact.externalOrderId && fact.externalOrderId !== expectedOrder) throw new WorkspaceAccessError(409, "A financial observation refers to another order instead of this exact operation's source.");
      const lines = receipt.order?.lines ?? payload?.externalOrder?.lines ?? [];
      if (fact.externalLineId && (!fact.externalOrderId || !lines.some(line => line.externalLineId === fact.externalLineId))) throw new WorkspaceAccessError(409, "The financial line reference does not match this exact operation's purchased line.");
    }
    if (attempt.kind === "paid_order") {
      const charged = receipt.financial.filter(fact => fact.externalOrderId === receipt.order?.externalOrderId).reduce((sum, fact) => sum + (["gross", "buyer_postage", "tax"].includes(fact.category) ? fact.amountMinor : fact.category === "discount" ? -fact.amountMinor : 0), 0);
      const lineTotal = receipt.order!.lines.reduce((sum, line) => sum + line.unitPriceMinor * line.quantity, 0);
      if (Math.max(charged, lineTotal) > snapshot.spendLimitMinor) throw new WorkspaceAccessError(409, "The confirmed purchase exceeds the exact merchant-authorised test spend. Reconcile the original purchase without creating another.");
    }
  }
  return receipt;
}

/** Persist eBay's own source records next to the generic order, without
 * inventing Etsy receipt or line identities. Caller holds the workspace lock. */
export async function ingestEbayPilotReceiptInTransaction(tx: Prisma.TransactionClient, attempt: EbayPilotAttemptRow, receipt: EbayPilotReceipt, actor: WorkspaceActor, at: Date) {
  receipt = normaliseEbayPilotReceipt(receipt, attempt, at);
  const snapshot = attempt.snapshot as unknown as EbayPilotAttemptSnapshot, pilot = await tx.ebayPilot.findUniqueOrThrow({ where: { id: attempt.pilotId } }), workspace = await tx.workspace.findUniqueOrThrow({ where: { id: attempt.workspaceId }, select: { ownerId: true } });
  let order = receipt.order ? await tx.ebayPilotOrder.findUnique({ where: { pilotId_externalOrderId: { pilotId: pilot.id, externalOrderId: receipt.order.externalOrderId } } }) : null;
  if (receipt.order) {
    const value = receipt.order, original = ebayJson(value);
    if (!order) {
      const generic = await tx.order.create({ data: { id: randomUUID(), workspaceId: attempt.workspaceId, shopId: pilot.shopId, ownerId: workspace.ownerId, listingId: snapshot.source.listingId, reference: `eBay ${value.externalOrderId} (${attempt.origin})`, status: value.cancelled ? "cancelled" : value.paid ? "paid" : "pending", createdAt: new Date(value.purchaseAt), updatedAt: at } });
      order = await tx.ebayPilotOrder.create({ data: { workspaceId: attempt.workspaceId, pilotId: pilot.id, shopId: pilot.shopId, previewId: attempt.previewId, orderId: generic.id, origin: attempt.origin, providerKey: attempt.providerKey, sellerAccountId: receipt.accountId, externalOrderId: value.externalOrderId, purchaseAt: new Date(value.purchaseAt), sourceUpdatedAt: new Date(value.sourceUpdatedAt), paymentStatus: value.paid ? "paid" : "unpaid", cancellationStatus: value.cancelled ? "cancelled" : "none", cancelledAt: value.cancelled ? new Date(value.sourceUpdatedAt) : null, currency: value.currency, originalSnapshot: original, currentSnapshot: original, createdAt: at, updatedAt: at } });
    } else {
      if (order.origin !== attempt.origin || order.providerKey !== attempt.providerKey || order.sellerAccountId !== receipt.accountId || order.shopId !== pilot.shopId || order.currency !== value.currency) throw new WorkspaceAccessError(409, "The external order identity is already retained under a different source context.");
      if (new Date(value.sourceUpdatedAt) >= order.sourceUpdatedAt) order = await tx.ebayPilotOrder.update({ where: { id: order.id }, data: { sourceUpdatedAt: new Date(value.sourceUpdatedAt), paymentStatus: value.paid || order.paymentStatus === "paid" ? "paid" : "unpaid", cancellationStatus: value.cancelled || order.cancellationStatus === "cancelled" ? "cancelled" : "none", cancelledAt: order.cancelledAt ?? (value.cancelled ? new Date(value.sourceUpdatedAt) : null), currentSnapshot: original, updatedAt: at } });
      await tx.order.update({ where: { id: order.orderId }, data: { status: order.cancellationStatus === "cancelled" ? "cancelled" : order.paymentStatus === "paid" ? "paid" : "pending", updatedAt: at } });
    }
    for (const line of value.lines) {
      const selected = snapshot.source.variants.find(source => source.sku === line.sku && source.variantId === snapshot.scope.variantId);
      if (!selected) throw new WorkspaceAccessError(409, "An imported line has no exact authorised source SKU.");
      const previous = await tx.ebayPilotLine.findUnique({ where: { pilotOrderId_externalLineId: { pilotOrderId: order.id, externalLineId: line.externalLineId } } });
      if (previous && ebayHash(previous.snapshot) !== ebayHash(line)) throw new WorkspaceAccessError(409, "This external line has changed its retained purchase facts. Reconcile it without rewriting the original.");
      if (!previous) await tx.ebayPilotLine.create({ data: { workspaceId: attempt.workspaceId, pilotOrderId: order.id, ...line, variantId: selected.variantId, snapshot: ebayJson(line), createdAt: at } });
    }
  }
  const externalOrderId = receipt.shipment?.externalOrderId ?? receipt.cancellation?.externalOrderId;
  if (externalOrderId) {
    order = await tx.ebayPilotOrder.findUnique({ where: { pilotId_externalOrderId: { pilotId: pilot.id, externalOrderId } } });
    if (!order || order.origin !== attempt.origin || order.sellerAccountId !== receipt.accountId) throw new WorkspaceAccessError(409, "The confirmed result needs its exact previously imported pilot order.");
  }
  if (receipt.cancellation && order) {
    order = await tx.ebayPilotOrder.update({ where: { id: order.id }, data: { cancellationStatus: "cancelled", cancelledAt: order.cancelledAt ?? new Date(receipt.cancellation.cancelledAt), sourceUpdatedAt: new Date(Math.max(order.sourceUpdatedAt.getTime(), Date.parse(receipt.cancellation.cancelledAt))), currentSnapshot: ebayJson({ ...object(order.currentSnapshot), cancellation: receipt.cancellation }), updatedAt: at } });
    await tx.order.update({ where: { id: order.orderId }, data: { status: "cancelled", updatedAt: at } });
  }
  if (receipt.shipment && order) {
    const shipment = receipt.shipment;
    if (order.cancellationStatus === "cancelled" || order.paymentStatus !== "paid") throw new WorkspaceAccessError(409, "The order is cancelled or not confirmed paid. Its dispatch requires reconciliation.");
    const lines = await tx.ebayPilotLine.findMany({ where: { pilotOrderId: order.id, workspaceId: attempt.workspaceId } });
    for (const line of shipment.lines) if (!lines.some(purchased => purchased.externalLineId === line.externalLineId && purchased.quantity === line.quantity)) throw new WorkspaceAccessError(409, "The parcel does not cover exact retained purchased lines and quantities.");
    const existing = await tx.ebayPilotShipment.findUnique({ where: { pilotOrderId_externalShipmentId: { pilotOrderId: order.id, externalShipmentId: shipment.externalShipmentId } } });
    if (existing && ebayHash(existing.source) !== ebayHash({ providerKey: attempt.providerKey, externalSupplierOrderId: shipment.externalSupplierOrderId, externalParcelId: shipment.externalParcelId, fileSources: shipment.lines })) throw new WorkspaceAccessError(409, "This shipment reference already has different retained supplier evidence.");
    if (!existing) await tx.ebayPilotShipment.create({ data: { workspaceId: attempt.workspaceId, pilotOrderId: order.id, attemptId: attempt.id, origin: attempt.origin, externalShipmentId: shipment.externalShipmentId, carrier: shipment.carrier, trackingNumber: shipment.trackingNumber, dispatchedAt: new Date(shipment.dispatchedAt), channelConfirmedAt: new Date(shipment.channelConfirmedAt), lines: ebayJson(shipment.lines), source: ebayJson({ providerKey: attempt.providerKey, externalSupplierOrderId: shipment.externalSupplierOrderId, externalParcelId: shipment.externalParcelId, fileSources: shipment.lines }), createdAt: at } });
    // The generic order stays paid. Dispatch and delivery are distinct source
    // evidence, reconstructed from the exact confirmed shipments above.
  }
  if (order && receipt.order) {
    const scenario = snapshot.scope.scenario;
    const last = await tx.ebayPilotScenario.findFirst({ where: { pilotId: pilot.id, scenario }, orderBy: { number: "desc" } });
    if (!last || last.pilotOrderId !== order.id) { const person = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true } }); await tx.ebayPilotScenario.create({ data: { workspaceId: attempt.workspaceId, pilotId: pilot.id, scenario, number: (last?.number ?? 0) + 1, pilotOrderId: order.id, actorId: actor.id, actorName: person.name, createdAt: at } }); }
  }
  return order;
}
