import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createSupplierTrackingService } from "../../lib/supplier-tracking/service";
import { createSupplierTrackingWorker } from "../../lib/supplier-tracking/worker";
import { readySupplierOrderCatalogue } from "./supplier-order-fixtures";
import { supplierTrackingEtsyFixture } from "./supplier-tracking-etsy";
import type { SceneFixtureContext } from "./scene-fixtures";

/** A retained PP034 supplier order with actual buyer-approved production bytes.
 * New progress facts use only the documented supplier order-level response. */
export async function readySupplierTrackingCatalogue(context: SceneFixtureContext, shopId: string) {
  const retained = await readySupplierOrderCatalogue(context, shopId, { digital: false }), { actor, workspaceId } = context;
  async function submit(target = retained.current) {
    const review = await retained.supplierOrders.review(actor, workspaceId, target.orderId);
    await retained.supplierOrders.confirm(actor, workspaceId, target.orderId, { fingerprint: review.fingerprint, confirmed: true, requestKey: randomUUID() });
    await retained.worker().runOnce();
    const result = await retained.supplierOrders.review(actor, workspaceId, target.orderId); assert.equal(result.intent!.status, "submitted"); assert.ok(result.intent!.supplierOrderId);
    return { ...target, reference: result.intent!.externalReference, supplierOrderId: result.intent!.supplierOrderId! };
  }
  const current = await submit(), etsy = await supplierTrackingEtsyFixture(context, shopId, retained.connection);
  const tracking = createSupplierTrackingService({ database: context.database, now: context.now, checkEtsy: etsy.connection.assertShipmentAllowed });
  const trackingWorker = (options: Partial<Parameters<typeof createSupplierTrackingWorker>[0]> = {}) => createSupplierTrackingWorker({ database: context.database, now: context.now, withSupplierSession: retained.credential.withSession, withEtsySession: etsy.connection.withShipmentSession, withEtsyReadSession: etsy.connection.withShipmentReadSession, leaseMs: 1000, retryDelayMs: 1, scheduleEnabled: false, ...options });
  async function newSubmittedOrder(input: Parameters<typeof retained.newOrder>[0] = { corrected: false }) { return submit(await retained.newOrder({ ...input, digital: input.digital ?? false })); }
  return { ...retained, current, newSubmittedOrder, etsy, tracking, trackingWorker };
}
