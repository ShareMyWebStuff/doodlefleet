import assert from "node:assert/strict";
import test from "node:test";
import { publicationWritePlan } from "../lib/etsy-publishing/policy";
import type { ListingPublicationSnapshot } from "../lib/listing-publication/policy";
import { publicationFixtureSettings } from "./helpers/listing-publication-fixtures";

test("PP028 retains an approved A4 oak print's constant size and frame labels without inventing varying axes", () => {
  const snapshot: ListingPublicationSnapshot = {
    schemaVersion: 1,
    listing: { id: "fixture-listing", title: "Kingfisher framed print", titleVersion: 1, editorVersion: 1, description: "A4 Kingfisher print in light oak.", tags: ["Kingfisher"], product: { id: "fixture-product", name: "Kingfisher", type: "physical" } },
    destination: { shopId: "fixture-shop", shopName: "CosyHousePrints", channel: "etsy", market: "GB", currency: "GBP" },
    settings: { version: 1, content: { ...publicationFixtureSettings, categoryAttributes: "[]" } },
    delivery: { destinations: "GB", processingEstimate: "One to three days", revision: 1 },
    variants: [{ id: "fixture-variant", sku: "KINGFISHER-A4-OAK", size: "A4", frame: "Light oak", finish: "Matt", status: "active", pricingVersionId: "fixture-price", priceOverrideMinor: null, currency: "GBP", itemPriceMinor: 3000, discountMinor: 0, netPriceMinor: 3000, valid: true }],
    media: { packId: "fixture-pack", versionId: "fixture-pack-version", version: 1, heroId: "fixture-hero", items: [{ id: "fixture-hero", kind: "scene", altText: "Framed A4 Kingfisher", position: 0, checksum: "a".repeat(64), width: 2000, height: 2000 }] },
  };
  const plan = publicationWritePlan(snapshot); assert.deepEqual(plan.blockers, []);
  assert.deepEqual(plan.inventory.products[0].properties, [{ propertyId: "513", propertyName: "Size", values: ["A4"] }, { propertyId: "514", propertyName: "Frame / finish", values: ["Light oak / Matt"] }]);
  assert.deepEqual(plan.inventory.priceOnProperty, []); assert.deepEqual(plan.inventory.quantityOnProperty, []); assert.deepEqual(plan.inventory.skuOnProperty, []); assert.deepEqual(plan.inventory.readinessStateOnProperty, []);
  assert.equal(plan.inventory.products[0].offerings[0].quantity, 10);
});
