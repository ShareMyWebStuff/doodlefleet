import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createSupplierConnectionService } from "../../lib/supplier-connections/service";
import { createPrintShrimpCrypto } from "../../lib/supplier-connections/crypto";
import { createPrintShrimpProvider, PRINTSHRIMP_CHECK_URL } from "../../lib/supplier-connections/provider";
import { createShopRepository } from "../../lib/workspaces/shops";
import { createShopSetupService } from "../../lib/workspaces/shop-setup";
import { emptyShopSetupContent } from "../../lib/workspaces/shop-setup-policy";
import { createProductService } from "../../lib/products/service";
import { createPricingService } from "../../lib/pricing/service";
import { createApprovalRepository } from "../../lib/workspaces/approvals";
import { createMediaPackService } from "../../lib/media-packs/service";
import { createMediaAssetService } from "../../lib/media-packs/assets";
import type { PricingInputs } from "../../lib/pricing/calculations";
import { approvedMediaScenes, mediaGuideImage } from "./media-pack-fixtures";
import { legacySupplierConnectionBaseline, supplierConnectionActors, type SupplierConnectionIdentity } from "./supplier-connection-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

export const listingEditorActors = supplierConnectionActors;
export type ListingEditorIdentity = SupplierConnectionIdentity;

/** The editor consumes real approved scene/media and effective price versions. */
export async function readyListingEditorCatalogue(context: SceneFixtureContext) {
  const { database, store, actor, workspaceId, now } = context;
  const scenes = await approvedMediaScenes(context);
  const products = createProductService({ database, now });
  let product = await products.createProduct(actor, workspaceId, { name: "T-Rex nursery print", type: "physical", artworkId: scenes.print.artworkId });
  product = await products.addVariant(actor, workspaceId, product.product.id, { sku: "TREX-A4-UNFRAMED", size: "A4", frame: "Unframed", finish: "Matt", status: "active" });
  product = await products.addVariant(actor, workspaceId, product.product.id, { sku: "TREX-A3-OAK", size: "A3", frame: "Light oak", finish: "Matt", status: "active" });
  const pricing = createPricingService({ database, now }), approvals = createApprovalRepository(database, { now });
  const profiles = [];
  for (const variant of product.variants) {
    const framed = variant.sku === "TREX-A3-OAK";
    const inputs: PricingInputs = { currency: "GBP", itemPriceMinor: framed ? 3000 : 2000, discountMinor: framed ? 0 : 200, buyerDeliveryMinor: 300, productionCostMinor: framed ? 1000 : 700, shippingCostMinor: 400, transactionFeeBps: 0, paymentFeeBps: 0, paymentFixedMinor: 0, listingFeeMinor: 100, otherCostMinor: 0, targetContributionMinor: 900, minNetItemPriceMinor: framed ? 2500 : 1700, maxDiscountBps: 1000, feeBasis: "net_item" };
    const draft = await pricing.create(actor, workspaceId, { variantId: variant.id, market: "GB", requestKey: randomUUID(), costMode: "assumption", sourceReference: "PP024 illustrative fixture costs and zero percentage/fixed fee assumptions; not current provider fees.", inputs });
    const review = await pricing.requestApproval(actor, workspaceId, draft.profile.id, { revision: 1, dueDate: "2026-12-04", changeSummary: "Approve the exact local price used by the listing editor fixture." });
    await approvals.decide(actor, workspaceId, review.id, { titleVersion: review.titleVersion, pricingRevision: review.pricing!.revision, decision: "approved", reason: "Owner accepted the exact illustrative source price." });
    profiles.push(await pricing.get(actor, workspaceId, draft.profile.id));
  }
  const packs = createMediaPackService({ database, storage: store.storage, now });
  const assets = createMediaAssetService({ database, storage: store.storage, now });
  async function approvedPack(listingId: string, shopId: string) {
    let pack = await packs.create(actor, workspaceId, { requestKey: randomUUID(), listingId, shopId, channel: "etsy", sceneRevisionId: scenes.batch.images[0].current.id });
    const bytes = await mediaGuideImage();
    const upload = await assets.beginUpload(actor, workspaceId, pack.pack.id, { requestKey: randomUUID(), filename: "T-Rex sizes.png", contentType: "image/png", byteSize: bytes.length });
    store.upload(upload.upload.url, bytes);
    const guide = await assets.completeUpload(actor, workspaceId, pack.pack.id, { assetId: upload.assetId });
    const first = randomUUID(), second = randomUUID(), size = randomUUID();
    pack = await packs.save(actor, workspaceId, pack.pack.id, { revision: pack.current.number, heroId: second, requirements: { framed: true, personalised: false, requireSizeGuide: true, requireContentsGuide: false, requireFrameGuide: false }, items: [
      { id: first, kind: "scene", altText: "T-Rex nursery print in its first approved room scene", source: { kind: "scene", sceneRevisionId: scenes.batch.images[0].current.id } },
      { id: size, kind: "size-guide", altText: "A4 unframed and A3 oak nursery print size guide", source: { kind: "asset", assetId: guide.id } },
      { id: second, kind: "scene", altText: "Hero T-Rex print in the second approved nursery scene", source: { kind: "scene", sceneRevisionId: scenes.batch.images[1].current.id } },
    ] });
    pack = await packs.approve(actor, workspaceId, pack.pack.id, { revision: pack.current.number, inspectedGallery: true });
    assert.equal(pack.versions.length, 1); assert.equal(pack.versions[0].manifest.items[0].id, second);
    return pack;
  }
  return { scenes, products, product, pricing, profiles, approvals, packs, assets, approvedPack };
}

/** Genuine PP064 ownership evidence above the real PP023/PP022 retained history. */
export async function legacyListingEditorBaseline(context: SceneFixtureContext) {
  const retained = await legacySupplierConnectionBaseline(context);
  const { actor, database, workspaceId } = context;
  let clock = new Date("2026-12-02T13:00:00Z"); const now = () => clock;
  const key = "psk_live_" + "L".repeat(32);
  let unavailable = false;
  const provider = createPrintShrimpProvider({ fetch: async (input, init = {}) => {
    assert.equal(String(input), PRINTSHRIMP_CHECK_URL); assert.equal(init.method, "GET");
    assert.ok(new Headers(init.headers).get("x-api-key") === key, "Only the deliberate local supplier fixture credential is accepted.");
    return unavailable ? Response.json({ error: "Local fixture credential failure." }, { status: 401 }) : Response.json({ success: true, country: "United Kingdom", currency: "GBP", sizes: [] });
  } });
  const encryption = createPrintShrimpCrypto(randomBytes(32).toString("base64"));
  const supplierConnections = createSupplierConnectionService({ database, provider, crypto: encryption, now });
  const secondShop = await createShopRepository(database).create(actor, workspaceId, { name: "Existing second Etsy shop" });
  const setup = createShopSetupService({ database });
  for (const shop of [retained.shop, secondShop]) await setup.save(actor, workspaceId, shop.id, { revision: 0, channel: "etsy", content: emptyShopSetupContent() });
  const connected = await supplierConnections.connect(actor, workspaceId, retained.shop.id, { accountReference: "Existing merchant-recorded PrintShrimp account", apiKey: key, requestKey: randomUUID() });
  assert.equal(connected.account?.status, "connected"); assert.ok(connected.account);
  for (const shop of [retained.shop, secondShop]) {
    let view = await supplierConnections.saveShop(actor, workspaceId, shop.id, { expectedVersion: 0, connectionId: connected.account.id, submissionOwner: shop.id === retained.shop.id ? "Existing Etsy direct integration" : "DoodleFleet", paymentOwner: "Existing merchant", paymentMode: "wallet", fallbackOwnerId: actor.id, submissionRoute: shop.id === retained.shop.id ? "etsy_direct" : "peppypress", directForwarding: shop.id === retained.shop.id ? "active" : "inactive" });
    view = await supplierConnections.confirmRouting(actor, workspaceId, shop.id, { expectedVersion: view.configuration.version, checkedAt: now().toISOString(), reference: "Existing Owner confirmation of this exact shop's external routing." });
    await supplierConnections.recordFunding(actor, workspaceId, shop.id, { expectedVersion: view.configuration.version, status: "confirmed", autoPayment: "on", checkedAt: now().toISOString(), expiresAt: new Date(clock.getTime() + 60 * 60_000).toISOString(), reference: "Existing external wallet and account auto-payment observation; no supplier payment was made." });
  }
  assert.equal((await supplierConnections.release(actor, workspaceId, secondShop.id)).eligible, true);
  unavailable = true; clock = new Date("2026-12-02T13:01:00Z");
  let held = await supplierConnections.check(actor, workspaceId, secondShop.id);
  held = await supplierConnections.recordFunding(actor, workspaceId, secondShop.id, { expectedVersion: held.configuration.version, status: "failed", autoPayment: "on", checkedAt: now().toISOString(), expiresAt: new Date(clock.getTime() + 60 * 60_000).toISOString(), reference: "Existing independent funding failure remains assigned for manual resolution." });
  assert.ok(held.release.holds.some((hold) => hold.code === "connection_check_failed"));
  assert.ok(held.release.holds.some((hold) => hold.code === "manual_funding_failed"));
  const encrypted = await database.supplierAccountConnection.findFirstOrThrow({ where: { workspaceId } });
  assert.ok(encrypted.encryptedCredential?.startsWith("ps1."));
  assert.ok(!JSON.stringify(held).includes(key));
  return { ...retained, supplierConnections, secondShop, held, encrypted };
}
