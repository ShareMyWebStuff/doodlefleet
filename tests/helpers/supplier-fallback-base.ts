import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createEtsyImportService } from "../../lib/etsy-imports/service";
import { createEtsyReceiptService } from "../../lib/etsy-receipts/service";
import { createEtsyReceiptWorker } from "../../lib/etsy-receipts/worker";
import { createOrderReadinessService } from "../../lib/order-readiness/service";
import { createSupplierConnectionService } from "../../lib/supplier-connections/service";
import { createPrintShrimpCrypto } from "../../lib/supplier-connections/crypto";
import { createPrintShrimpProvider, PRINTSHRIMP_CHECK_URL } from "../../lib/supplier-connections/provider";
import { createSupplierOrderService } from "../../lib/supplier-orders/service";
import { createSupplierOrderWorker } from "../../lib/supplier-orders/worker";
import { createSupplierArtworkDelivery } from "../../lib/supplier-orders/artwork";
import { createSupplierOrderCredentialSession } from "../../lib/supplier-orders/session";
import { createPrintShrimpOrderProvider, type PrintShrimpOrderPayload } from "../../lib/supplier-orders/provider";
import type { WorkspaceActor } from "../../lib/workspaces/access";
import { createEbayPilotFixtureBase } from "./ebay-pilot-base";
import { extendStorefrontPilotCatalogue } from "./storefront-pilot-catalogue";
import { etsyImportConnectionFixture } from "./etsy-import-fixtures";
import { etsyReceiptConnectionFixture, etsyRawReceipt, etsyRawTransaction } from "./etsy-receipt-fixtures";
import { supplierOrderTransport } from "./supplier-order-transport";
import { setFixtureSupplierOrders } from "./supplier-orders-runtime";
import { setFixtureOrderReadinessService } from "./order-readiness-runtime";
import { setFixtureSupplierServices } from "./supplier-runtime";
import { setFixtureSupplierConnectionService } from "./supplier-connection-runtime";

/** Actual approved A3/A4 physical files, PP021 samples, paid Etsy receipts,
 * merchant routing/funding and the real PP034 serializer over local transports. */
export async function createSupplierFallbackFixtureBase(options: { baseURL?: string; migrateThrough?: string; at?: Date } = {}) {
  const base = await createEbayPilotFixtureBase(options);
  try {
    const catalogue = await extendStorefrontPilotCatalogue(base.context, base.shop.id, base.catalogue); base.setTime(options.at ?? new Date("2026-12-04T18:00:00.000Z"));
    const database = base.database.prisma, actor = base.owner, workspaceId = base.workspaceId, shopId = base.shop.id, now = base.now;
    const externalListingId = "66006001", a3VariationId = "66006003", a4VariationId = "66006004";
    const importedConnection = await etsyImportConnectionFixture({ database, actor, workspaceId, shopId, baseURL: base.baseURL, now, rows: [{ id: externalListingId, title: "Kingfisher print in A3 or A4", variations: [{ id: a3VariationId, sku: catalogue.a3.sku }, { id: a4VariationId, sku: catalogue.a4.sku }] }] });
    const imports = createEtsyImportService({ database, now, fetchListings: (person, wid, sid) => importedConnection.connection.readListings(person, wid, sid), checkConnection: (person, wid, sid) => importedConnection.connection.assertReadListingsAllowed(person, wid, sid) });
    let batch = await imports.preview(actor, workspaceId, { shopId, requestKey: randomUUID() }); const item = batch.items[0]; assert.ok(item);
    batch = await imports.confirmItem(actor, workspaceId, batch.batch.id, item.id, { fingerprint: item.fingerprint, requestKey: randomUUID(), action: "match", productId: catalogue.product.product.id, listingId: catalogue.draft.listing.id, variations: item.variations.map(value => ({ externalVariationId: value.externalVariationId, variantId: value.sku === catalogue.a3.sku ? catalogue.a3.id : catalogue.a4.id })) }); assert.equal(batch.items[0].resultListingId, catalogue.draft.listing.id);
    const connection = await etsyReceiptConnectionFixture({ database, actor, workspaceId, shopId, now }, importedConnection, []), receiptOptions = { database, now, scheduleEnabled: false, withSession: connection.withSession, checkConnection: (person: WorkspaceActor, wid: string, sid: string) => connection.connection.assertReceiptReadAllowed(person, wid, sid) }, receipts = createEtsyReceiptService(receiptOptions);
    const supplierEncryptionKey = randomBytes(32).toString("base64"), apiKey = "psk_live_" + "R".repeat(32), healthReads: string[] = [];
    const healthProvider = createPrintShrimpProvider({ fetch: async (input, init = {}) => { assert.equal(String(input), PRINTSHRIMP_CHECK_URL); assert.equal(init.method, "GET"); assert.equal(new Headers(init.headers).get("x-api-key"), apiKey); healthReads.push(new URL(String(input)).pathname); return Response.json({ success: true, country: "United Kingdom", currency: "GBP", sizes: [] }); } });
    const supplierConnections = createSupplierConnectionService({ database, now, provider: healthProvider, crypto: createPrintShrimpCrypto(supplierEncryptionKey) }); setFixtureSupplierConnectionService(supplierConnections); setFixtureSupplierServices(catalogue.supplier, catalogue.photos);
    const connected = await supplierConnections.connect(actor, workspaceId, shopId, { accountReference: "PP060 local merchant PrintShrimp account", apiKey, requestKey: randomUUID() }); assert.ok(connected.account);
    let configured = await supplierConnections.saveShop(actor, workspaceId, shopId, { expectedVersion: connected.configuration.version, connectionId: connected.account.id, submissionOwner: "DoodleFleet", paymentOwner: "Merchant", paymentMode: "wallet", fallbackOwnerId: actor.id, submissionRoute: "peppypress", directForwarding: "inactive" });
    configured = await supplierConnections.confirmRouting(actor, workspaceId, shopId, { expectedVersion: configured.configuration.version, checkedAt: now().toISOString(), reference: "Merchant checked both integrations; only DoodleFleet submits this isolated fixture shop." });
    configured = await supplierConnections.recordFunding(actor, workspaceId, shopId, { expectedVersion: configured.configuration.version, status: "confirmed", autoPayment: "on", checkedAt: now().toISOString(), expiresAt: new Date(now().getTime() + 23 * 60 * 60_000).toISOString(), reference: "Local merchant funding confirmation only; no wallet or payment operation." }); assert.equal(configured.release.eligible, true);
    const supplierRelease = (...args: Parameters<typeof supplierConnections.releaseInTransaction>) => supplierConnections.releaseInTransaction(...args), readiness = createOrderReadinessService({ database, now, supplierRelease }); setFixtureOrderReadinessService(readiness);
    let serial = 0;
    async function newOrder(input: { market?: "GB" | "US"; expectReady?: boolean } = {}) {
      const number = ++serial, receiptId = String(36006000 + number), a3TransactionId = String(46006000 + number * 10 + 3), a4TransactionId = String(46006000 + number * 10 + 4), purchase = Math.floor(now().getTime() / 1000) - 60;
      const a3 = etsyRawTransaction({ id: a3TransactionId, receiptId, listingId: externalListingId, productId: a3VariationId, sku: catalogue.a3.sku, title: "Kingfisher A3 unframed", quantity: 1, priceMinor: 5500 }), a4 = etsyRawTransaction({ id: a4TransactionId, receiptId, listingId: externalListingId, productId: a4VariationId, sku: catalogue.a4.sku, title: "Kingfisher A4 unframed", quantity: 1, priceMinor: 4000 });
      for (const line of [a3, a4]) { line.create_timestamp = purchase; line.created_timestamp = purchase; line.paid_timestamp = purchase + 10; } a3.variations[0].formatted_value = "A3"; a4.shipping_cost.amount = "0";
      const raw = etsyRawReceipt({ id: receiptId, updated: purchase + 30, transactions: [a3, a4] }); raw.country_iso = input.market ?? "GB"; raw.create_timestamp = purchase; raw.created_timestamp = purchase; raw.grandtotal.amount = "9800"; raw.subtotal.amount = "9500"; raw.total_price.amount = "9500";
      connection.setRows([...connection.rows(), raw]); const queued = await receipts.refreshCurrentReceipt(actor, workspaceId, shopId, { receiptId, requestKey: randomUUID() }); await createEtsyReceiptWorker(receiptOptions).runOnce(); assert.equal((await receipts.job(actor, workspaceId, queued.job.id)).job.status, "completed");
      const retained = await database.etsyOrderReceipt.findFirstOrThrow({ where: { workspaceId, receiptId } }), order = await receipts.get(actor, workspaceId, retained.orderId);
      const addressed = await readiness.saveBuyer(actor, workspaceId, order.order.id, { expectedEvidenceId: null, addressAvailability: "available", address: { name: "Fixture Buyer", firstLine: "1 Example Street", secondLine: "", city: input.market === "US" ? "Los Angeles" : "London", region: input.market === "US" ? "CA" : "", postalCode: input.market === "US" ? "90210" : "SW1A 1AA", countryIso: input.market ?? "GB" }, gift: { isGift: false, message: "", sender: "", instructions: "" }, personalisation: {}, reference: "Merchant-recorded fixture address completeness only; no postal validation claimed.", requestKey: randomUUID() }); assert.equal(addressed.ready, input.expectReady ?? true);
      const a3Line = order.lines.find(line => line.transactionId === a3TransactionId), a4Line = order.lines.find(line => line.transactionId === a4TransactionId); assert.ok(a3Line); assert.ok(a4Line); return { orderId: order.order.id, receiptId, a3LineId: a3Line.id, a4LineId: a4Line.id, order, raw };
    }
    // The browser's local HTTP sign-in origin is separate from the production
    // supplier capability's mandatory HTTPS origin. The injected supplier reads
    // this capability directly; it never makes a request to this fixture host.
    const delivery = createSupplierArtworkDelivery({ database, storage: base.store.storage, baseURL: "https://pp060-supplier-artwork.fixture.test", now }), delivered: { lineId: string; sha256: string }[] = [];
    const transport = supplierOrderTransport({ now, checkArtwork: async url => { const uri = new URL(url), parts = uri.pathname.split("/"), file = await delivery.file(parts[3], parts[4], uri.searchParams.get("token")); assert.equal(createHash("sha256").update(file.bytes).digest("hex"), file.sha256); delivered.push({ lineId: parts[4], sha256: file.sha256 }); } });
    const unknownRequests: { reference: string }[] = []; let failBeforeAcceptance = false;
    const primaryFetch: typeof fetch = async (input, init) => { if (failBeforeAcceptance && init?.method === "POST") { failBeforeAcceptance = false; const payload = JSON.parse(String(init.body)) as PrintShrimpOrderPayload; unknownRequests.push({ reference: payload.external_order_number }); throw new Error("The isolated transport timed out before the fixture stored this supplier order."); } return transport.fetch(input, init); };
    const credential = createSupplierOrderCredentialSession({ database, now, provider: createPrintShrimpOrderProvider({ fetch: primaryFetch, timeoutMs: 5000 }), crypto: createPrintShrimpCrypto(supplierEncryptionKey) }), supplierOrders = createSupplierOrderService({ database, now, supplierRelease }); setFixtureSupplierOrders({ service: supplierOrders, delivery });
    await supplierOrders.grant(actor, workspaceId, shopId, { userId: base.operator.id, expiresAt: new Date(now().getTime() + 86_400_000).toISOString(), reason: "Explicit local shop fulfilment authority for the named Operator.", confirmed: true, requestKey: randomUUID() });
    const worker = (overrides: Partial<Parameters<typeof createSupplierOrderWorker>[0]> = {}) => createSupplierOrderWorker({ database, storage: base.store.storage, now, supplierRelease, delivery, withSession: credential.withSession, leaseMs: 1000, ...overrides });
    const current = await newOrder();
    return { ...base, catalogue, imports, importedConnection, connection, receipts, readiness, supplierConnections, supplierEncryptionKey, supplierRelease, supplierOrders, delivery, transport, unknownRequests, worker, delivered, healthReads, current, newOrder, failPrimaryBeforeAcceptance() { failBeforeAcceptance = true; }, primaryCreateCount() { return transport.calls.filter(call => call.method === "POST").length + unknownRequests.length; } };
  } catch (error) { await base.close(); throw error; }
}
export type SupplierFallbackFixtureBase = Awaited<ReturnType<typeof createSupplierFallbackFixtureBase>>;
