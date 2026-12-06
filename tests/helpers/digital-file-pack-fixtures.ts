import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import sharp from "sharp";
import { getDatabase } from "../../lib/db";
import { createPrintService } from "../../lib/prints/service";
import { normalizePrintSettings, type PrintSettings } from "../../lib/prints/geometry";
import { createRenderWorker } from "../../lib/render-jobs/worker";
import { createProductService } from "../../lib/products/service";
import { createPricingService } from "../../lib/pricing/service";
import { createApprovalRepository } from "../../lib/workspaces/approvals";
import { createEtsyImportService } from "../../lib/etsy-imports/service";
import { createEtsyReceiptService } from "../../lib/etsy-receipts/service";
import { createEtsyReceiptWorker } from "../../lib/etsy-receipts/worker";
import { createSupplierService } from "../../lib/suppliers/service";
import { createSupplierPhotoService } from "../../lib/suppliers/photos";
import { createSupplierConnectionService } from "../../lib/supplier-connections/service";
import { createPrintShrimpCrypto } from "../../lib/supplier-connections/crypto";
import { createPrintShrimpProvider, PRINTSHRIMP_CHECK_URL } from "../../lib/supplier-connections/provider";
import { createOrderReadinessService } from "../../lib/order-readiness/service";
import { createSupplierOrderService } from "../../lib/supplier-orders/service";
import { createSupplierOrderWorker } from "../../lib/supplier-orders/worker";
import { createSupplierArtworkDelivery } from "../../lib/supplier-orders/artwork";
import { createSupplierOrderCredentialSession } from "../../lib/supplier-orders/session";
import { createListingPublicationService } from "../../lib/listing-publication/service";
import { createDigitalFilePackService } from "../../lib/digital-file-packs/service";
import { createDigitalOrderService } from "../../lib/digital-file-packs/delivery";
import { approvedSupplierPrint } from "./supplier-fixtures";
import { listingEditorActors } from "./listing-editor-fixtures";
import { etsyImportConnectionFixture, type EtsyFixtureListing } from "./etsy-import-fixtures";
import { etsyReceiptConnectionFixture, etsyRawReceipt, etsyRawTransaction } from "./etsy-receipt-fixtures";
import { supplierOrderTransport } from "./supplier-order-transport";
import { renderFixtureStorage } from "./render-storage";
import { createTestDatabase } from "./database";

export const DIGITAL_FIXTURE_IDS = { physicalListing: "69001", physicalVariation: "6900101", digitalListing: "69002", digitalVariation: "6900201" };
export const digitalHash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** Real master, approved files, catalogue, sample and consent. Only provider I/O
 * and the business clock are fixtures; no buyer message or live order is sent. */
export async function createDigitalFilePackFixture(baseURL = "https://doodlefleet.example.test") {
  const database = await createTestDatabase(), secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  let closed = false, networkRequests = 0, clock = new Date("2026-12-03T07:00:00Z");
  const now = () => new Date(clock);
  async function close() { if (closed) return; closed = true; globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
  try {
    const people = await listingEditorActors(database, baseURL, secret), store = renderFixtureStorage();
    globalThis.fetch = async () => { networkRequests++; throw new Error("Digital pack fixtures never contact a live provider."); };
    const { owner, workspace, shopA } = people, context = { database: database.prisma, actor: owner, workspaceId: workspace.id, store, now };
    const a3 = await approvedSupplierPrint(context, "A3"), a4 = await approvedSupplierPrint(context, "A4", a3.source), prints = createPrintService({ database: database.prisma, storage: store.storage, now });
    async function approvedFile(family: "2:3" | "4:5", border = 0) {
      const settings = normalizePrintSettings({ size: { family, width: 8, height: family === "2:3" ? 12 : 10, unit: "in", orientation: "portrait" }, mode: "fill", border: { size: border, unit: "in", color: "#ffffff" } });
      let data = await prints.create(owner, workspace.id, { requestKey: randomUUID(), artworkId: a3.source.artworkId, versionId: a3.source.versionId, settings, title: `Kingfisher ${family} digital print${border ? " revised" : ""}` });
      for (const purpose of ["preview", "full"] as const) await prints.queue(owner, workspace.id, data.preparation.id, { revision: 1, purpose, requestKey: randomUUID() });
      const worker = createRenderWorker({ database: database.prisma, storage: store.storage, now }); for (let pass = 0; pass < 2; pass++) assert.equal((await worker.runOnce({ concurrency: 1 })).completed, 1);
      data = await prints.get(owner, workspace.id, data.preparation.id); assert.ok(data.current.preview?.result); assert.ok(data.current.full?.result);
      await prints.review(owner, workspace.id, data.preparation.id, { revision: 1, previewChecksum: data.current.preview.result.sha256, clippingConfirmed: true });
      data = await prints.approve(owner, workspace.id, data.preparation.id, { revision: 1, outputChecksum: data.current.full.result.sha256, inspectedOutput: true }); assert.ok(data.current.approval);
      return { detail: data, approvalId: data.current.approval.id, settings: settings as PrintSettings };
    }
    const twoThree = await approvedFile("2:3"), fourFive = await approvedFile("4:5");
    const products = createProductService({ database: database.prisma, now });
    let physical = await products.createProduct(owner, workspace.id, { name: "Kingfisher A3 light-oak print", type: "physical", artworkId: a3.source.artworkId });
    physical = await products.addVariant(owner, workspace.id, physical.product.id, { sku: "KINGFISHER-DIGITAL-FIXTURE-A3-OAK", size: "A3", frame: "Light oak", finish: "Matt", status: "active" });
    let digital = await products.createProduct(owner, workspace.id, { name: "Kingfisher download pack", type: "digital", artworkId: a3.source.artworkId });
    digital = await products.addVariant(owner, workspace.id, digital.product.id, { sku: "KINGFISHER-DIGITAL-FIXTURE-DOWNLOAD", status: "active" });
    const approvals = createApprovalRepository(database.prisma, { now }), pricing = createPricingService({ database: database.prisma, now });
    for (const item of [{ variant: physical.variants[0], digital: false }, { variant: digital.variants[0], digital: true }]) {
      const draft = await pricing.create(owner, workspace.id, { variantId: item.variant.id, market: "GB", requestKey: randomUUID(), costMode: "assumption", sourceReference: "PP049 illustrative fixture costs; no provider charge.", inputs: { currency: "GBP", itemPriceMinor: item.digital ? 500 : 3000, discountMinor: 0, buyerDeliveryMinor: item.digital ? 0 : 300, productionCostMinor: item.digital ? 0 : 1200, shippingCostMinor: item.digital ? 0 : 400, transactionFeeBps: 0, paymentFeeBps: 0, paymentFixedMinor: 0, listingFeeMinor: 100, otherCostMinor: 0, targetContributionMinor: 400, minNetItemPriceMinor: 0, maxDiscountBps: 1000, feeBasis: "net_item" } });
      const review = await pricing.requestApproval(owner, workspace.id, draft.profile.id, { revision: 1, dueDate: "2026-12-04", changeSummary: "Approve the exact fixture purchase price." }); await approvals.decide(owner, workspace.id, review.id, { titleVersion: review.titleVersion, pricingRevision: review.pricing!.revision, decision: "approved" });
    }
    const rows: EtsyFixtureListing[] = [{ id: DIGITAL_FIXTURE_IDS.physicalListing, title: physical.product.name, variations: [{ id: DIGITAL_FIXTURE_IDS.physicalVariation, sku: physical.variants[0].sku }] }, { id: DIGITAL_FIXTURE_IDS.digitalListing, title: digital.product.name, type: "digital", variations: [{ id: DIGITAL_FIXTURE_IDS.digitalVariation, sku: digital.variants[0].sku }] }];
    const importConnection = await etsyImportConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopA.id, rows, now });
    const imports = createEtsyImportService({ database: database.prisma, fetchListings: (actor, wid, shopId) => importConnection.connection.readListings(actor, wid, shopId), checkConnection: (actor, wid, shopId) => importConnection.connection.assertReadListingsAllowed(actor, wid, shopId), now });
    let imported = await imports.preview(owner, workspace.id, { shopId: shopA.id, requestKey: randomUUID() });
    for (const item of imported.items) imported = await imports.confirmItem(owner, workspace.id, imported.batch.id, item.id, { fingerprint: item.fingerprint, requestKey: randomUUID(), action: "create", listingId: null, productId: item.proposedTarget?.productId ?? null, variations: item.variations.map((variation) => ({ externalVariationId: variation.externalVariationId, variantId: variation.proposedVariantId })) });
    const digitalListingId = imported.items.find((item) => item.externalListingId === DIGITAL_FIXTURE_IDS.digitalListing)!.resultListingId!;
    const physicalListingId = imported.items.find((item) => item.externalListingId === DIGITAL_FIXTURE_IDS.physicalListing)!.resultListingId!;
    const supplier = createSupplierService({ database: database.prisma, now }), photos = createSupplierPhotoService({ database: database.prisma, storage: store.storage, now });
    const option = await supplier.createOption(owner, workspace.id, { supplierName: "PrintShrimp", name: "Kingfisher A3 light-oak fixture", reference: "PP049-A3-OAK", variant: { size: "A3", frame: "Light oak", finish: "Matt" }, requirements: { widthMm: 297, heightMm: 420, minPpi: 300, maxBytes: 10 * 1024 * 1024, formats: ["png"] }, costs: { unitCostMinor: 1200, shippingCostMinor: 400, sampleCostMinor: 1600, currency: "GBP" }, markets: ["GB"], terms: "Operator-entered fixture only.", provenance: { kind: "manual", reference: "Local PP049 fixture option; no supplier order." } });
    const sample = await supplier.createSample(owner, workspace.id, option.option.id, { variantId: physical.variants[0].id, printApprovalId: a3.approvalId, market: "GB", plannedCostMinor: 1600, currency: "GBP" });
    const spend = await supplier.requestSpendApproval(owner, workspace.id, option.option.id, sample.sample.id, { dueDate: "2026-12-04", changeSummary: "Approve fixture sample spend only." }); await approvals.decide(owner, workspace.id, spend.id, { titleVersion: spend.titleVersion, supplierRevision: spend.supplier!.revision, decision: "approved" });
    const file = await a3.prints.download(owner, workspace.id, a3.detail.preparation.id, { revision: 1, purpose: "full" }), photoBytes = await sharp(file.bytes).resize({ width: 300 }).png().toBuffer();
    const photo = await photos.upload(owner, workspace.id, option.option.id, sample.sample.id, { requestKey: randomUUID(), filename: "Kingfisher-A3-sample.png", contentType: "image/png", bytes: photoBytes });
    const inspection = await supplier.recordInspection(owner, workspace.id, option.option.id, sample.sample.id, { sampleReference: "PP049-A3-SAMPLE", findings: { printQuality: "pass", paper: "pass", frame: "pass", packaging: "pass", delivery: "pass", notes: "Actual local inspection image retained." }, photoIds: [photo.id] });
    const quality = await supplier.requestQualityApproval(owner, workspace.id, option.option.id, sample.sample.id, { inspectionRevision: inspection.sample.inspections[0].number, dueDate: "2026-12-04", changeSummary: "Approve fixture sample quality only." }); await approvals.decide(owner, workspace.id, quality.id, { titleVersion: quality.titleVersion, supplierRevision: quality.supplier!.revision, decision: "approved" });
    await supplier.mapVariant(owner, workspace.id, physical.product.id, physical.variants[0].id, { market: "GB", optionId: option.option.id, printApprovalId: a3.approvalId });
    const apiKey = "psk_live_" + "R".repeat(32), encryptionKey = randomBytes(32).toString("base64");
    const supplierConnections = createSupplierConnectionService({ database: database.prisma, crypto: createPrintShrimpCrypto(encryptionKey), now, provider: createPrintShrimpProvider({ fetch: async (url, init = {}) => { assert.equal(String(url), PRINTSHRIMP_CHECK_URL); assert.equal(init.method, "GET"); return Response.json({ success: true, country: "United Kingdom", currency: "GBP", sizes: [] }); } }) });
    let connected = await supplierConnections.connect(owner, workspace.id, shopA.id, { accountReference: "PP049 fixture supplier account", apiKey, requestKey: randomUUID() });
    connected = await supplierConnections.saveShop(owner, workspace.id, shopA.id, { expectedVersion: connected.configuration.version, connectionId: connected.account!.id, submissionOwner: "DoodleFleet", paymentOwner: "Merchant owner", paymentMode: "wallet", fallbackOwnerId: owner.id, submissionRoute: "peppypress", directForwarding: "inactive" });
    connected = await supplierConnections.confirmRouting(owner, workspace.id, shopA.id, { expectedVersion: connected.configuration.version, checkedAt: now().toISOString(), reference: "Merchant confirmed no direct Etsy forwarding in the fixture." });
    await supplierConnections.recordFunding(owner, workspace.id, shopA.id, { expectedVersion: connected.configuration.version, status: "confirmed", autoPayment: "on", checkedAt: now().toISOString(), expiresAt: "2026-12-04T07:00:00Z", reference: "Fixture funding confirmed externally; no money moved." });
    const supplierRelease = (...args: Parameters<typeof supplierConnections.releaseInTransaction>) => supplierConnections.releaseInTransaction(...args);
    const connection = await etsyReceiptConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopA.id, now }, importConnection, []);
    const receiptConfiguration = { database: database.prisma, withSession: connection.withSession, checkConnection: (actor: Parameters<typeof connection.connection.assertReceiptReadAllowed>[0], wid: string, shopId: string) => connection.connection.assertReceiptReadAllowed(actor, wid, shopId), now, scheduleEnabled: false };
    const publication = createListingPublicationService({ database: database.prisma, storage: store.storage, now });
    const receipts = createEtsyReceiptService(receiptConfiguration), readiness = createOrderReadinessService({ database: database.prisma, now, supplierRelease }), packs = createDigitalFilePackService({ database: database.prisma, storage: store.storage, now }), digitalOrders = createDigitalOrderService({ database: database.prisma, storage: store.storage, now, supplierRelease });
    let receiptSequence = 0;
    async function ingest(purchaseAt: string, physicalLine = true, existing?: ReturnType<typeof rawOrder>) {
      const raw = existing ?? rawOrder(purchaseAt, physicalLine); connection.setRows([...connection.rows().filter((row) => row.receipt_id !== raw.receipt_id), raw]);
      const job = await receipts.refreshCurrentReceipt(owner, workspace.id, shopA.id, { receiptId: String(raw.receipt_id), requestKey: randomUUID() }); await createEtsyReceiptWorker(receiptConfiguration).runOnce(); assert.equal((await receipts.job(owner, workspace.id, job.job.id)).job.status, "completed");
      const saved = await database.prisma.etsyOrderReceipt.findFirstOrThrow({ where: { workspaceId: workspace.id, receiptId: String(raw.receipt_id) } }); const order = await receipts.get(owner, workspace.id, saved.orderId);
      return { raw, order, orderId: saved.orderId, digitalLine: order.lines.find((line) => line.isDigital)!, physicalLine: order.lines.find((line) => !line.isDigital) ?? null };
    }
    function rawOrder(purchaseAt: string, physicalLine = true) {
      const serial = ++receiptSequence, receiptId = String(39100000 + serial), timestamp = Math.floor(Date.parse(purchaseAt) / 1000);
      const transactions = [{ ...etsyRawTransaction({ id: String(49100000 + serial * 10 + 1), receiptId, listingId: DIGITAL_FIXTURE_IDS.digitalListing, productId: DIGITAL_FIXTURE_IDS.digitalVariation, sku: digital.variants[0].sku, title: "Kingfisher download pack", quantity: 1, priceMinor: 500 }), is_digital: true }];
      if (physicalLine) transactions.push(etsyRawTransaction({ id: String(49100000 + serial * 10 + 2), receiptId, listingId: DIGITAL_FIXTURE_IDS.physicalListing, productId: DIGITAL_FIXTURE_IDS.physicalVariation, sku: physical.variants[0].sku, title: "Kingfisher A3 light-oak print", quantity: 1, priceMinor: 3000 }));
      for (const line of transactions) { line.create_timestamp = timestamp; line.created_timestamp = timestamp; line.paid_timestamp = timestamp + 1; }
      const raw = etsyRawReceipt({ id: receiptId, updated: timestamp + 30, transactions }); raw.create_timestamp = timestamp; raw.created_timestamp = timestamp; raw.grandtotal.amount = physicalLine ? "3800" : "500"; raw.subtotal.amount = physicalLine ? "3500" : "500"; raw.total_price.amount = raw.subtotal.amount; raw.total_shipping_cost.amount = physicalLine ? "300" : "0"; return raw;
    }
    const delivery = createSupplierArtworkDelivery({ database: database.prisma, storage: store.storage, baseURL, now }), supplierFiles: { lineId: string; checksum: string }[] = [];
    const transport = supplierOrderTransport({ now, checkArtwork: async (value) => { const url = new URL(value), parts = url.pathname.split("/"); const file = await delivery.file(parts[3], parts[4], url.searchParams.get("token")); assert.equal(digitalHash(file.bytes), file.sha256); supplierFiles.push({ lineId: parts[4], checksum: file.sha256 }); } });
    const credential = createSupplierOrderCredentialSession({ database: database.prisma, provider: transport.provider, crypto: createPrintShrimpCrypto(encryptionKey), now }), supplierOrders = createSupplierOrderService({ database: database.prisma, now, supplierRelease });
    const supplierWorker = () => createSupplierOrderWorker({ database: database.prisma, storage: store.storage, now, supplierRelease, delivery, withSession: credential.withSession, leaseMs: 1000 });
    return { ...people, database, baseURL, secret, encryptionKey, store, now, setTime(value: string) { clock = new Date(value); }, networkRequests: () => networkRequests, close, a3, a4, twoThree, fourFive, approvedFile, products, physical, digital, digitalListingId, physicalListingId, publication, packs, digitalOrders, receipts, readiness, ingest, rawOrder, connection, transport, supplierOrders, supplierWorker, supplierFiles, files: [{ printApprovalId: a4.approvalId, filename: "Kingfisher-A4.png" }, { printApprovalId: twoThree.approvalId, filename: "Kingfisher-2x3.png" }, { printApprovalId: fourFive.approvalId, filename: "Kingfisher-4x5.png" }] };
  } catch (error) { await close(); throw error; }
}
export type DigitalFilePackFixture = Awaited<ReturnType<typeof createDigitalFilePackFixture>>;
