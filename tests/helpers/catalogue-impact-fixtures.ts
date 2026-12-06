import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import sharp from "sharp";
import { getDatabase } from "../../lib/db";
import { createArtworkService } from "../../lib/artwork/service";
import { createSceneService } from "../../lib/scenes/service";
import { createRenderWorker } from "../../lib/render-jobs/worker";
import { createEtsyPublishingService } from "../../lib/etsy-publishing/service";
import { createEtsyPublishingWorker } from "../../lib/etsy-publishing/worker";
import { createHandoverService } from "../../lib/handover/service";
import { readyEtsyPublishingDraft, etsyPublishingConnectionFixture } from "./etsy-publishing-fixtures";
import { publicationFixtureSettings } from "./listing-publication-fixtures";
import { listingProfileSaveFields } from "./listing-profile-fixtures";
import { readySupplierOrderCatalogue } from "./supplier-order-fixtures";
import { listingEditorActors } from "./listing-editor-fixtures";
import { savedSceneTemplate } from "./scene-fixtures";
import { mediaGuideImage } from "./media-pack-fixtures";
import { renderFixtureStorage } from "./render-storage";
import { createTestDatabase } from "./database";

export const impactFileHash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** Genuine retained masters, approved print/scene/media versions and a fixture
 * Etsy publication. No catalogue or consent evidence is fabricated. */
export async function createCatalogueImpactFixture(baseURL = "https://doodlefleet.example.test") {
  const database = await createTestDatabase(), secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  let closed = false, externalRequests = 0, clock = new Date("2026-12-03T12:00:00Z");
  const now = () => new Date(clock);
  async function close() { if (closed) return; closed = true; globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
  try {
    const people = await listingEditorActors(database, baseURL, secret), store = renderFixtureStorage();
    globalThis.fetch = async () => { externalRequests++; throw new Error("Catalogue-impact fixtures never use live providers."); };
    const context = { database: database.prisma, actor: people.owner, workspaceId: people.workspace.id, store, now }, { owner, workspace, shopA } = people;
    const catalogue = await readyEtsyPublishingDraft(context, shopA.id);
    const original = await savedSceneTemplate(context, { name: "Light-oak Kingfisher room" });
    const replacement = await savedSceneTemplate(context, { name: "Light-oak Kingfisher room revised", overlay: false });
    const scenes = createSceneService({ database: database.prisma, storage: store.storage, now });
    async function sceneFor(template: typeof original, name = "Kingfisher shared light-oak photograph") {
      let scene = await scenes.queue(owner, workspace.id, { requestKey: randomUUID(), name, scenes: [{ templateVersionId: template.version.id, assignments: template.version.openings.map((opening) => ({ openingId: opening.id, printApprovalId: catalogue.scenes.print.approvalId! })) }] });
      assert.equal((await createRenderWorker({ database: database.prisma, storage: store.storage, now }).runOnce()).completed, 1);
      scene = await scenes.get(owner, workspace.id, scene.batch.id); const current = scene.images[0].current; assert.ok(current.result);
      await scenes.inspect(owner, workspace.id, scene.batch.id, scene.images[0].id, { revision: current.number, outputChecksum: current.result.sha256, fullImageReviewed: true });
      return scenes.decide(owner, workspace.id, scene.batch.id, scene.images[0].id, { revision: current.number, outputChecksum: current.result.sha256, decision: "approved", inspectedOutput: true });
    }
    const scene = await sceneFor(original);
    async function packFor(listingId: string, sceneRevisionId = scene.images[0].current.id) {
      let pack = await catalogue.packs.create(owner, workspace.id, { requestKey: randomUUID(), listingId, shopId: shopA.id, channel: "etsy", sceneRevisionId });
      const bytes = await mediaGuideImage(), prepared = await catalogue.assets.beginUpload(owner, workspace.id, pack.pack.id, { requestKey: randomUUID(), filename: "Kingfisher-size-guide.png", contentType: "image/png", byteSize: bytes.length });
      store.upload(prepared.upload.url, bytes); const guide = await catalogue.assets.completeUpload(owner, workspace.id, pack.pack.id, { assetId: prepared.assetId });
      const hero = randomUUID(); pack = await catalogue.packs.save(owner, workspace.id, pack.pack.id, { revision: pack.current.number, heroId: hero, requirements: { framed: true, personalised: false, requireSizeGuide: true, requireContentsGuide: false, requireFrameGuide: false }, items: [{ id: hero, kind: "scene", altText: "Kingfisher print in a light-oak room frame", source: { kind: "scene", sceneRevisionId } }, { id: randomUUID(), kind: "size-guide", altText: "Kingfisher A4 and A3 print sizes", source: { kind: "asset", assetId: guide.id } }] });
      return catalogue.packs.approve(owner, workspace.id, pack.pack.id, { revision: pack.current.number, inspectedGallery: true });
    }
    async function listing(title: string, sceneRevisionId = scene.images[0].current.id) {
      let draft = await catalogue.library.create(owner, workspace.id, { title, productId: catalogue.product.product.id, shopId: shopA.id, channel: "etsy", market: "GB", currency: "GBP", requestKey: randomUUID() });
      const pack = await packFor(draft.listing.id, sceneRevisionId);
      draft = await catalogue.library.save(owner, workspace.id, draft.listing.id, listingProfileSaveFields(draft, { description: "Merchant-written Kingfisher print description for " + title, tags: ["Kingfisher", "botanical print"], mediaPackVersionId: pack.versions[0].id }));
      return { draft, pack };
    }
    const first = await listing("Kingfisher light-oak draft one"), second = await listing("Kingfisher light-oak draft two"), live = await listing("Kingfisher light-oak live listing"), unrelated = await listing("Unrelated botanical template listing", catalogue.scenes.batch.images[1].current.id);
    const review = await catalogue.publication.saveSettings(owner, workspace.id, live.draft.listing.id, { expectedVersion: 0, requestKey: randomUUID(), content: { ...publicationFixtureSettings, categoryAttributes: "[]" } });
    assert.equal(review.validation.blocking.length, 0);
    const approved = await catalogue.publication.signoff(owner, workspace.id, live.draft.listing.id, { fingerprint: review.fingerprint, requestKey: randomUUID(), note: "Approve the exact light-oak fixture listing." });
    const connection = await etsyPublishingConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopA.id, now, baseURL, externalShopId: "105050" });
    const publisher = createEtsyPublishingService({ database: database.prisma, now, checkConnection: (actor, wid, id) => connection.connection.assertPublishAllowed(actor, wid, id) });
    const queued = await publisher.enqueue(owner, workspace.id, live.draft.listing.id, { signoffId: approved.currentApproval!.id, fingerprint: approved.fingerprint, confirmed: true, requestKey: randomUUID() });
    await createEtsyPublishingWorker({ database: database.prisma, storage: store.storage, withSession: connection.withSession, now }).runOnce();
    const published = await publisher.get(owner, workspace.id, queued.job.id); assert.equal(published.job.status, "published");
    async function newScenario(name: string) {
      const original = await savedSceneTemplate(context, { name }), replacement = await savedSceneTemplate(context, { name: name + " replacement", overlay: false }), scene = await sceneFor(original, name + " source scene"), first = await listing(name + " first draft", scene.images[0].current.id);
      return { original, replacement, scene, first };
    }
    let historical: Awaited<ReturnType<typeof readySupplierOrderCatalogue>> | null = null;
    async function approvedOrder() { historical ??= await readySupplierOrderCatalogue(context, people.shopB.id, { digital: false }); return historical; }
    async function framedSupplier() {
      const order = await approvedOrder();
      const product = await order.products.addVariant(owner, workspace.id, order.nursery.product.id, { sku: "PP050-KINGFISHER-A4-OAK", size: "A4", frame: "Light oak", finish: "Matt", status: "active" });
      const variant = product.variants.find((item) => item.sku === "PP050-KINGFISHER-A4-OAK")!;
      const option = await order.supplier.createOption(owner, workspace.id, { supplierName: "PrintShrimp", name: "PP050 A4 light-oak option", reference: "PP050-A4-OAK", variant: { size: "A4", frame: "Light oak", finish: "Matt" }, requirements: { widthMm: 210, heightMm: 297, minPpi: 300, maxBytes: 10 * 1024 * 1024, formats: ["png"] }, costs: { unitCostMinor: 1200, shippingCostMinor: 400, sampleCostMinor: 1600, currency: "GBP" }, markets: ["GB"], terms: "Operator-entered fixture only.", provenance: { kind: "manual", reference: "PP050 recorded local option; no supplier order." } });
      const sample = await order.supplier.createSample(owner, workspace.id, option.option.id, { variantId: variant.id, printApprovalId: order.print.approvalId, market: "GB", plannedCostMinor: 1600, currency: "GBP" });
      const spend = await order.supplier.requestSpendApproval(owner, workspace.id, option.option.id, sample.sample.id, { dueDate: "2026-12-04", changeSummary: "Approve fixture sample spend." }); await order.approvals.decide(owner, workspace.id, spend.id, { titleVersion: spend.titleVersion, supplierRevision: spend.supplier!.revision, decision: "approved" });
      const photo = await order.photos.upload(owner, workspace.id, option.option.id, sample.sample.id, { requestKey: randomUUID(), filename: "Light-oak-sample.png", contentType: "image/png", bytes: order.photoBytes });
      const inspection = await order.supplier.recordInspection(owner, workspace.id, option.option.id, sample.sample.id, { sampleReference: "PP050-LIGHT-OAK", findings: { printQuality: "pass", paper: "pass", frame: "pass", packaging: "pass", delivery: "pass", notes: "Local fixture quality evidence." }, photoIds: [photo.id] });
      const quality = await order.supplier.requestQualityApproval(owner, workspace.id, option.option.id, sample.sample.id, { inspectionRevision: inspection.sample.inspections[0].number, dueDate: "2026-12-04", changeSummary: "Approve fixture sample quality." }); await order.approvals.decide(owner, workspace.id, quality.id, { titleVersion: quality.titleVersion, supplierRevision: quality.supplier!.revision, decision: "approved" });
      const mapped = await order.supplier.mapVariant(owner, workspace.id, product.product.id, variant.id, { market: "GB", optionId: option.option.id, printApprovalId: order.print.approvalId }); assert.equal(mapped.eligibility.productionReady, true);
      return { order, product, variant, option, mapped };
    }
    const handovers = createHandoverService({ database: database.prisma, storage: store.storage, now });
    async function handover(versionId: string) { return handovers.create(owner, workspace.id, { title: "PP050 authorised original production handover", recipientId: owner.id, versionIds: [versionId], caseIds: [], expiresHours: 24, confirmed: true, requestKey: randomUUID() }); }
    async function replacementMaster(artworkId: string, size = { width: 3600, height: 5100 }) {
      const bytes = await sharp({ create: { ...size, channels: 4, background: { r: 80, g: 160, b: 190, alpha: 1 } } }).png().toBuffer();
      const artwork = createArtworkService({ database: database.prisma, storage: store.storage, now });
      const upload = await artwork.beginUpload(owner, workspace.id, { artworkId, requestKey: randomUUID(), filename: "Kingfisher-replacement-master.png", contentType: "image/png", byteSize: bytes.length });
      store.upload(upload.upload.url, bytes); const version = await artwork.completeUpload(owner, workspace.id, upload.artworkId, { uploadId: upload.uploadId }); return { artwork, version, bytes };
    }
    return { ...people, database, baseURL, secret, store, now, setTime(value: string) { clock = new Date(value); }, close, networkRequests: () => externalRequests, context, catalogue, original, replacement, scenes, scene, first, second, live, unrelated, connection, publisher, published, listing, newScenario, approvedOrder, framedSupplier, handovers, handover, replacementMaster };
  } catch (error) { await close(); throw error; }
}
export type CatalogueImpactFixture = Awaited<ReturnType<typeof createCatalogueImpactFixture>>;
