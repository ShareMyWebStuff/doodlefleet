import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createBuyerProofService } from "../../lib/buyer-proofs/service";
import type { BuyerProofDetail, BuyerProofNotification } from "../../lib/buyer-proofs/policy";
import { createRenderWorker } from "../../lib/render-jobs/worker";
import { readyOrderReadinessCatalogue, readinessFixtureIds } from "./order-readiness-fixtures";
import { etsyRawReceipt, etsyRawTransaction } from "./etsy-receipt-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

export function buyerProofToken(url: string) { const token = new URLSearchParams(new URL(url).hash.slice(1)).get("token"); assert.ok(token, "The private capability belongs in a fragment, not a request URL."); return token; }
export function currentBuyerProof(detail: BuyerProofDetail) { const version = detail.versions.find((item) => item.id === detail.currentVersionId); assert.ok(version); return version; }

/** Actual purchase-time policy, approved paper and encrypted receipt history. */
export async function readyBuyerProofCatalogue(context: SceneFixtureContext, shopId: string) {
  const retained = await readyOrderReadinessCatalogue(context, shopId), { actor, workspaceId, database, store, now } = context;
  await retained.mapNursery();
  const notifications = new Map<string, BuyerProofNotification>(), notificationCalls: string[] = [];
  let failAfterDelivery = false;
  const notificationAdapter = { async send(message: BuyerProofNotification) { notificationCalls.push(message.idempotencyKey); if (!notifications.has(message.idempotencyKey)) notifications.set(message.idempotencyKey, structuredClone(message)); if (failAfterDelivery) { failAfterDelivery = false; throw new Error("The local notification response was lost after delivery."); } } };
  const service = createBuyerProofService({ database, storage: store.storage, baseURL: "https://doodlefleet.example.test", now, supplierRelease: retained.supplierRelease, notificationAdapter });
  const orderId = retained.order.order.id, lineId = retained.order.lines.find((line) => line.transactionId === readinessFixtureIds.nurseryTransaction)!.id;
  async function wording(value: string, targetOrderId = orderId, transactionId = readinessFixtureIds.nurseryTransaction) {
    const data = await retained.readinessService.get(actor, workspaceId, targetOrderId); assert.ok(data.buyer);
    return retained.readinessService.saveBuyer(actor, workspaceId, targetOrderId, { expectedEvidenceId: data.buyer.id, addressAvailability: data.buyer.addressAvailability, address: data.buyer.address, gift: data.buyer.gift, personalisation: { ...data.buyer.personalisation, [transactionId]: value }, reference: "The merchant recorded the buyer's exact requested text for this local proof fixture.", requestKey: randomUUID() });
  }
  await wording("Elodie");
  async function drain(targetLineId = lineId) {
    for (let pass = 0; pass < 12; pass++) {
      const detail = await service.getLine(actor, workspaceId, targetLineId), version = currentBuyerProof(detail);
      if (version.production.status === "completed" && version.preview.status === "completed") return detail;
      assert.notEqual(version.production.status, "failed", version.production.error ?? "The production fixture failed."); assert.notEqual(version.preview.status, "failed", version.preview.error ?? "The preview fixture failed.");
      await createRenderWorker({ database, storage: store.storage, now, concurrency: 1, retryDelayMs: 1 }).runOnce();
    }
    throw new Error("The bounded local buyer-proof render did not finish.");
  }
  async function generate(expectedVersion: number | null, revisionReason = "Generate the requested buyer wording from the purchased design.", targetLineId = lineId) { return service.generate(actor, workspaceId, targetLineId, { expectedVersion, revisionReason, requestKey: randomUUID() }); }
  async function prepareShare(detail: BuyerProofDetail, expiresInHours = 168) { const result = await service.share(actor, workspaceId, detail.lineId, { versionId: currentBuyerProof(detail).id, expiresInHours, channel: "manual_share", reference: "Merchant confirmed the permitted buyer channel and will share this exact proof link manually.", confirmed: true, requestKey: randomUUID() }); return { ...result, token: buyerProofToken(result.link.url) }; }
  async function share(detail: BuyerProofDetail, expiresInHours = 168) { const result = await prepareShare(detail, expiresInHours); const confirmed = await service.confirmShared(actor, workspaceId, detail.lineId, { linkId: result.link.id, reference: "Merchant sent the exact prepared link through the permitted private buyer channel.", confirmed: true, requestKey: randomUUID() }); return { ...result, detail: confirmed }; }
  async function anotherOrder(receiptId: string, transactionId: string, text = "Milo") {
    const raw = etsyRawReceipt({ id: receiptId, transactions: [etsyRawTransaction({ id: transactionId, receiptId, listingId: readinessFixtureIds.nurseryListing, productId: readinessFixtureIds.nurseryVariation, sku: retained.nurseryVariant.sku, title: "Personalised nursery print", quantity: 1, priceMinor: 2000 })] }); raw.grandtotal.amount = "2300"; raw.subtotal.amount = "2000"; raw.total_price.amount = "2000";
    retained.connection.setRows([...retained.connection.rows(), raw]); const order = await retained.ingest(receiptId);
    await retained.readinessService.saveBuyer(actor, workspaceId, order.order.id, { ...retained.buyer, personalisation: { [transactionId]: text }, requestKey: randomUUID() });
    return { order, lineId: order.lines[0].id, transactionId };
  }
  return { ...retained, proofService: service, lineId, orderId, wording, generate, share, prepareShare, drain, anotherOrder, notifications, notificationCalls, loseNextNotificationResponse() { failAfterDelivery = true; } };
}
