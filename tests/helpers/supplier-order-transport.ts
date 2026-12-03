import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createPrintShrimpOrderProvider, PRINTSHRIMP_CREATE_ORDER_URL, PRINTSHRIMP_GET_ORDER_URL, type PrintShrimpOrderPayload } from "../../lib/supplier-orders/provider";

type RawOrder = { order_id: string; external_order_number: string; status: string; paid: boolean; created_at: string; tracking?: string | null; tracking_courier?: string | null; items: { id: string; sku: string | null; size: string; type: string; paper_type: string | null; variant: string | null; fulfillable: boolean }[] };
/** Real documented adapter over a local transport, never a live supplier. */
export function supplierOrderTransport(configuration: { now?: () => Date; checkArtwork?: (url: string, product: PrintShrimpOrderPayload["products"][number]) => Promise<void> } = {}) {
  const orders = new Map<string, RawOrder>(), calls: { method: string; path: string; reference: string | null; orderId: string | null }[] = [], submissions: PrintShrimpOrderPayload[] = [], hidden = new Set<string>();
  let loseResponse = false, rejectNext = false, readFailure: number | null = null;
  let pendingBlock: { entered(): void; wait: Promise<void> } | null = null;
  const fetch: typeof globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input)), method = init.method ?? "GET";
    assert.ok(new Headers(init.headers).get("x-api-key") === "psk_live_" + "R".repeat(32), "The actual encrypted fixture credential must reach only the local supplier transport.");
    assert.equal(url.origin, "https://api.printshrimp.com");
    if (method === "POST") {
      assert.equal(url.toString(), PRINTSHRIMP_CREATE_ORDER_URL); assert.equal(new Headers(init.headers).get("content-type"), "application/json");
      const payload = JSON.parse(String(init.body)) as PrintShrimpOrderPayload; calls.push({ method, path: url.pathname, reference: payload.external_order_number, orderId: null }); submissions.push(structuredClone(payload));
      if (rejectNext) { rejectNext = false; return Response.json({ error: "The fixture rejected this order before creating anything." }, { status: 400 }); }
      if (orders.has(payload.external_order_number)) return Response.json({ error: "external_order_number already exists" }, { status: 400 });
      for (const product of payload.products) if (product.image) await configuration.checkArtwork?.(product.image.artwork_url, product);
      const row: RawOrder = { order_id: randomUUID(), external_order_number: payload.external_order_number, status: "Pending", paid: false, created_at: (configuration.now?.() ?? new Date()).toISOString(), items: payload.products.map((product) => ({ id: randomUUID(), sku: product.sku ?? null, size: product.size, type: product.type, paper_type: product.paper_type ?? null, variant: product.variant ?? null, fulfillable: true })) };
      orders.set(payload.external_order_number, row);
      const blocked = pendingBlock; pendingBlock = null; if (blocked) { blocked.entered(); await blocked.wait; }
      if (loseResponse) { loseResponse = false; throw new Error("The local fixture lost the response after the supplier accepted the exact reference."); }
      return Response.json({ success: true, order: row }, { status: 201 });
    }
    assert.equal(method, "GET"); assert.equal(url.origin + url.pathname, PRINTSHRIMP_GET_ORDER_URL);
    const reference = url.searchParams.get("external_order_number"), orderId = url.searchParams.get("order_id"); calls.push({ method, path: url.pathname, reference, orderId });
    if (readFailure !== null) { const status = readFailure; readFailure = null; return Response.json({ error: "Local temporary order read failure." }, { status }); }
    const row = reference ? orders.get(reference) : [...orders.values()].find((order) => order.order_id === orderId);
    if (!row || hidden.has(row.external_order_number)) return Response.json({ error: "Order not found" }, { status: 404 });
    return Response.json({ success: true, order: row });
  };
  return {
    provider: createPrintShrimpOrderProvider({ fetch, timeoutMs: 5000 }), fetch, orders, calls, submissions,
    loseNextCreateResponse() { loseResponse = true; }, rejectNextCreate() { rejectNext = true; },
    hide(reference: string) { hidden.add(reference); }, reveal(reference: string) { hidden.delete(reference); },
    failNextRead(status = 503) { readFailure = status; },
    pay(reference: string) { const row = orders.get(reference); assert.ok(row); row.paid = true; row.status = "Paid"; },
    observe(reference: string, input: { status: string; paid?: boolean; tracking?: string | null; carrier?: string | null }) { const row = orders.get(reference); assert.ok(row); row.status = input.status; if (input.paid !== undefined) row.paid = input.paid; if (input.tracking !== undefined) row.tracking = input.tracking; if (input.carrier !== undefined) row.tracking_courier = input.carrier; },
    blockNextCreateResponse() { let entered!: () => void; let release!: () => void; const started = new Promise<void>((resolve) => { entered = resolve; }), wait = new Promise<void>((resolve) => { release = resolve; }); pendingBlock = { entered, wait }; return { started, release }; },
  };
}
