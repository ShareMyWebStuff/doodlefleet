import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import type { StorefrontAccess } from "./access";
import type { StorefrontScopeContent, StorefrontSource } from "./policy";
import type { StorefrontOrderReceipt } from "./provider";
import { storefrontHash as hash } from "./data";

const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));
export function checkStorefrontOrder(scope: StorefrontAccess, revision: { content: Prisma.JsonValue; sources: Prisma.JsonValue }, receipt: StorefrontOrderReceipt, at: Date) {
  const content = revision.content as unknown as StorefrontScopeContent, sources = revision.sources as unknown as StorefrontSource[];
  if (!scope.pilot || !receipt.paid || receipt.cancelledAt || receipt.sourceName !== "web") throw new WorkspaceAccessError(409, "Use the actual storefront checkout's paid, non-cancelled order. A draft, API-created order or failed checkout cannot prove the buyer journey.");
  if (new URL(receipt.shop.primaryDomain).origin !== new URL(content.storeUrl).origin) throw new WorkspaceAccessError(409, "The verified Shopify storefront is not the domain in this merchant's agreed scope.");
  const purchase = Date.parse(receipt.purchaseAt), starts = Date.parse(content.purchaseStartsAt), ends = Date.parse(content.purchaseEndsAt);
  if (!Number.isFinite(purchase) || purchase > at.getTime() || purchase < starts || purchase >= ends || Date.parse(receipt.updatedAt) > at.getTime() || Date.parse(receipt.checkedAt) > at.getTime()) throw new WorkspaceAccessError(409, "This order is outside the agreed purchase window or has a future source timestamp.");
  if (receipt.currency !== content.currency || receipt.deliveryMinor !== content.deliveryMinor || receipt.discountMinor !== 0) throw new WorkspaceAccessError(409, "The actual order's currency, delivery charge or discount differs from the agreed pilot. Review its exact totals before accepting it.");
  for (const line of receipt.lines) {
    const matches = sources.filter(source => source.sku === line.sku && content.variantIds.includes(source.variantId));
    if (matches.length !== 1 || matches[0].currency !== line.currency || matches[0].priceMinor !== line.unitPriceMinor) throw new WorkspaceAccessError(409, "The order has an unmatched SKU or price. Only the exact approved catalogue variant and agreed price can prove this pilot.");
    const quantity = receipt.lines.filter(value => value.sku === line.sku).reduce((sum, value) => sum + value.quantity, 0), stock = content.stock.find(value => value.variantId === matches[0].variantId)?.quantity;
    if (stock === undefined || quantity > stock) throw new WorkspaceAccessError(409, "The purchased quantity exceeds the agreed stock for this exact SKU.");
  }
  const subtotal = receipt.lines.reduce((sum, line) => sum + line.unitPriceMinor * line.quantity, 0);
  if (!Number.isSafeInteger(subtotal) || receipt.subtotalMinor !== subtotal || receipt.totalMinor !== subtotal + receipt.deliveryMinor + (receipt.taxesIncluded ? 0 : receipt.taxMinor)) throw new WorkspaceAccessError(409, "The actual item, delivery and tax amounts do not reconcile to the order total. A client-provided price cannot replace the provider receipt.");
  return sources;
}

/** Store the provider's own order/line identities beside the generic order.
 * No Etsy receipt, proof or PrintShrimp submission is invented by an import. */
export async function ingestStorefrontOrder(tx: Prisma.TransactionClient, scope: StorefrontAccess, revision: Prisma.StorefrontScopeRevisionGetPayload<Record<string, never>>, credentialId: string, verificationId: string, receipt: StorefrontOrderReceipt, authorisationId: string | null, at: Date) {
  if (!scope.pilot) throw new WorkspaceAccessError(409, "Prepare and agree this shop's storefront pilot first.");
  const existing = await tx.storefrontVerifiedOrder.findUnique({ where: { pilotId_externalOrderId: { pilotId: scope.pilot.id, externalOrderId: receipt.externalOrderId } } });
  const sources = existing ? revision.sources as unknown as StorefrontSource[] : checkStorefrontOrder(scope, revision, receipt, at);
  let order = existing;
  if (order) {
    if (order.credentialId !== credentialId || order.origin !== receipt.origin || order.revisionId !== revision.id || order.currency !== receipt.currency || order.totalMinor !== receipt.totalMinor || order.subtotalMinor !== receipt.subtotalMinor || order.deliveryMinor !== receipt.deliveryMinor || order.taxMinor !== receipt.taxMinor || order.discountMinor !== receipt.discountMinor || order.purchaseAt.toISOString() !== receipt.purchaseAt) throw new WorkspaceAccessError(409, "The retained purchase belongs to different original store, revision, provenance or price facts. Preserve its original record and reconcile the discrepancy.");
    if (new Date(receipt.updatedAt).getTime() === order.sourceUpdatedAt.getTime() && order.paymentStatus !== (receipt.paid ? "paid" : "not_paid")) throw new WorkspaceAccessError(409, "The same provider update time contains contradictory payment states. Reconcile the current order before replacing its last confirmed status.");
    if (new Date(receipt.updatedAt) >= order.sourceUpdatedAt) order = await tx.storefrontVerifiedOrder.update({ where: { id: order.id }, data: { sourceUpdatedAt: new Date(receipt.updatedAt), paymentStatus: receipt.paid ? "paid" : "not_paid", cancelledAt: order.cancelledAt ?? (receipt.cancelledAt ? new Date(receipt.cancelledAt) : null), source: json(receipt), updatedAt: at } });
  } else {
    const generic = await tx.order.create({ data: { id: randomUUID(), workspaceId: scope.access.id, shopId: scope.shop.id, ownerId: scope.access.ownerId, listingId: null, reference: `Shopify ${receipt.orderReference} (${receipt.origin})`, status: "paid", createdAt: new Date(receipt.purchaseAt), updatedAt: at } });
    order = await tx.storefrontVerifiedOrder.create({ data: { workspaceId: scope.access.id, pilotId: scope.pilot.id, revisionId: revision.id, shopId: scope.shop.id, orderId: generic.id, credentialId, verificationId, authorisationId, origin: receipt.origin, providerKey: receipt.shop.provider, externalOrderId: receipt.externalOrderId, orderReference: receipt.orderReference, purchaseAt: new Date(receipt.purchaseAt), sourceUpdatedAt: new Date(receipt.updatedAt), paymentStatus: "paid", currency: receipt.currency, subtotalMinor: receipt.subtotalMinor, deliveryMinor: receipt.deliveryMinor, taxMinor: receipt.taxMinor, discountMinor: receipt.discountMinor, totalMinor: receipt.totalMinor, source: json(receipt), createdAt: at, updatedAt: at } });
  }
  for (const line of receipt.lines) {
    const source = sources.find(value => value.sku === line.sku), retained = await tx.storefrontVerifiedLine.findUnique({ where: { storefrontOrderId_externalLineId: { storefrontOrderId: order.id, externalLineId: line.externalLineId } } });
    if (!source || retained && hash(retained.source) !== hash(line)) throw new WorkspaceAccessError(409, "An external line changed its retained purchased SKU, variant, quantity or price. Reconcile it without replacing the original.");
    if (!retained) await tx.storefrontVerifiedLine.create({ data: { workspaceId: scope.access.id, storefrontOrderId: order.id, ...line, variantId: source.variantId, source: json(line), createdAt: at } });
  }
  const purchased = await tx.storefrontVerifiedLine.findMany({ where: { storefrontOrderId: order.id } });
  if (purchased.length !== receipt.lines.length) throw new WorkspaceAccessError(409, "This order's original distinct lines cannot be removed by a later observation.");
  for (const fulfilment of receipt.paid && order.paymentStatus === "paid" && !order.cancelledAt ? receipt.fulfilments : []) {
    if (new Date(fulfilment.updatedAt) > at || fulfilment.dispatchedAt && Date.parse(fulfilment.dispatchedAt) > at.getTime() || fulfilment.deliveredAt && Date.parse(fulfilment.deliveredAt) > at.getTime()) throw new WorkspaceAccessError(409, "The fulfillment has a future confirmation timestamp. Recheck the provider before accepting it.");
    for (const line of fulfilment.lines) if (!purchased.some(value => value.externalLineId === line.externalLineId && line.quantity <= value.quantity)) throw new WorkspaceAccessError(409, "The parcel does not identify this exact order's purchased SKU and quantities.");
    if (new Set(fulfilment.lines.map(line => line.externalLineId)).size !== fulfilment.lines.length) throw new WorkspaceAccessError(409, "The same purchased line appears twice in one parcel. Reconcile its quantities.");
    const current = await tx.storefrontFulfilment.findUnique({ where: { storefrontOrderId_externalFulfilmentId: { storefrontOrderId: order.id, externalFulfilmentId: fulfilment.externalFulfilmentId } } });
    const stage = fulfilment.deliveredAt && fulfilment.dispatchedAt ? "delivered" : fulfilment.dispatchedAt ? "dispatched" : fulfilment.tracking.length ? "label_created" : "in_production", rank = (value: string) => ["in_production", "label_created", "dispatched", "delivered"].indexOf(value);
    if (current && (new Date(fulfilment.updatedAt) < current.sourceUpdatedAt || rank(stage) < rank(current.stage))) continue;
    if (fulfilment.tracking.length > 1) throw new WorkspaceAccessError(409, "This pilot needs an unambiguous parcel-to-tracking match. Reconcile multiple tracking references before accepting dispatch.");
    const data = { verificationId, origin: receipt.origin, stage, carrier: fulfilment.tracking[0]?.company || null, trackingReference: fulfilment.tracking[0]?.number || null, dispatchedAt: current?.dispatchedAt ?? (fulfilment.dispatchedAt ? new Date(fulfilment.dispatchedAt) : null), deliveredAt: current?.deliveredAt ?? (stage === "delivered" && fulfilment.deliveredAt ? new Date(fulfilment.deliveredAt) : null), sourceUpdatedAt: new Date(fulfilment.updatedAt), source: json(fulfilment), updatedAt: at };
    if (current) await tx.storefrontFulfilment.update({ where: { id: current.id }, data });
    else await tx.storefrontFulfilment.create({ data: { ...data, workspaceId: scope.access.id, storefrontOrderId: order.id, externalFulfilmentId: fulfilment.externalFulfilmentId, createdAt: at } });
  }
  const parcels = await tx.storefrontFulfilment.findMany({ where: { storefrontOrderId: order.id, stage: { in: ["dispatched", "delivered"] } }, select: { source: true } });
  for (const line of purchased) if (parcels.reduce((sum, parcel) => sum + ((parcel.source as unknown as { lines: { externalLineId: string; quantity: number }[] }).lines.find(value => value.externalLineId === line.externalLineId)?.quantity ?? 0), 0) > line.quantity) throw new WorkspaceAccessError(409, "Confirmed parcels exceed the purchased quantity. Reconcile the duplicate or split shipment references.");
  const retainedPayment = (order.source as unknown as { paymentStatus?: string }).paymentStatus;
  await tx.order.update({ where: { id: order.orderId }, data: { status: order.cancelledAt ? "cancelled" : order.paymentStatus === "paid" ? "paid" : retainedPayment === "REFUNDED" ? "refunded" : "pending", updatedAt: at } });
  return order;
}
