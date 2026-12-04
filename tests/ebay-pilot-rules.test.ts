import assert from "node:assert/strict";
import test from "node:test";
import { fixtureEbayCategoryMetadata, validateEbayPilotListing, type EbayPilotListingCandidate } from "../lib/ebay-pilot/rules";
const proposal = (): EbayPilotListingCandidate => ({ title: "Kingfisher botanical art print", description: "The exact approved unframed print.", categoryId: "fixture-wall-art", aspects: {}, variants: [{ variantId: "approved-a4", quantity: 2, aspects: { Size: ["A4"], Frame: ["Unframed"] } }], imageIds: ["approved-hero"], fulfillmentPolicyId: "fixture-fulfilment", paymentPolicyId: "fixture-payment", returnPolicyId: "fixture-returns", inventoryLocationKey: "fixture-uk-location" });
test("PP058 missing required eBay item-specific names its exact field and correction clears only that blocker", () => {
  const candidate = proposal(), before = validateEbayPilotListing(candidate, fixtureEbayCategoryMetadata()); assert.ok(before.blocking.some(issue => issue.field === "aspects.Type")); assert.ok(before.advisory.some(issue => /fixture/iu.test(issue.message)));
  candidate.aspects.Type = ["Art Print"]; const after = validateEbayPilotListing(candidate, fixtureEbayCategoryMetadata()); assert.deepEqual(after.blocking, []); assert.equal(after.metadata?.origin, "fixture"); assert.match(after.metadata?.source ?? "", /not verified live/iu);
});
test("PP058 proposal boundaries reject overlong titles, fractional quantities and missing policy or image references", () => {
  const candidate = proposal(); candidate.aspects.Type = ["Art Print"]; candidate.title = "x".repeat(80); assert.deepEqual(validateEbayPilotListing(candidate, fixtureEbayCategoryMetadata()).blocking, []);
  candidate.title += "x"; candidate.variants[0].quantity = 0.5; candidate.imageIds = []; candidate.paymentPolicyId = ""; const fields = validateEbayPilotListing(candidate, fixtureEbayCategoryMetadata()).blocking.map(issue => issue.field);
  for (const field of ["title", "variants.approved-a4.quantity", "imageIds", "paymentPolicyId"]) assert.ok(fields.includes(field));
});
test("PP058 category metadata stays bound to its category and disallowed variation aspects cannot silently expand the offer", () => {
  const candidate = proposal(); candidate.aspects.Type = ["Art Print"]; candidate.variants.push({ variantId: "approved-a3", quantity: 1, aspects: { Type: ["Poster"] } }); const metadata = fixtureEbayCategoryMetadata(); metadata.aspects[0].values = ["Art Print", "Poster"];
  assert.ok(validateEbayPilotListing(candidate, metadata).blocking.some(issue => issue.field === "variants.Type")); assert.ok(validateEbayPilotListing(candidate, { ...metadata, categoryId: "another-category" }).blocking.some(issue => issue.field === "categoryId"));
});
test("PP058 the general image gallery accepts 24 references and identifies a 25th", () => {
  const candidate = proposal(); candidate.aspects.Type = ["Art Print"]; candidate.imageIds = Array.from({ length: 24 }, (_, index) => `approved-image-${index}`);
  assert.ok(!validateEbayPilotListing(candidate, fixtureEbayCategoryMetadata()).blocking.some(issue => issue.field === "imageIds"));
  candidate.imageIds.push("approved-image-25"); assert.ok(validateEbayPilotListing(candidate, fixtureEbayCategoryMetadata()).blocking.some(issue => issue.field === "imageIds"));
});
