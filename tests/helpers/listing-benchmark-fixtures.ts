import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createDoodleFleetAuth, type AuthEmail } from "../../lib/auth/config";
import { resolvePersonalWorkspace } from "../../lib/data/workspaces";
import { createArtworkService } from "../../lib/artwork/service";
import { createProductService } from "../../lib/products/service";
import { createShopRepository } from "../../lib/workspaces/shops";
import { createShopSetupService } from "../../lib/workspaces/shop-setup";
import { emptyShopSetupContent } from "../../lib/workspaces/shop-setup-policy";
import { createPricingService } from "../../lib/pricing/service";
import { createApprovalRepository } from "../../lib/workspaces/approvals";
import { renderFixtureStorage } from "./render-storage";
import type { TestDatabase } from "./database";

/** Representative local draft data; no buyer, order, provider credential or
 * live network request is needed for an authenticated library measurement. */
export async function listingBenchmarkFixtures(database: TestDatabase, baseURL: string, secret: string) {
  const emails: AuthEmail[] = [], password = "PrivateListingBaseline1234!";
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, sendEmail: async (message) => { emails.push(message); } });
  const email = `listing-baseline-${randomUUID()}@example.test`;
  const signed = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, { method: "POST", headers: { origin: baseURL, "content-type": "application/json" }, body: JSON.stringify({ name: "Listing baseline merchant", email, password }) }));
  assert.equal(signed.status, 200);
  const { user } = await signed.json();
  const verification = emails[0]?.text.match(/https?:\/\/\S+/u)?.[0]; assert.ok(verification);
  assert.equal((await auth.handler(new Request(verification))).status, 302);
  const actor = { id: user.id as string, role: "seller", emailVerified: true }, workspace = await resolvePersonalWorkspace(database.prisma, actor);
  const shops = createShopRepository(database.prisma), setup = createShopSetupService({ database: database.prisma });
  const shopIds: string[] = [];
  for (const name of ["CosyHousePrints", "Botanical wall prints"]) {
    const shop = await shops.create(actor, workspace.id, { name }); shopIds.push(shop.id);
    await setup.save(actor, workspace.id, shop.id, { revision: 0, channel: "etsy", content: emptyShopSetupContent() });
  }
  const store = renderFixtureStorage(), artwork = createArtworkService({ database: database.prisma, storage: store.storage });
  const bytes = await sharp({ create: { width: 72, height: 90, channels: 4, background: { r: 52, g: 106, b: 135, alpha: 0.7 } } }).png().toBuffer();
  const upload = await artwork.beginUpload(actor, workspace.id, { requestKey: randomUUID(), title: "Private benchmark master", filename: "benchmark-master.png", contentType: "image/png", byteSize: bytes.length });
  store.upload(upload.upload.url, bytes); await artwork.completeUpload(actor, workspace.id, upload.artworkId, { uploadId: upload.uploadId });
  const products = createProductService({ database: database.prisma }), pricing = createPricingService({ database: database.prisma }), approvals = createApprovalRepository(database.prisma);
  const catalogue: { productId: string; variants: { variantId: string; enabled: boolean; pricingVersionId: string | null; priceOverrideMinor: number | null }[] }[] = [];
  const subjects = ["Kingfisher", "T-Rex", "Botanical fern", "Blue whale", "Fox", "Mountain", "Wildflower", "Rabbit", "Woodland", "Meadow"];
  for (let index = 0; index < 20; index++) {
    const physical = index % 2 === 0;
    let detail = await products.createProduct(actor, workspace.id, { name: `${subjects[index % subjects.length]} ${physical ? "physical" : "digital"} print ${index + 1}`, type: physical ? "physical" : "digital", artworkId: upload.artworkId });
    for (let option = 0; option < 2; option++) detail = await products.addVariant(actor, workspace.id, detail.product.id, { sku: `BASELINE-${index + 1}-${option + 1}`, size: option ? "A3" : "A4", ...(physical ? { frame: option ? "Light oak" : "Unframed", finish: "Matt" } : {}), status: "active" });
    const selected = [];
    for (const variant of detail.variants) {
      const profile = await pricing.create(actor, workspace.id, { variantId: variant.id, market: "GB", requestKey: randomUUID(), costMode: "assumption", sourceReference: "Local benchmark assumptions only; no verified provider fees or paid order.", inputs: { currency: "GBP", itemPriceMinor: physical ? 2400 : 600, discountMinor: 0, buyerDeliveryMinor: physical ? 300 : 0, productionCostMinor: physical ? 800 : 0, shippingCostMinor: physical ? 400 : 0, transactionFeeBps: 0, paymentFeeBps: 0, paymentFixedMinor: 0, listingFeeMinor: 100, otherCostMinor: 0, targetContributionMinor: 300, minNetItemPriceMinor: 500, maxDiscountBps: 1000, feeBasis: "net_item" } });
      const request = await pricing.requestApproval(actor, workspace.id, profile.profile.id, { revision: 1, dueDate: "2026-12-04", changeSummary: "Local benchmark price assumptions." });
      await approvals.decide(actor, workspace.id, request.id, { titleVersion: request.titleVersion, pricingRevision: request.pricing!.revision, decision: "approved", reason: "Owner accepts this fixture price without any external write." });
      const approved = await pricing.get(actor, workspace.id, profile.profile.id);
      selected.push({ variantId: variant.id, enabled: true, pricingVersionId: approved.versions[0].id, priceOverrideMinor: null });
    }
    catalogue.push({ productId: detail.product.id, variants: selected });
  }
  const initial = new Date("2026-11-01T12:00:00Z"), names = ["nursery wall art", "framed print", "wall decor", "gift print"];
  const listingRows = Array.from({ length: 1000 }, (_, index) => ({ id: randomUUID(), ownerId: actor.id, workspaceId: workspace.id, title: `${subjects[index % subjects.length]} ${names[index % names.length]} ${String(index + 1).padStart(4, "0")}`, status: "draft", titleVersion: 1, createdAt: new Date(initial.getTime() + index * 60_000), updatedAt: new Date(initial.getTime() + index * 60_000) }));
  await database.prisma.listing.createMany({ data: listingRows });
  // Four interleaved draft stages, retaining legacy title-only listings. The
  // newest first page contains the same mixture as the entire fixture.
  const states = listingRows.flatMap((listing, index) => {
    const stage = index % 4; if (stage === 0) return [];
    // The cohort index is independent of stage, so each rich-draft stage
    // includes physical and digital products and both shop destinations.
    const cohort = Math.floor(index / 4), product = catalogue[cohort % catalogue.length];
    return [{ listingId: listing.id, workspaceId: workspace.id, version: 1, productId: product.productId, shopId: stage >= 2 ? shopIds[cohort % shopIds.length] : null, channel: stage >= 2 ? "etsy" : null, market: "GB", currency: "GBP", description: stage >= 2 ? (`A carefully prepared ${subjects[index % subjects.length]} print for nursery and living spaces. Select the exact paper and frame option. The listing is a local draft awaiting its destination-specific gallery. `).repeat(5) : "", tags: stage >= 2 ? ["wall print", "nursery art", "botanical", "gift"] : [], variants: stage === 3 ? product.variants : [], actorId: actor.id, actorName: "Listing baseline merchant", createdAt: listing.createdAt, updatedAt: listing.updatedAt }];
  });
  await database.prisma.listingEditorState.createMany({ data: states });
  assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), 1000);
  return { actor, workspace, email, password, description: { listingCount: 1000, products: 20, variants: 40, approvedPriceVersions: 40, shops: 2, stages: { legacyTitleOnly: 250, productLinked: 250, destinationAndCopy: 250, offeredVariantsAndApprovedPrices: 250 }, physicalAndDigitalMixedInEveryLinkedStage: true, bothShopsMixedInEveryDestinationStage: true, allAwaitDestinationMedia: true } };
}
