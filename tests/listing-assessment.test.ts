import assert from "node:assert/strict";
import test from "node:test";
import { assessListingFromSources } from "../lib/listings/assessment";
import { listingPriceKey, type ListingAssessmentInput, type ListingMediaSource, type ListingPriceSource, type ListingSourceBatch } from "../lib/listings/sources";
import type { PricingSnapshot } from "../lib/pricing/policy";

const now = new Date("2026-12-02T12:00:00.000Z");
function fixture() {
  const input: ListingAssessmentInput = { workspaceId: "workspace", listingId: "legacy-t-rex", title: "Legacy T-Rex title", description: "A nursery wall print.", tags: ["nursery", "t-rex"], productId: "product", shopId: "shop-a", channel: "etsy", market: "GB", currency: "GBP", variants: [{ variantId: "variant", enabled: true, pricingVersionId: "price-v1", priceOverrideMinor: null }], mediaPackVersionId: "media-v1" };
  const snapshot: PricingSnapshot = {
    profileId: "profile", revision: 1, market: "GB", variant: { id: "variant", productId: "product", sku: "T-REX-A4", title: "T-Rex product", type: "physical", size: "A4", frame: "Unframed", finish: "Matt" },
    inputs: { currency: "GBP", itemPriceMinor: 2000, discountMinor: 200, buyerDeliveryMinor: 300, productionCostMinor: 700, shippingCostMinor: 400, transactionFeeBps: 0, paymentFeeBps: 0, paymentFixedMinor: 0, listingFeeMinor: 100, otherCostMinor: 0, minNetItemPriceMinor: 1700, maxDiscountBps: 1000, targetContributionMinor: 900, feeBasis: "net_item" },
    source: { kind: "assumption", capturedAt: now.toISOString(), mappingId: null, optionId: null, supplierName: "PRIVATE SUPPLIER", optionName: "PRIVATE OPTION", provenance: { reference: "PRIVATE COST" }, recordedCosts: { currency: "GBP", productionCostMinor: 700, shippingCostMinor: 400 }, reference: "PRIVATE COST ASSUMPTION" },
    calculation: {} as PricingSnapshot["calculation"], effectiveFrom: null, exceptionRequestedReason: null, assumptionReference: "PRIVATE FEES",
  };
  const price: ListingPriceSource = { id: "price-v1", number: 1, profileId: "profile", variantId: "variant", productId: "product", market: "GB", effectiveAt: new Date("2026-12-01T10:00:00Z"), snapshot, exceptionReason: null };
  const media: ListingMediaSource = { id: "media-v1", packId: "pack", number: 1, listingId: input.listingId, shopId: "shop-a", shopName: "CosyHousePrints", channel: "etsy", createdAt: now, revisionId: "media-revision", manifestHash: "b".repeat(64), manifest: { listing: { id: input.listingId, title: input.title }, destination: { shopId: "shop-a", shopName: "CosyHousePrints", channel: "etsy" }, heroId: "hero", requirements: { framed: false, personalised: false, requireSizeGuide: false, requireContentsGuide: false, requireFrameGuide: false }, heroReview: null, items: [{ id: "other", kind: "detail", altText: "Print detail", position: 0, source: { kind: "asset", assetId: "detail", checksum: "c".repeat(64), filename: "detail.png", contentType: "image/png", byteSize: 100, width: 100, height: 100, label: "Detail" } }, { id: "hero", kind: "scene", altText: "T-Rex nursery print in a room", position: 1, source: { kind: "scene", sceneRevisionId: "scene", checksum: "a".repeat(64), filename: "scene.png", contentType: "image/png", byteSize: 100, width: 100, height: 100, label: "Room scene" } }] } };
  const batch: ListingSourceBatch = { workspaceId: "workspace", products: new Map([["product", { id: "product", name: "T-Rex source product", type: "physical", sourceArtworkId: "private-master" }]]), shops: new Map([["shop-a", { id: "shop-a", name: "CosyHousePrints", channel: "etsy" }], ["shop-b", { id: "shop-b", name: "Second shop", channel: "etsy" }]]), variants: new Map([["product", [{ id: "variant", productId: "product", sku: "T-REX-A4", size: "A4", frame: "Unframed", finish: "Matt", status: "active" }]]]), currentPrices: new Map([[listingPriceKey("variant", "GB"), price]]), prices: new Map([[price.id, price]]), mediaOptions: [media], media: new Map([[media.id, media]]) };
  return { input, batch, price, media };
}

test("PP024 legacy title-only drafts stay valid records with precise missing editor inputs", () => {
  const { input, batch } = fixture();
  Object.assign(input, { productId: null, shopId: null, channel: null, description: "", tags: [], variants: [], mediaPackVersionId: null });
  const result = assessListingFromSources(input, batch, now);
  assert.equal(input.listingId, "legacy-t-rex"); assert.equal(input.title, "Legacy T-Rex title"); assert.equal(result.complete, false);
  assert.deepEqual(new Set(result.missing.map((item) => item.tab)), new Set(["details", "variants", "media"]));
  assert.ok(result.missing.some((item) => item.code === "product_missing"));
});

test("PP024 saved item override changes buyer price without mutating approved source inputs or another draft", () => {
  const { input, batch, price } = fixture(); const retained = JSON.stringify(price);
  input.variants[0].priceOverrideMinor = 2200;
  const changed = assessListingFromSources(input, batch, now);
  assert.equal(changed.complete, true); assert.equal(changed.variants[0].salePrice?.itemPriceMinor, 2200); assert.equal(changed.variants[0].salePrice?.netPriceMinor, 2000); assert.equal(changed.variants[0].salePrice?.overridden, true);
  assert.equal(JSON.stringify(price), retained);
  const other = assessListingFromSources({ ...input, variants: [{ ...input.variants[0], priceOverrideMinor: null }] }, batch, now);
  assert.equal(other.variants[0].salePrice?.netPriceMinor, 1800);
  assert.equal(changed.product?.name, "T-Rex source product"); assert.equal(input.title, "Legacy T-Rex title");
});

test("PP024 assesses exact source discount-cap and floor boundaries and keeps a failed override incomplete", () => {
  const { input, batch, price } = fixture();
  input.variants[0].priceOverrideMinor = 1999;
  let result = assessListingFromSources(input, batch, now);
  assert.equal(result.complete, false); assert.equal(result.variants[0].salePrice?.valid, false); assert.match(result.variants[0].checks.failures.join(" "), /discount/u); assert.ok(result.missing.some((item) => item.code === "price_exception_required"));
  price.snapshot.inputs.discountMinor = 0; price.snapshot.inputs.minNetItemPriceMinor = 2500; price.snapshot.inputs.itemPriceMinor = 3000;
  input.variants[0].priceOverrideMinor = 2500;
  assert.equal(assessListingFromSources(input, batch, now).variants[0].salePrice?.valid, true);
  input.variants[0].priceOverrideMinor = 2499;
  result = assessListingFromSources(input, batch, now); assert.match(result.variants[0].checks.failures.join(" "), /floor/u); assert.equal(result.complete, false);
});

test("PP024 exact source exceptions remain valid but a changed listing proposal never inherits them", () => {
  const { input, batch, price } = fixture(); price.snapshot.inputs.minNetItemPriceMinor = 1900; price.exceptionReason = "Merchant explicitly approved this exact source version.";
  let result = assessListingFromSources(input, batch, now);
  assert.equal(result.complete, true); assert.equal(result.variants[0].checks.withinLimits, false); assert.equal(result.variants[0].checks.sourceExceptionApplied, true);
  input.variants[0].priceOverrideMinor = 2000;
  assert.equal(assessListingFromSources(input, batch, now).complete, true);
  assert.equal(assessListingFromSources(input, batch, now).variants[0].salePrice?.overridden, true);
  input.variants[0].priceOverrideMinor = 2001;
  result = assessListingFromSources(input, batch, now); assert.equal(result.complete, false); assert.equal(result.variants[0].checks.sourceExceptionApplied, false);
});

test("PP024 invalid gross price below the retained discount is incomplete and never previews negative money", () => {
  const { input, batch } = fixture(); input.variants[0].priceOverrideMinor = 100;
  const result = assessListingFromSources(input, batch, now);
  assert.equal(result.complete, false); assert.equal(result.variants[0].salePrice?.netPriceMinor, null); assert.ok(result.missing.some((item) => item.code === "price_override_invalid"));
});

test("PP024 destination changes suppress the old gallery and version URLs bind the exact approved bytes", () => {
  const { input, batch } = fixture();
  const original = assessListingFromSources(input, batch, now);
  assert.deepEqual(original.media.items.map((item) => item.id), ["hero", "other"]);
  assert.match(original.media.items[0].url, /versionId=media-v1/u); assert.match(original.media.items[0].url, new RegExp("checksum=" + "a".repeat(64), "u"));
  input.shopId = "shop-b";
  const result = assessListingFromSources(input, batch, now);
  assert.equal(result.media.eligible, false); assert.deepEqual(result.media.items, []); assert.deepEqual(result.media.options, []); assert.equal(result.media.heroId, null); assert.ok(result.missing.some((item) => item.code === "media_destination_mismatch"));
});

test("PP024 newer effective pricing marks the retained version stale without silently replacing its saved figures", () => {
  const { input, batch, price } = fixture(); const next = { ...price, id: "price-v2", number: 2, effectiveAt: now, snapshot: { ...price.snapshot, inputs: { ...price.snapshot.inputs, itemPriceMinor: 2400 } } };
  batch.currentPrices.set(listingPriceKey("variant", "GB"), next); batch.prices.set(next.id, next);
  const result = assessListingFromSources(input, batch, now);
  assert.equal(result.complete, false); assert.equal(result.variants[0].sourcePrice?.version, 1); assert.equal(result.variants[0].currentPrice?.version, 2); assert.equal(result.variants[0].salePrice?.itemPriceMinor, 2000); assert.equal(result.variants[0].salePrice?.valid, false); assert.ok(result.missing.some((item) => item.code === "price_source_outdated"));
});

test("PP024 changing a shop's saved channel suppresses an old destination gallery and source choices", () => {
  const { input, batch } = fixture();
  batch.shops.get("shop-a")!.channel = "shopify";
  const result = assessListingFromSources(input, batch, now);
  assert.equal(result.media.eligible, false); assert.deepEqual(result.media.items, []); assert.deepEqual(result.media.options, []);
  assert.ok(result.missing.some((item) => item.code === "shop_channel_mismatch"));
  assert.ok(result.missing.some((item) => item.code === "media_destination_mismatch"));
});

test("PP024 current currency changes do not fall back to an older same-currency approval", () => {
  const { input, batch, price } = fixture();
  batch.currentPrices.set(listingPriceKey("variant", "GB"), { ...price, id: "price-usd", number: 2, effectiveAt: now, snapshot: { ...price.snapshot, inputs: { ...price.snapshot.inputs, currency: "USD" } } });
  const result = assessListingFromSources(input, batch, now); assert.equal(result.complete, false); assert.equal(result.variants[0].currentPrice, null); assert.equal(result.variants[0].salePrice?.valid, false);
});

test("PP024 Reviewer receives only enabled buyer-facing variants and no private pricing/artwork or exception metadata", () => {
  const { input, batch, price } = fixture(); input.variants[0].priceOverrideMinor = 1999; price.exceptionReason = "PRIVATE EXCEPTION";
  batch.variants.get("product")!.push({ id: "unselected", productId: "product", sku: "PRIVATE-UNSELECTED", size: "A3", frame: "Oak", finish: "Matt", status: "active" });
  const result = assessListingFromSources(input, batch, now, "reviewer"); const serialized = JSON.stringify(result);
  assert.equal(result.variants.length, 1); assert.equal(result.product?.artworkId, null); assert.equal(result.variants[0].sourcePrice, null); assert.equal(result.variants[0].currentPrice, null); assert.equal(result.variants[0].pricingVersionId, null); assert.equal(result.variants[0].priceOverrideMinor, null); assert.deepEqual(result.media.options, []);
  assert.equal(result.variants[0].salePrice?.itemPriceMinor, 1999); assert.ok(result.missing.some((item) => item.code === "pricing_review_required"));
  for (const value of ["productionCostMinor", "shippingCostMinor", "minNetItemPriceMinor", "PRIVATE", "private-master", "price-v1", "profile"]) assert.ok(!serialized.includes(value), value);
});

test("PP024 source batches cannot cross workspace boundaries", () => {
  const { input, batch } = fixture(); assert.throws(() => assessListingFromSources({ ...input, workspaceId: "another" }, batch, now), /another workspace/u);
});
