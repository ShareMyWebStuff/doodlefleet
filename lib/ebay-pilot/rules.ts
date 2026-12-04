// Official sources checked 4 December 2026. These describe provider
// capabilities; fixture category metadata is a separate, labelled source.
export const EBAY_PILOT_RULES_VERSION = "ebay-pilot-2026-12-04";
export const EBAY_PILOT_SOURCES = {
  publication: "https://developer.ebay.com/api-docs/sell/static/inventory/inventory-item-to-offer.html",
  requiredPublicationFields: "https://developer.ebay.com/api-docs/sell/static/inventory/publishing-offers.html",
  categoryMetadata: "https://developer.ebay.com/api-docs/sell/static/metadata/sell-categories.html",
  paidOrders: "https://developer.ebay.com/develop/api/sell/fulfillment_api/order/getOrders",
  shipments: "https://developer.ebay.com/api-docs/sell/static/orders/handling-unfulfilled-lineitems.html",
  confirmedFulfillment: "https://developer.ebay.com/api-docs/sell/static/orders/managing-fulfillments.html",
  modernCancellation: "https://developer.ebay.com/develop/guides/sell/order-management-guide#managing-cancellations-with-cancellation-api",
  cancellationApi: "https://developer.ebay.com/develop/api/sell/sell_cancellation",
  legacyCancellation: "https://developer.ebay.com/devzone/post-order/post-order_v2_cancellation__post.html",
  title: "https://developer.ebay.com/devzone/xml/docs/reference/ebay/AddItem.html",
  finances: "https://developer.ebay.com/develop/api/sell/finances_api/transaction/getTransactions",
  images: "https://developer.ebay.com/api-docs/sell/static/inventory/managing-image-media.html",
  picturePolicy: "https://www.ebay.co.uk/help/policies/listing-policies/picture-policy?id=4370",
} as const;
export const EBAY_PILOT_CAPABILITY_NOTES = [
  "Publishing an Inventory API offer requires inventory, an offer, a location and the applicable payment, fulfilment and return business policies.",
  "Category requirements and variation eligibility come from the selected marketplace's current taxonomy metadata. Fixture metadata is not a verified live category rule.",
  "Seller-side order retrieval is read-only. The fixture paid-order operation simulates a test purchase; it is not a real checkout or proof of a permitted live purchase route.",
  "Payment, production or label creation is not dispatch evidence. Exact affected lines, shipped time, carrier and tracking must be confirmed before a channel shipment update.",
  "Current documentation describes modern GraphQL cancellation and legacy Post-Order cancellation. A refund alone is not evidence that an order was cancelled.",
  "The legacy cancellation reference limits cancellation to an entire eligible order and explicitly says the method is unsupported in Sandbox, despite mentioning a buyer sandbox use case. UK/EU calls can require Digital Signatures. No sandbox/live cancellation adapter is implemented here.",
  "A fixture rehearsal cannot establish live availability. Sandbox and live account permissions, provider compatibility, controlled buyer route and spend authority remain separate prerequisites.",
  "Live financial retrieval needs the applicable sell.finances scope. Current Finances documentation excludes Team Access and requires Digital Signatures for EU/UK calls; recorded notes alone do not establish these capabilities.",
] as const;

export type EbayPilotCategoryMetadata = {
  origin: "fixture" | "sandbox" | "live"; marketplaceId: string; categoryId: string;
  version: string; source: string; checkedAt: string;
  aspects: { name: string; required: boolean; variationAllowed: boolean; values?: string[] }[];
};
export type EbayPilotListingCandidate = {
  title: string; description: string; categoryId: string; aspects: Record<string, string[]>;
  variants: { variantId: string; quantity: number; aspects: Record<string, string[]> }[];
  imageIds: string[]; fulfillmentPolicyId: string; paymentPolicyId: string; returnPolicyId: string; inventoryLocationKey: string;
};
export type EbayPilotListingIssue = { field: string; message: string; nextAction: string };
export function fixtureEbayCategoryMetadata(categoryId = "fixture-wall-art", marketplaceId = "EBAY_GB"): EbayPilotCategoryMetadata {
  return { origin: "fixture", marketplaceId, categoryId, version: "pp058-fixture-wall-art-v1", source: "Fixture metadata: synthetic wall-art category, not verified live eBay taxonomy.", checkedAt: "2026-12-04T00:00:00.000Z", aspects: [{ name: "Type", required: true, variationAllowed: false, values: ["Art Print"] }, { name: "Size", required: false, variationAllowed: true }, { name: "Frame", required: false, variationAllowed: true }] };
}
/** Validate the exact submitted proposal against its pinned metadata. This
 * does not fetch external URLs or treat a fixture category as a live rule. */
export function validateEbayPilotListing(proposal: EbayPilotListingCandidate, metadata: EbayPilotCategoryMetadata | null) {
  const blocking: EbayPilotListingIssue[] = [], advisory: EbayPilotListingIssue[] = [];
  const issue = (field: string, message: string, nextAction: string) => blocking.push({ field, message, nextAction });
  if (!proposal.title.trim() || [...proposal.title].length > 80) issue("title", "The listing title must contain 1 to 80 characters.", "Edit the eBay proposal title and re-open its exact preview.");
  if (!proposal.description.trim()) issue("description", "The proposed description is missing.", "Describe this exact product before asking the owner to authorise a test.");
  if (!proposal.categoryId.trim()) issue("categoryId", "Choose a marketplace category.", "Select the intended category and retrieve its applicable item-specific metadata.");
  if (!metadata || metadata.categoryId !== proposal.categoryId) issue("categoryId", "Applicable category metadata has not been verified for this exact proposal.", "Use verified metadata for this category, or an explicitly labelled fixture category for a rehearsal.");
  if (metadata?.origin === "fixture") advisory.push({ field: "categoryId", message: "Item-specific and variation requirements come from labelled fixture metadata; they establish no live category readiness.", nextAction: "Verify the real marketplace category and taxonomy before a sandbox or live pilot." });
  if (!proposal.variants.length) issue("variants", "Select at least one approved source variant.", "Choose an exact approved catalogue SKU.");
  if (new Set(proposal.variants.map(variant => variant.variantId)).size !== proposal.variants.length) issue("variants", "A source variant is selected more than once.", "Include each exact variant once.");
  for (const variant of proposal.variants) {
    if (!Number.isSafeInteger(variant.quantity) || variant.quantity < 1) issue(`variants.${variant.variantId}.quantity`, "Listing quantity must be a positive whole number.", "Correct the quantity in the saved eBay proposal.");
  }
  for (const aspect of metadata?.aspects ?? []) {
    const common = proposal.aspects[aspect.name] ?? [];
    for (const variant of proposal.variants) {
      const own = variant.aspects[aspect.name] ?? [], values = own.length ? own : common;
      if (aspect.required && !values.some(value => value.trim())) issue(`aspects.${aspect.name}`, `The selected category requires ${aspect.name} for every offered variant.`, `Record ${aspect.name} for the listing or each selected SKU.`);
      if (aspect.values && values.some(value => !aspect.values!.includes(value))) issue(`aspects.${aspect.name}`, `An entered ${aspect.name} value is outside the selected metadata's allowed values.`, `Use an allowed ${aspect.name} value from the pinned category metadata.`);
    }
    const varying = new Set(proposal.variants.map(variant => JSON.stringify([...(variant.aspects[aspect.name]?.length ? variant.aspects[aspect.name] : common)].sort()))).size > 1;
    if (varying && !aspect.variationAllowed) issue(`variants.${aspect.name}`, `${aspect.name} cannot distinguish variations under the selected category metadata.`, "Use a permitted variation aspect or prepare separate listings.");
  }
  if (!proposal.imageIds.length) issue("imageIds", "Choose approved listing media.", "Select an exact approved image from the source sign-off.");
  if (proposal.imageIds.length > 24) issue("imageIds", "The listing exceeds eBay's 24-image gallery limit.", "Select at most 24 approved source images for this exact proposal.");
  for (const [field, label] of [["fulfillmentPolicyId", "fulfilment"], ["paymentPolicyId", "payment"], ["returnPolicyId", "return"]] as const) if (!proposal[field].trim()) issue(field, `The eBay ${label} business policy reference is missing.`, `Select the intended seller account's ${label} policy.`);
  if (!proposal.inventoryLocationKey.trim()) issue("inventoryLocationKey", "The eBay inventory location is missing.", "Select the intended seller account's inventory location.");
  return { rulesVersion: EBAY_PILOT_RULES_VERSION, metadata: metadata ? { origin: metadata.origin, version: metadata.version, source: metadata.source, marketplaceId: metadata.marketplaceId, categoryId: metadata.categoryId } : null, blocking, advisory };
}
