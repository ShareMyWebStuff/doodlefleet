import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createEtsyConnectionService } from "../../lib/etsy/connections";
import { createEtsyCrypto } from "../../lib/etsy/crypto";
import { createEtsyProvider } from "../../lib/etsy/provider";
import { createEtsyShipmentProvider } from "../../lib/etsy/shipment-provider";
import type { etsyReceiptConnectionFixture } from "./etsy-receipt-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

type ReceiptFixture = Awaited<ReturnType<typeof etsyReceiptConnectionFixture>>;
type RawShipment = { receipt_shipping_id: number; shipment_notification_timestamp: number; carrier_name: string; tracking_code: string };

/** Real explicit order-write consent and documented shipment adapter, backed
 * solely by local HTTP fixtures. The PP031 transport remains read-only. */
export async function supplierTrackingEtsyFixture(context: SceneFixtureContext, shopId: string, retained: ReceiptFixture) {
  const { database, actor, workspaceId } = context, configuration = retained.configuration, shipments = new Map<string, RawShipment[]>(), calls: { method: string; path: string; receiptId: string | null; tracking: string | null }[] = [], hidden = new Set<string>();
  let loseResponse = false, readFailure: number | null = null, nextShipment = 76100000;
  const transport: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input)), method = init.method ?? "GET", match = url.pathname.match(/\/receipts\/([1-9]\d*)(\/tracking|\/transactions)?$/u), receiptId = match?.[1] ?? null;
    assert.equal(url.origin, "https://api.etsy.com");
    if (url.pathname.endsWith("/oauth/token")) return retained.transport(input, init);
    if (method === "POST") {
      assert.ok(receiptId && match?.[2] === "/tracking", "Only the documented fixture tracking endpoint may receive an Etsy write.");
      assert.deepEqual([...new Headers(init.headers)].filter(([name]) => name === "idempotency-key"), [], "The fixture must not invent Etsy idempotency support.");
      const body = JSON.parse(String(init.body)) as { tracking_code: string; carrier_name: string; send_bcc: boolean }; assert.deepEqual(Object.keys(body).sort(), ["carrier_name", "send_bcc", "tracking_code"]); assert.equal(body.send_bcc, false);
      calls.push({ method, path: url.pathname, receiptId, tracking: body.tracking_code });
      // Delegate an authorised read to the original credential-checking fixture;
      // its own public transport still rejects every non-OAuth write.
      const authorised = await retained.transport(url.origin + url.pathname.replace(/\/tracking$/u, "") + "?legacy=false", { method: "GET", headers: init.headers }); if (authorised.status !== 200) return authorised;
      const row = await authorised.json(), record = { receipt_shipping_id: ++nextShipment, shipment_notification_timestamp: Math.floor((context.now?.() ?? new Date()).getTime() / 1000), carrier_name: body.carrier_name, tracking_code: body.tracking_code };
      const prior = shipments.get(receiptId) ?? []; shipments.set(receiptId, [...prior, record]); const rows = retained.rows(), current = rows.find((item) => String(item.receipt_id) === receiptId)!; current.is_shipped = true; current.updated_timestamp = record.shipment_notification_timestamp; current.update_timestamp = current.updated_timestamp; for (const line of current.transactions) Object.assign(line, { shipped_timestamp: record.shipment_notification_timestamp }); retained.setRows(rows);
      if (loseResponse) { loseResponse = false; throw new Error("The fixture accepted the shipment and buyer notification, then lost the HTTP response."); }
      return Response.json({ ...row, is_shipped: true, updated_timestamp: current.updated_timestamp, shipments: shipments.get(receiptId) });
    }
    assert.equal(method, "GET"); calls.push({ method, path: url.pathname, receiptId, tracking: null });
    if (readFailure !== null && receiptId) { const status = readFailure; readFailure = null; return Response.json({ error: "Local temporary shipment read failure." }, { status, headers: { "retry-after": "1" } }); }
    const response = await retained.transport(input, init); if (response.status !== 200 || !receiptId || match?.[2]) return response;
    const raw = await response.json(); return Response.json({ ...raw, ...(hidden.has(receiptId) ? { is_shipped: false } : {}), shipments: hidden.has(receiptId) ? [] : shipments.get(receiptId) ?? [] });
  };
  const connection = createEtsyConnectionService({ database, configuration, provider: createEtsyProvider(configuration, { fetch: transport }), crypto: createEtsyCrypto(configuration.encryptionKey), shipmentProvider: createEtsyShipmentProvider(configuration, { fetch: transport }), now: context.now });
  await assert.rejects(connection.assertShipmentAllowed(actor, workspaceId, shopId), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 403));
  retained.enableTrackingConsent();
  await assert.rejects(connection.assertShipmentAllowed(actor, workspaceId, shopId), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 409));
  const storedSession = await database.session.findFirst({ where: { userId: actor.id }, orderBy: { createdAt: "desc" } }), sessionId = storedSession?.id ?? "fixture-shipment-session-" + randomUUID();
  const started = await connection.startDispatchConsent(actor, workspaceId, shopId, sessionId); assert.ok(new URL(started.authorizationUrl).searchParams.get("scope")?.split(" ").includes("transactions_w"));
  const callback = await connection.callback(actor, sessionId, retained.authorizeAttempt(started)); assert.equal(callback.outcome, "confirmation_required"); await connection.confirm(actor, workspaceId, shopId, sessionId, { attemptId: started.attemptId });
  const allowed = await connection.assertShipmentAllowed(actor, workspaceId, shopId); calls.length = 0;
  return { connection, configuration, transport, context: allowed, withSession: connection.withShipmentSession, calls, shipments,
    recordExistingShipment(receiptId: string, carrier: string, tracking: string) { const at = Math.floor((context.now?.() ?? new Date()).getTime() / 1000); shipments.set(receiptId, [...shipments.get(receiptId) ?? [], { receipt_shipping_id: ++nextShipment, shipment_notification_timestamp: at, carrier_name: carrier, tracking_code: tracking }]); const rows = retained.rows(), row = rows.find((item) => String(item.receipt_id) === receiptId); assert.ok(row); row.is_shipped = true; row.updated_timestamp = at; row.update_timestamp = at; for (const line of row.transactions) Object.assign(line, { shipped_timestamp: at }); retained.setRows(rows); },
    loseNextResponse() { loseResponse = true; }, failNextRead(status = 503) { readFailure = status; }, hide(receiptId: string) { hidden.add(receiptId); }, reveal(receiptId: string) { hidden.delete(receiptId); },
  };
}
