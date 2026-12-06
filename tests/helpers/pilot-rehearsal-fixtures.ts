import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createListingLibraryService } from "../../lib/listings/service";
import type { ListingEditorDetail } from "../../lib/listings/policy";
import { createListingPublicationService } from "../../lib/listing-publication/service";
import type { ListingPublicationReview } from "../../lib/listing-publication/policy";
import { createEtsyPublishingService } from "../../lib/etsy-publishing/service";
import { createEtsyPublishingWorker } from "../../lib/etsy-publishing/worker";
import type { EtsyPublishingDetail } from "../../lib/etsy-publishing/policy";
import { createEtsyReceiptWorker } from "../../lib/etsy-receipts/worker";
import { createEtsyReceiptService } from "../../lib/etsy-receipts/service";
import { createSceneService } from "../../lib/scenes/service";
import { createMediaPackService } from "../../lib/media-packs/service";
import { createRenderWorker } from "../../lib/render-jobs/worker";
import { createSupplierTrackingService } from "../../lib/supplier-tracking/service";
import { createSupplierTrackingWorker } from "../../lib/supplier-tracking/worker";
import type { SupplierTrackingDetail } from "../../lib/supplier-tracking/policy";
import type { SupplierOrderReview } from "../../lib/supplier-orders/policy";
import { createOrderCancellationService } from "../../lib/order-cancellations/service";
import { createTransactionService } from "../../lib/transactions/service";
import type { TransactionDetail } from "../../lib/transactions/policy";
import type { BuyerProofDetail } from "../../lib/buyer-proofs/policy";
import { createLaunchChecklistService } from "../../lib/launch-checklists/service";
import type { LaunchChecklistDetail } from "../../lib/launch-checklists/policy";
import { createPilotRunService } from "../../lib/pilot-runs/service";
import { readySupplierOrderCatalogue } from "./supplier-order-fixtures";
import { supplierTrackingEtsyFixture } from "./supplier-tracking-etsy";
import { etsyPublishingConnectionFixture } from "./etsy-publishing-fixtures";
import { etsyRawReceipt, etsyRawTransaction, etsyReceiptConnectionFixture } from "./etsy-receipt-fixtures";
import { etsyImportConnectionFixture } from "./etsy-import-fixtures";
import { publicationFixtureSettings } from "./listing-publication-fixtures";
import { listingProfileSaveFields } from "./listing-profile-fixtures";
import { savedSceneTemplate, sceneOpenings, type SceneFixtureContext } from "./scene-fixtures";
import { currentBuyerProof, buyerProofToken } from "./buyer-proof-fixtures";
import type { ListingEditorIdentity } from "./listing-editor-fixtures";
import { installPilotRehearsalServices } from "./pilot-rehearsal-runtime";

export const PILOT_REHEARSAL_URL = "https://doodlefleet.example.test";
type Params = Record<string, string>;
type Handler = (request: Request, context: { params: Promise<Params> }) => Promise<Response>;

/** Calls the production HTTP handlers with real verified Better Auth sessions.
 * Only provider runtimes are replaced; guards, parsers and services are real. */
export function pilotRehearsalHttp(actor: ListingEditorIdentity, workspaceId: string, origin = PILOT_REHEARSAL_URL) {
  let requestCount = 0;
  async function response(route: string, method = "GET", params: Params = {}, body?: unknown, person: ListingEditorIdentity | null = actor) {
    const scoped = { workspaceId, ...params }, template = "/api/" + route, path = template.replace(/\[([^\]]+)\]/gu, (_, key: string) => scoped[key as keyof typeof scoped] ?? "");
    const routeHandlers = await import(new URL("../../app/api/" + route + "/route.ts", import.meta.url).href) as Record<string, Handler>;
    assert.equal(typeof routeHandlers[method], "function", `Use the supported ${method} entry point for ${template}.`);
    requestCount++;
    return routeHandlers[method](new Request(origin + path, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve(scoped) });
  }
  async function call<T>(route: string, method = "GET", params: Params = {}, body?: unknown): Promise<T> {
    const result = await response(route, method, params, body);
    assert.equal(result.status, 200, `${method} ${route}: ${JSON.stringify(await result.clone().json())}`);
    assert.match(result.headers.get("cache-control") ?? "", /private|no-store/u);
    return result.json() as Promise<T>;
  }
  return { call, response, count: () => requestCount };
}

/** A complete retained-source rehearsal. No PP045 evidence is fabricated in SQL.
 * The base fixtures exercise real upload, print, sample and approval services;
 * the two pilot journeys below use the ordinary production route handlers. */
export async function preparePilotRehearsal(context: SceneFixtureContext & { actor: ListingEditorIdentity; baseURL?: string }, shopId: string, clock: { advance(milliseconds?: number): void }) {
  const { database, actor, workspaceId, store, now = () => new Date() } = context;
  const retained = await readySupplierOrderCatalogue(context, shopId), http = pilotRehearsalHttp(actor, workspaceId, context.baseURL);
  const library = createListingLibraryService({ database, storage: store.storage, now });
  const publication = createListingPublicationService({ database, storage: store.storage, now });
  const publishingConnection = await etsyPublishingConnectionFixture({ database, actor, workspaceId, shopId, now });
  const publishing = createEtsyPublishingService({ database, now, checkConnection: publishingConnection.connection.assertPublishAllowed });
  const transactions = createTransactionService({ database, now }), cancellations = createOrderCancellationService({ database, now });
  const launch = createLaunchChecklistService({ database, now }), runs = createPilotRunService({ database, now });
  installPilotRehearsalServices({ listings: library, publication, publishing, receipts: retained.receipts, readiness: retained.readinessService, proofs: retained.proofService, supplier: retained.supplierOrders, transactions, cancellations, launch, runs });

  // A real approved scene uses the exact approved A4 paper that is released.
  const template = await savedSceneTemplate(context, { name: "Pilot A4 room", overlay: false, openings: sceneOpenings().slice(0, 1).map((opening) => ({ ...opening, ratio: { family: "ISO-A", orientation: "portrait", overridden: true } })) });
  const scenes = createSceneService({ database, storage: store.storage, now });
  let scene = await scenes.queue(actor, workspaceId, { requestKey: randomUUID(), name: "Pilot print in room", scenes: [{ templateVersionId: template.version.id, assignments: template.version.openings.map((opening) => ({ openingId: opening.id, printApprovalId: retained.print.approvalId })) }] });
  await createRenderWorker({ database, storage: store.storage, now }).runOnce();
  scene = await scenes.get(actor, workspaceId, scene.batch.id);
  const image = scene.images[0]; assert.ok(image.current.result);
  await scenes.inspect(actor, workspaceId, scene.batch.id, image.id, { revision: 1, outputChecksum: image.current.result.sha256, fullImageReviewed: true });
  scene = await scenes.decide(actor, workspaceId, scene.batch.id, image.id, { revision: 1, outputChecksum: image.current.result.sha256, decision: "approved", inspectedOutput: true });
  const packs = createMediaPackService({ database, storage: store.storage, now });
  // Both offered pilot products are the exact A4 unframed combination. The
  // nursery design adds the purchase-time name after the public base listing.
  await retained.supplier.mapVariant(actor, workspaceId, retained.kingfisher.product.id, retained.kingfisher.variants[0].id, { market: "GB", optionId: retained.supplierOption.option.id, printApprovalId: retained.print.approvalId });
  const setup = await import("../../lib/workspaces/shop-setup");
  const shopSetup = setup.createShopSetupService({ database });
  const before = await shopSetup.get(actor, workspaceId, shopId);
  await shopSetup.save(actor, workspaceId, shopId, { revision: before.configuration.revision, channel: "etsy", content: { ...before.configuration.content, delivery: { destinations: "GB", processingEstimate: "Dispatch in one to three business days." } } });

  async function publish(title: string, productId: string) {
    clock.advance(1000);
    let draft = await http.call<ListingEditorDetail>("workspaces/[workspaceId]/listing-library", "POST", {}, { title, productId, shopId, channel: "etsy", market: "GB", currency: "GBP", requestKey: randomUUID() });
    let pack = await packs.create(actor, workspaceId, { requestKey: randomUUID(), listingId: draft.listing.id, shopId, channel: "etsy", sceneRevisionId: scene.images[0].current.id });
    pack = await packs.save(actor, workspaceId, pack.pack.id, { revision: pack.current.number, heroId: pack.current.heroId, requirements: pack.current.requirements, items: pack.current.items.map((item) => ({ id: item.id, kind: item.kind, altText: `${title} displayed as the exact approved A4 unframed paper`, source: { kind: "scene", sceneRevisionId: scene.images[0].current.id } })) });
    const approvedPack = await packs.approve(actor, workspaceId, pack.pack.id, { revision: pack.current.number, inspectedGallery: true });
    draft = await http.call<ListingEditorDetail>("workspaces/[workspaceId]/listing-library/[listingId]", "PATCH", { listingId: draft.listing.id }, listingProfileSaveFields(draft, { description: `${title}. Locally recorded original artwork on an A4 unframed print.`, tags: ["wall art", "A4 print"], mediaPackVersionId: approvedPack.versions[0].id }));
    let approved = await http.call<ListingPublicationReview>("workspaces/[workspaceId]/listing-library/[listingId]/publication", "PATCH", { listingId: draft.listing.id }, { expectedVersion: 0, requestKey: randomUUID(), content: { ...publicationFixtureSettings, categoryAttributes: "[]" } });
    assert.deepEqual(approved.validation.blocking, []);
    approved = await http.call<ListingPublicationReview>("workspaces/[workspaceId]/listing-library/[listingId]/publication/signoff", "POST", { listingId: draft.listing.id }, { fingerprint: approved.fingerprint, note: "Owner approves this exact fixture pilot listing and destination.", requestKey: randomUUID() });
    assert.ok(approved.currentApproval);
    const queued = await http.call<EtsyPublishingDetail>("workspaces/[workspaceId]/listing-library/[listingId]/publish", "POST", { listingId: draft.listing.id }, { signoffId: approved.currentApproval.id, fingerprint: approved.fingerprint, requestKey: randomUUID(), confirmed: true });
    await createEtsyPublishingWorker({ database, storage: store.storage, now, withSession: publishingConnection.withSession }).runOnce();
    const finished = await http.call<EtsyPublishingDetail>("workspaces/[workspaceId]/publishing/[jobId]", "GET", { jobId: queued.job.id });
    assert.equal(finished.job.status, "published");
    const link = await database.etsyExternalListing.findFirstOrThrow({ where: { workspaceId, listingId: draft.listing.id }, include: { variations: true } });
    return { draft, approved, published: finished, link, variant: link.variations[0] };
  }
  const standardListing = await publish("Kingfisher standard pilot print", retained.kingfisher.product.id);
  const personalisedListing = await publish("Personalised nursery pilot print", retained.nursery.product.id);
  clock.advance(1000);
  let design = await retained.personalisation.create(actor, workspaceId, { listingId: personalisedListing.draft.listing.id, printApprovalId: retained.print.approvalId, field: { ...retained.design.current.field }, policy: { buyerApprovalRequired: true, revisionAllowance: 1, reminderHours: 48, reminderReference: "proof_sent" } });
  assert.equal((await retained.personalisation.preview(actor, workspaceId, design.template.id, { revision: design.current.number })).valid, true);
  const approval = await retained.personalisation.requestApproval(actor, workspaceId, design.template.id, { revision: design.current.number, dueDate: "2026-12-05", changeSummary: "Approve the exact name design and buyer-proof policy before either pilot purchase." });
  await retained.approvals.decide(actor, workspaceId, approval.id, { titleVersion: approval.titleVersion, personalisationRevision: approval.personalisation!.revision, decision: "approved" });
  design = await retained.personalisation.get(actor, workspaceId, design.template.id); assert.equal(design.versions.length, 1);

  // Reconsent through PP012 after publishing; reuse the actual encrypted receipt
  // adapter and then its separate, explicit transactions_w tracking consent.
  const importConnection = await etsyImportConnectionFixture({ database, actor, workspaceId, shopId, now, rows: [] });
  const connection = await etsyReceiptConnectionFixture({ database, actor, workspaceId, shopId, now }, importConnection, retained.connection.rows());
  const receiptConfiguration = { database, now, withSession: connection.withSession, checkConnection: connection.connection.assertReceiptReadAllowed, scheduleEnabled: false };
  const receipts = createEtsyReceiptService(receiptConfiguration);
  const etsy = await supplierTrackingEtsyFixture(context, shopId, connection);
  const tracking = createSupplierTrackingService({ database, now, checkEtsy: etsy.connection.assertShipmentAllowed });
  const trackingWorker = () => createSupplierTrackingWorker({ database, now, withSupplierSession: retained.credential.withSession, withEtsySession: etsy.connection.withShipmentSession, withEtsyReadSession: etsy.connection.withShipmentReadSession, leaseMs: 1000, retryDelayMs: 1, scheduleEnabled: false });
  installPilotRehearsalServices({ tracking, receipts });
  let serial = 0;
  const receiptWorker = () => createEtsyReceiptWorker(receiptConfiguration);
  async function ingest(raw: ReturnType<typeof etsyRawReceipt>) {
    connection.setRows([...connection.rows().filter((row) => row.receipt_id !== raw.receipt_id), raw]);
    const job = await http.call<{ job: { id: string } }>("workspaces/[workspaceId]/orders/shops/[shopId]/reconcile", "POST", { shopId }, { fullScan: true, requestKey: randomUUID() });
    for (let pass = 0; pass < 8; pass++) { await receiptWorker().runOnce(); const current = await receipts.job(actor, workspaceId, job.job.id); if (current.job.status === "completed") break; clock.advance(1001); }
    const row = await database.etsyOrderReceipt.findFirstOrThrow({ where: { workspaceId, shopId, receiptId: String(raw.receipt_id) } });
    return receipts.get(actor, workspaceId, row.orderId);
  }
  async function newSale(kind: "standard" | "personalised", wording = "Elodie") {
    clock.advance(1000); const source = kind === "standard" ? standardListing : personalisedListing, receiptId = String(39500000 + ++serial), transactionId = String(49500000 + serial);
    const raw = etsyRawReceipt({ id: receiptId, transactions: [etsyRawTransaction({ id: transactionId, receiptId, listingId: source.link.externalListingId, productId: source.variant.externalVariationId, sku: source.variant.sku!, quantity: 1, priceMinor: 2000, title: source.draft.listing.title })] });
    const timestamp = Math.floor(now().getTime() / 1000); Object.assign(raw, { create_timestamp: timestamp, created_timestamp: timestamp, update_timestamp: timestamp, updated_timestamp: timestamp });
    for (const line of raw.transactions) Object.assign(line, { create_timestamp: timestamp, created_timestamp: timestamp, paid_timestamp: timestamp });
    raw.grandtotal.amount = "2300"; raw.subtotal.amount = "2000"; raw.total_price.amount = "2000";
    const order = await ingest(raw), line = order.lines[0];
    await http.call("workspaces/[workspaceId]/orders/[orderId]/buyer", "POST", { orderId: order.order.id }, { ...retained.buyer, personalisation: kind === "personalised" ? { [transactionId]: wording } : {}, requestKey: randomUUID() });
    return { kind, source, order, orderId: order.order.id, lineId: line.id, receiptId, transactionId, raw };
  }
  type Sale = Awaited<ReturnType<typeof newSale>>;
  async function generate(target: Sale, expectedVersion: number | null) {
    await http.call("workspaces/[workspaceId]/proofs/[lineId]/generate", "POST", { lineId: target.lineId }, { expectedVersion, revisionReason: "Render the buyer's exact current pilot wording.", requestKey: randomUUID() });
    return retained.drain(target.lineId);
  }
  async function share(target: Sale, detail: BuyerProofDetail) {
    const version = currentBuyerProof(detail);
    const prepared = await http.call<{ link: { id: string; url: string } }>("workspaces/[workspaceId]/proofs/[lineId]/share", "POST", { lineId: target.lineId }, { versionId: version.id, expiresInHours: 168, channel: "manual_share", reference: "Fixture merchant confirms this version's permitted private buyer channel.", confirmed: true, requestKey: randomUUID() });
    await http.call("workspaces/[workspaceId]/proofs/[lineId]/confirm-shared", "POST", { lineId: target.lineId }, { linkId: prepared.link.id, reference: "Fixture merchant recorded manual sharing of this exact version.", confirmed: true, requestKey: randomUUID() });
    return { token: buyerProofToken(prepared.link.url), version };
  }
  const decision = (target: Sale, shared: Awaited<ReturnType<typeof share>>, value: "approved" | "changes_requested", comment: string) => http.call("buyer-proofs/[lineId]/[versionId]/decision", "POST", { lineId: target.lineId, versionId: shared.version.id }, { token: shared.token, decision: value, comment, confirmed: true, requestKey: randomUUID() });
  async function queue(target: Sale) {
    const review = await http.call<SupplierOrderReview>("workspaces/[workspaceId]/orders/[orderId]/supplier-submission", "GET", { orderId: target.orderId });
    assert.equal(review.eligible, true, JSON.stringify(review.blockers));
    const body = { fingerprint: review.fingerprint, confirmed: true, requestKey: randomUUID() };
    const first = await http.call<SupplierOrderReview>("workspaces/[workspaceId]/orders/[orderId]/supplier-submission/confirm", "POST", { orderId: target.orderId }, body);
    return { ...target, reference: first.intent!.externalReference, intentId: first.intent!.id, confirmation: body };
  }
  type Queued = Awaited<ReturnType<typeof queue>>;
  async function submit(target: Queued) {
    for (let pass = 0; pass < 6; pass++) { await retained.worker().runOnce(); const review = await retained.supplierOrders.review(actor, workspaceId, target.orderId); if (review.intent!.status === "submitted") return review; clock.advance(1001); }
    throw new Error("The local pilot supplier intent did not settle.");
  }
  async function dispatch(target: Queued) {
    retained.transport.observe(target.reference, { status: "Shipped", paid: true, tracking: "PILOT" + target.receiptId + "GB", carrier: "Royal Mail" });
    await http.call("workspaces/[workspaceId]/orders/[orderId]/supplier-tracking/refresh", "POST", { orderId: target.orderId }, { requestKey: randomUUID() });
    for (let pass = 0; pass < 6; pass++) { await trackingWorker().runOnce(); clock.advance(1001); if ((await tracking.detail(actor, workspaceId, target.orderId)).tracking.pollStatus === "idle") break; }
    let detail = await http.call<SupplierTrackingDetail>("workspaces/[workspaceId]/orders/[orderId]/supplier-tracking/parcels", "POST", { orderId: target.orderId }, { reference: "PILOT-PARCEL-" + target.receiptId, stage: "dispatched", carrier: "Royal Mail", tracking: "PILOT" + target.receiptId + "GB", scope: [{ lineId: target.lineId, quantity: 1 }], source: "external_confirmation", checkedAt: now().toISOString(), evidence: "Fixture provider confirms this exact parcel and line quantity dispatched; no live shipment exists.", confirmed: true, requestKey: randomUUID() });
    const parcel = detail.parcels[0]; assert.equal(parcel.eligible, true, JSON.stringify(parcel.blockers));
    await http.call("workspaces/[workspaceId]/orders/[orderId]/supplier-tracking/parcels/[parcelId]/dispatch", "POST", { orderId: target.orderId, parcelId: parcel.id }, { fingerprint: parcel.fingerprint, confirmed: true, requestKey: randomUUID() });
    for (let pass = 0; pass < 8; pass++) { await trackingWorker().runOnce(); clock.advance(1001); detail = await tracking.detail(actor, workspaceId, target.orderId); if (detail.parcels[0].etsy.status === "confirmed") break; }
    assert.equal(detail.parcels[0].etsy.status, "confirmed"); return detail;
  }
  const costDates = new Map<string, string>();
  async function costs(target: Sale) {
    const occurredAt = costDates.get(target.orderId) ?? now().toISOString(); costDates.set(target.orderId, occurredAt);
    const records = [];
    for (const [category, amountMinor] of [["supplier_production", 700], ["supplier_postage", 400], ["marketplace_fee", 100]] as const) records.push(await http.call<TransactionDetail>("workspaces/[workspaceId]/transactions", "POST", {}, { shopId, source: category === "marketplace_fee" ? "marketplace_statement" : "supplier_statement", reference: `${category.toUpperCase()}-PILOT-${target.receiptId}`, category, status: "confirmed", amountMinor, currency: "GBP", occurredAt, description: "Actual fixture statement entry for the exact pilot line.", evidence: "The local statement confirms this amount and stable reference; no money moved.", orderId: target.orderId, lineId: target.lineId, confirmed: true, requestKey: randomUUID() }));
    await http.call("workspaces/[workspaceId]/transactions/synchronize", "POST", {}, { shopId, requestKey: randomUUID() });
    return records;
  }
  const pilot = await http.call<LaunchChecklistDetail>("workspaces/[workspaceId]/launch-checklists", "POST", {}, { shopId, publicationJobIds: [standardListing.published.job.id, personalisedListing.published.job.id], requestKey: randomUUID() });
  return { retained, http, pilot, runs, launch, library, publication, publishing, publishingConnection, transactions, cancellations, tracking, trackingWorker, etsy, standardListing, personalisedListing, design, receiptWorker, ingest, newSale, generate, share, decision, queue, submit, dispatch, costs, clock,
    async assertProductionHash(target: Sale) { const file = await retained.proofService.fulfilmentReference(actor, workspaceId, target.lineId); const output = await database.artworkRender.findUniqueOrThrow({ where: { id: file.renderId } }); const bytes = await store.storage.read(output.outputKey, 50_000_000); assert.equal(createHash("sha256").update(bytes).digest("hex"), file.sha256); return file; } };
}
