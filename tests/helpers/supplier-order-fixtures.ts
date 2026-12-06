import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readyBuyerProofCatalogue, currentBuyerProof } from "./buyer-proof-fixtures";
import { readinessFixtureIds } from "./order-readiness-fixtures";
import { etsyRawReceipt, etsyRawTransaction } from "./etsy-receipt-fixtures";
import { createSupplierOrderService } from "../../lib/supplier-orders/service";
import { createSupplierOrderWorker } from "../../lib/supplier-orders/worker";
import { createSupplierArtworkDelivery } from "../../lib/supplier-orders/artwork";
import { createSupplierOrderCredentialSession } from "../../lib/supplier-orders/session";
import { createPrintShrimpCrypto } from "../../lib/supplier-connections/crypto";
import { createDigitalFilePackService } from "../../lib/digital-file-packs/service";
import { supplierOrderTransport } from "./supplier-order-transport";
import type { SceneFixtureContext } from "./scene-fixtures";

/** Real PP021 sample, PP031 receipt and PP033 approved production bytes. */
export async function readySupplierOrderCatalogue(context: SceneFixtureContext, shopId: string, initialOrder: { quantity?: number; digital?: boolean; corrected?: boolean } = {}) {
  const retained = await readyBuyerProofCatalogue(context, shopId), { actor, workspaceId, database } = context;
  async function approveSupplierOption(maxBytes = 10 * 1024 * 1024, suffix = "standard") {
    const option = await retained.supplier.createOption(actor, workspaceId, {
      supplierName: "PrintShrimp", name: `PrintShrimp A4 unframed matte fixture ${suffix}`, reference: `PS-RECORDED-A4-PRINT-MATTE-${suffix}`,
      variant: { size: "A4", frame: "Unframed", finish: "Matt" },
      requirements: { widthMm: 210, heightMm: 297, minPpi: 300, maxBytes, formats: ["png"] },
      costs: { unitCostMinor: 700, shippingCostMinor: 400, sampleCostMinor: 1100, currency: "GBP" }, markets: ["GB"],
      terms: "Operator-entered PrintShrimp capability fixture. No live supplier order or charge.",
      provenance: { kind: "manual", reference: "PP034 local documented A4 Print/Matte option; not a verified saved supplier SKU." },
    });
    const sample = await retained.supplier.createSample(actor, workspaceId, option.option.id, { variantId: retained.nurseryVariant.id, printApprovalId: retained.print.approvalId, market: "GB", plannedCostMinor: 1100, currency: "GBP" });
    const spend = await retained.supplier.requestSpendApproval(actor, workspaceId, option.option.id, sample.sample.id, { dueDate: "2026-12-04", changeSummary: "Authorise only the local fixture sample spend record." });
    await retained.approvals.decide(actor, workspaceId, spend.id, { titleVersion: spend.titleVersion, supplierRevision: spend.supplier!.revision, decision: "approved" });
    const photo = await retained.photos.upload(actor, workspaceId, option.option.id, sample.sample.id, { requestKey: randomUUID(), filename: "PrintShrimp A4 sample.png", contentType: "image/png", bytes: retained.photoBytes });
    const inspection = await retained.supplier.recordInspection(actor, workspaceId, option.option.id, sample.sample.id, { sampleReference: "PS-LOCAL-A4-SAMPLE", findings: { printQuality: "pass", paper: "pass", frame: "not_applicable", packaging: "pass", delivery: "pass", notes: "The actual retained local sample image was reviewed; this is not a paid supplier order." }, photoIds: [photo.id] });
    const quality = await retained.supplier.requestQualityApproval(actor, workspaceId, option.option.id, sample.sample.id, { inspectionRevision: inspection.sample.inspections[0].number, dueDate: "2026-12-04", changeSummary: "Approve only the fixture's exact recorded A4 inspection evidence." });
    await retained.approvals.decide(actor, workspaceId, quality.id, { titleVersion: quality.titleVersion, supplierRevision: quality.supplier!.revision, decision: "approved" });
    const mapped = await retained.supplier.mapVariant(actor, workspaceId, retained.nursery.product.id, retained.nurseryVariant.id, { market: "GB", optionId: option.option.id, printApprovalId: retained.print.approvalId }); assert.equal(mapped.eligibility.productionReady, true);
    return { option, mapped };
  }
  const { option, mapped } = await approveSupplierOption();
  // Contemporary digital orders need a genuine release that predates purchase.
  // Older migration fixtures intentionally have no PP049 tables yet.
  const digitalTables = await database.$queryRaw<{ available: boolean }[]>`SELECT to_regclass('public.digital_file_packs') IS NOT NULL AS available`;
  if (digitalTables[0]?.available) {
    const packs = createDigitalFilePackService({ database, storage: context.store.storage, now: () => new Date("2026-12-03T07:30:00Z") });
    const pack = await packs.save(actor, workspaceId, retained.listings.digital, { expectedVersion: 0, shopId, channel: "etsy", files: [{ printApprovalId: retained.print.approvalId, filename: "Kingfisher-A4.png" }], requestKey: randomUUID() });
    await packs.release(actor, workspaceId, retained.listings.digital, { revisionId: pack.current!.id, fingerprint: pack.current!.fingerprint, requestKey: randomUUID(), confirmed: true });
  }
  let sequence = 0;
  async function newOrder(input: { quantity?: number; digital?: boolean; corrected?: boolean } = {}) {
    const serial = ++sequence, receiptId = String(35100000 + serial), transactionId = String(45100000 + serial * 10 + 1), digitalTransactionId = String(45100000 + serial * 10 + 2), quantity = input.quantity ?? 2;
    const transactions = [etsyRawTransaction({ id: transactionId, receiptId, listingId: readinessFixtureIds.nurseryListing, productId: readinessFixtureIds.nurseryVariation, sku: retained.nurseryVariant.sku, title: "Personalised nursery print", quantity, priceMinor: 2000 })];
    if (input.digital !== false) transactions.push({ ...etsyRawTransaction({ id: digitalTransactionId, receiptId, listingId: readinessFixtureIds.digitalListing, productId: readinessFixtureIds.digitalVariation, sku: retained.digital.variants[0].sku, title: "Digital Kingfisher download", quantity: 1, priceMinor: 500 }), is_digital: true });
    const raw = etsyRawReceipt({ id: receiptId, transactions }); raw.grandtotal.amount = String(quantity * 2000 + (input.digital !== false ? 500 : 0) + 300); raw.subtotal.amount = String(quantity * 2000 + (input.digital !== false ? 500 : 0)); raw.total_price.amount = raw.subtotal.amount;
    retained.connection.setRows([...retained.connection.rows(), raw]); const order = await retained.ingest(receiptId), line = order.lines.find((item) => item.transactionId === transactionId)!;
    await retained.readinessService.saveBuyer(actor, workspaceId, order.order.id, { ...retained.buyer, personalisation: { [transactionId]: "Elodie" }, reference: "Merchant confirmed the exact wording and complete GB address for this local supplier-order fixture.", requestKey: randomUUID() });
    let detail = await retained.generate(null, "Prepare the purchased two-copy fixture print.", line.id); detail = await retained.drain(line.id); const first = currentBuyerProof(detail), firstShare = await retained.share(detail);
    if (input.corrected !== false) {
      await retained.proofService.decide(firstShare.token, line.id, first.id, { decision: "changes_requested", comment: "Please use the requested accent: \u00c9lodie.", confirmed: true, requestKey: randomUUID() });
      await retained.wording("\u00c9lodie", order.order.id, transactionId); detail = await retained.generate(1, "Apply the buyer's accent correction.", line.id); detail = await retained.drain(line.id);
    }
    const version = currentBuyerProof(detail), shared = input.corrected !== false ? await retained.share(detail) : firstShare;
    await retained.proofService.decide(shared.token, line.id, version.id, { decision: "approved", comment: "The exact wording and production design are correct.", confirmed: true, requestKey: randomUUID() });
    const production = await retained.proofService.fulfilmentReference(actor, workspaceId, line.id), readiness = await retained.readinessService.get(actor, workspaceId, order.order.id);
    assert.equal(readiness.ready, true, JSON.stringify(readiness.lines.map((item) => ({ sku: item.sku, blockers: item.blockers }))));
    return { order, orderId: order.order.id, lineId: line.id, transactionId, receiptId, digitalLineId: order.lines.find((item) => item.transactionId === digitalTransactionId)?.id ?? null, production, version, raw };
  }
  const current = await newOrder(initialOrder), delivery = createSupplierArtworkDelivery({ database, storage: context.store.storage, baseURL: "https://doodlefleet.example.test", now: context.now }), delivered: { url: string; lineId: string; checksum: string; byteSize: number }[] = [];
  const transport = supplierOrderTransport({ now: context.now, checkArtwork: async (value) => {
    const uri = new URL(value), parts = uri.pathname.split("/"); assert.equal(parts.slice(0, 3).join("/"), "/api/supplier-order-artwork");
    const lineId = parts[4], file = await delivery.file(parts[3], lineId, uri.searchParams.get("token")); assert.equal(createHash("sha256").update(file.bytes).digest("hex"), file.sha256);
    delivered.push({ url: value, lineId, checksum: file.sha256, byteSize: file.bytes.byteLength });
  } });
  const credential = createSupplierOrderCredentialSession({ database, provider: transport.provider, crypto: createPrintShrimpCrypto(retained.supplierEncryptionKey), now: context.now }), supplierOrders = createSupplierOrderService({ database, now: context.now, supplierRelease: retained.supplierRelease });
  const worker = (options: Partial<Parameters<typeof createSupplierOrderWorker>[0]> = {}) => createSupplierOrderWorker({ database, storage: context.store.storage, now: context.now, supplierRelease: retained.supplierRelease, delivery, withSession: credential.withSession, leaseMs: 1000, ...options });
  return { ...retained, supplierOption: option, supplierMapping: mapped, approveSupplierOption, current, newOrder, database, delivery, transport, credential, supplierOrders, worker, delivered, deliveredFiles: delivered };
}
