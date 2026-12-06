import "server-only";
import { DIGITAL_CHANNEL_RULES, validateDigitalManifest } from "@/lib/listing-publication/digital-rules";
import type { DigitalPackManifest } from "@/lib/digital-file-packs/policy";
import type { ListingEditorDetail } from "@/lib/listings/policy";

export type PublicationRuleSettings = {
  taxonomyId: string; categoryName: string; whoMade: string; whenMade: string; isSupply: boolean | null;
  categoryAttributes: string; categoryAttributesReviewed: boolean; categoryAttributesReference: string;
  quantity: number | null; shippingProfileId: string; readinessStateId: string; returnPolicyId: string; returnPolicyExemption: string;
  imagePolicyBasis: string; imagePolicyReference: string;
};
export type PublicationRuleSource = { id: string; title: string; url: string | null };
export type PublicationIssue = {
  code: string; field: string; severity: "blocking" | "advisory"; origin: "channel" | "seller_convention" | "seo";
  message: string; fix: string; tab: "details" | "variants" | "media" | "shop"; focus: string; href: string;
  source: PublicationRuleSource;
};
export type PublicationRuleSet = {
  id: string; version: string; channel: string; checkedAt: string;
  sources: PublicationRuleSource[]; limitations: string[]; conventions: string[];
};
export type PublicationValidation = { ruleSet: PublicationRuleSet; blocking: PublicationIssue[]; advisories: PublicationIssue[] };

export const PUBLICATION_RULE_VERSION = "2026-12-02.1";
export const PUBLICATION_RULE_SOURCES: PublicationRuleSource[] = [
  { id: "etsy-create", title: "Etsy Help: How to Create a Listing", url: "https://help.etsy.com/hc/en-us/articles/115015628707-How-to-Create-a-Listing" },
  { id: "etsy-tags", title: "Etsy Help: How to Use Tags to Get Found in Search", url: "https://help.etsy.com/hc/en-us/articles/360000336307-How-to-Use-Tags-to-Get-Found-in-Search" },
  { id: "etsy-attributes", title: "Etsy Help: How to Use Attributes When Listing an Item", url: "https://help.etsy.com/hc/en-us/articles/115014502508-How-to-Use-Attributes-When-Listing-an-Item" },
  { id: "etsy-images", title: "Etsy Help: Requirements and Best Practices for Images", url: "https://help.etsy.com/hc/en-us/articles/115015663347-Requirements-and-Best-Practices-for-Images-in-Your-Etsy-Shop" },
  { id: "etsy-image-policy", title: "Etsy Listing Image Requirements (updated 5 November 2026)", url: "https://www.etsy.com/legal/policy/listing-image-requirements/253962679005" },
  { id: "etsy-variations", title: "Etsy Help: How to Add Variations to Your Listings", url: "https://help.etsy.com/hc/en-us/articles/115015664047-How-to-Add-Variations-to-Your-Listings" },
  { id: "etsy-listings-api", title: "Etsy Open API: Listings Tutorial", url: "https://developers.etsy.com/documentation/tutorials/listings/" },
  { id: "etsy-api-reference", title: "Etsy Open API: createDraftListing and seller taxonomy properties", url: "https://developers.etsy.com/documentation/reference/#operation/createDraftListing" },
  { id: "etsy-third-variation", title: "Etsy Open API: Third Variation Tutorial", url: "https://developers.etsy.com/documentation/tutorials/third-variation/" },
  { id: "peppypress", title: "DoodleFleet local sign-off conventions", url: null },
];
export const ETSY_WHO_MADE = ["i_did", "collective", "someone_else"] as const;
export const ETSY_WHEN_MADE = ["made_to_order", "2020_2026", "2010_2019", "2007_2009", "before_2007", "2000_2006", "1990s", "1980s", "1970s", "1960s", "1950s", "1940s", "1930s", "1920s", "1910s", "1900s", "1800s", "1700s", "before_1700"] as const;
export const PUBLICATION_IMAGE_BASES = ["actual_photo", "authorised_pod_mockup", "digital_preview"] as const;

function source(id: string) { return id === DIGITAL_CHANNEL_RULES.source.id ? DIGITAL_CHANNEL_RULES.source : PUBLICATION_RULE_SOURCES.find((item) => item.id === id)!; }
function positiveChannelId(value: string) { return /^[1-9]\d{0,18}$/u.test(value) && BigInt(value) <= 9_223_372_036_854_775_807n; }
function ruleSet(channel: string, digital = false): PublicationRuleSet {
  return {
    id: channel === "etsy" ? "etsy-listing-review" : "unsupported-listing-review", version: digital ? `${PUBLICATION_RULE_VERSION}+digital-${DIGITAL_CHANNEL_RULES.version}` : PUBLICATION_RULE_VERSION,
    channel, checkedAt: digital ? DIGITAL_CHANNEL_RULES.checkedAt : "2026-12-02", sources: [...PUBLICATION_RULE_SOURCES.map((entry) => ({ ...entry })), ...(digital ? [{ ...DIGITAL_CHANNEL_RULES.source }] : [])],
    limitations: [
      "Review and sign-off are local; no marketplace request is made and no connection or publication is authorised.",
      "Category and shop-profile IDs are checked for positive int64 format only, not existence, ownership or current channel validity.",
      "Category-specific properties require current seller-taxonomy metadata from Etsy's authenticated API. This slice retains seller-recorded values and a review reference; it does not claim an independently verified taxonomy response.",
      "Image-policy basis and evidence are seller-reported. The validator does not classify photographs, establish stock-photo rights or verify the referenced evidence.",
      "Return-policy exemptions are seller-recorded; the sales market does not establish the shop's country or an exemption from Etsy's conditional return-policy requirement.",
      "Only Etsy has a verified local rule set here. Other channels remain blocked for sign-off.",
      digital ? "Digital file release is local: it does not upload files to Etsy or confirm availability or a buyer download. Only approved PNG/JPEG print outputs are selectable; other documented Etsy formats need a future source workflow." : "Instant-download file delivery is not modelled in this listing editor; an instant digital listing cannot be signed off as ready.",
      ...(digital ? [DIGITAL_CHANNEL_RULES.byteInterpretation] : []),
    ],
    conventions: [
      "Require a linked workspace product, compatible selected shop and approved local media/pricing sources.",
      "Require a named category and seller-recorded category attribute check and reference.",
      "Require seller-recorded image-policy basis and evidence for the exact gallery reviewed.",
      "Require a positive approved effective retail price for local sign-off.",
      "Require the selected physical shop's recorded delivery destinations and processing estimate.",
    ],
  };
}

/** Pure validation of the same saved effective listing used by PP-024's preview. */
export function validateListingForPublication(input: {
  detail: ListingEditorDetail; settings: PublicationRuleSettings;
  shopDelivery: { destinations: string | null; processingEstimate: string | null };
  digitalFiles?: DigitalPackManifest | null;
}): PublicationValidation {
  const { detail, settings, shopDelivery } = input, { listing, editor, assessment, access } = detail;
  const channel = editor.channel ?? "unassigned", blocking: PublicationIssue[] = [], advisories: PublicationIssue[] = [];
  const base = `/workspaces/${access.id}/listings/${listing.id}`;
  function add(code: string, field: string, message: string, fix: string, focus: string, tab: PublicationIssue["tab"] = "details", sourceId = "etsy-create", origin: PublicationIssue["origin"] = "channel", severity: PublicationIssue["severity"] = "blocking") {
    const href = tab === "shop" && editor.shopId
      ? `/workspaces/${access.id}/shops/${editor.shopId}/setup?${new URLSearchParams({ focus })}#shop-delivery`
      : `${base}?${new URLSearchParams({ tab: tab === "shop" ? "details" : tab, focus })}#${focus}`;
    const issue: PublicationIssue = { code, field, severity, origin, message, fix, focus, tab, href, source: source(sourceId) };
    (severity === "blocking" ? blocking : advisories).push(issue);
  }
  if (channel !== "etsy") {
    add("channel_rules_unavailable", "channel", "A verified local publication rule set is not available for this channel.", "Choose an Etsy destination, or keep this draft incomplete until a rule set for its channel is supported.", "listing-channel", "details", "peppypress", "seller_convention");
    return { ruleSet: ruleSet(channel, assessment.product?.type === "digital"), blocking, advisories };
  }

  // Local source approval and channel constraints are identified separately.
  for (const missing of assessment.missing) {
    if (missing.code === "tags_missing") continue; // Etsy tags are optional; SEO guidance below is advisory.
    const focus = missing.tab === "media" ? "listing-media" : missing.tab === "variants" ? missing.variantId ? missing.code === "variant_retired" ? `listing-offer-${missing.variantId}` : missing.code === "variant_missing" ? "listing-variants" : ["price_exception_required", "price_override_invalid"].includes(missing.code) ? `listing-price-${missing.variantId}` : `listing-approved-price-${missing.variantId}` : "listing-variants" : missing.code === "product_missing" ? "listing-product" : missing.code === "shop_missing" ? "listing-shop" : missing.code.includes("channel") ? "listing-channel" : missing.code === "title_missing" ? "listing-title" : "listing-description";
    const field = missing.variantId ? `variants.${missing.variantId}` : missing.tab === "media" ? "media" : missing.code.replace(/_missing$/u, "");
    const channelRequired = missing.code === "title_missing" || missing.code === "description_missing";
    add(`pp_listing_${missing.code}`, field, missing.message, missing.message, focus, missing.tab, channelRequired ? "etsy-listings-api" : "peppypress", channelRequired ? "channel" : "seller_convention");
  }
  if ([...listing.title].length > 140) add("etsy_title_length", "title", "The saved title exceeds Etsy's 140-character limit.", "Shorten the listing title to 140 characters or fewer and save it.", "listing-title");
  if (/[^\p{L}\p{Nd}\p{P}\p{Sm}\p{Zs}™©®]/u.test(listing.title)) add("etsy_title_characters", "title", "The saved title contains characters outside Etsy's supported title character set.", "Use letters, decimal digits, punctuation, mathematical symbols, spaces, or the trademark/copyright/registered symbols. Remove emoji and line breaks.", "listing-title", "details", "etsy-api-reference");
  if (["%", ":", "&", "+"].some((character) => listing.title.split(character).length > 2)) add("etsy_title_punctuation", "title", "Etsy permits %, :, & and + only once each in a title.", "Remove repeated occurrences of each restricted character and save the title.", "listing-title", "details", "etsy-api-reference");
  if (editor.tags.length > 13) add("etsy_tag_count", "tags", "Etsy permits at most 13 tags on a listing.", "Remove tags until the saved list contains at most 13.", "listing-tags", "details", "etsy-tags");
  for (const [index, tag] of editor.tags.entries()) {
    if ([...tag].length > 20) add("etsy_tag_length", `tags.${index}`, `Tag ${index + 1} exceeds Etsy's 20-character limit.`, `Shorten tag ${index + 1} to 20 characters or fewer.`, "listing-tags", "details", "etsy-tags");
    if (/[^\p{L}\p{Nd}\p{Zs}\-'™©®]/u.test(tag) || /^[-']/u.test(tag)) add("etsy_tag_characters", `tags.${index}`, `Tag ${index + 1} contains unsupported characters or starts with an apostrophe or hyphen.`, "Use letters, decimal digits, spaces, trademark/copyright/registered symbols, or apostrophes and hyphens within a tag.", "listing-tags", "details", "etsy-api-reference");
  }
  if (!positiveChannelId(settings.taxonomyId)) add("etsy_taxonomy_id", "taxonomyId", "A positive numeric Etsy category ID is required.", "Record the category ID selected on Etsy. This checks its format only; confirm the category and attributes on Etsy.", "publication-taxonomy-id", "details", "etsy-api-reference");
  if (!settings.categoryName.trim()) add("pp_category_name", "categoryName", "The selected category needs a name or path for this review.", "Record the category name or path beside its ID.", "publication-category-name", "details", "peppypress", "seller_convention");
  if (!ETSY_WHO_MADE.includes(settings.whoMade as typeof ETSY_WHO_MADE[number])) add("etsy_who_made", "whoMade", "The required 'Who made it?' attribute is missing or invalid.", "Choose who made the item using the saved channel attributes form.", "publication-who-made", "details", "etsy-api-reference");
  if (!ETSY_WHEN_MADE.includes(settings.whenMade as typeof ETSY_WHEN_MADE[number])) add("etsy_when_made", "whenMade", "The required 'When was it made?' attribute is missing or invalid.", "Choose the accurate production era or made-to-order value.", "publication-when-made", "details", "etsy-api-reference");
  if (typeof settings.isSupply !== "boolean") add("etsy_is_supply", "isSupply", "Record whether the item is a craft supply or a finished product.", "Choose yes or no for the required supply attribute; a known No is valid.", "publication-is-supply", "details", "etsy-api-reference");
  if (!settings.categoryAttributesReviewed || !settings.categoryAttributes.trim() || !settings.categoryAttributesReference.trim()) add("pp_category_evidence", "categoryAttributes", "The category-specific attribute check and its evidence are incomplete.", "Record the applicable attribute values (or why none are required), the check reference and your confirmation. These are seller-recorded findings.", "publication-category-attributes", "details", "peppypress", "seller_convention");
  if (!Number.isSafeInteger(settings.quantity) || settings.quantity === null || settings.quantity <= 0) add("etsy_quantity", "quantity", "A positive whole-number listing quantity is required.", "Enter the available quantity and save the channel settings.", "publication-quantity", "details", "etsy-api-reference");

  const variants = assessment.variants.filter((variant) => variant.enabled);
  for (const variant of variants) {
    if (variant.salePrice && (!Number.isSafeInteger(variant.salePrice.netPriceMinor) || variant.salePrice.netPriceMinor === null || variant.salePrice.netPriceMinor <= 0)) add("pp_positive_price", `variants.${variant.id}.price`, `${variant.sku}: local sign-off requires a positive effective retail price.`, "Set an eligible approved price or a permitted listing override, then save.", `listing-price-${variant.id}`, "variants", "peppypress", "seller_convention");
  }
  if (variants.length > 400) add("etsy_variant_combinations", "variants", "The selected variants exceed Etsy's 400 combinations with distinct SKUs, prices or quantities.", "Reduce the offered variant combinations or use separate listings.", "listing-variants", "variants", "etsy-variations");
  if (assessment.media.items.length > 20) add("etsy_media_count", "media", "The gallery exceeds Etsy's current 20-photo limit.", "Approve a media pack with at most 20 images and select it for this destination.", "listing-media", "media");
  if (!assessment.media.items.length && !assessment.missing.some((missing) => missing.tab === "media")) add("etsy_media_required", "media", "At least one listing image is required before an Etsy listing can be active.", "Select an eligible approved gallery with a hero image.", "listing-media", "media", "etsy-listings-api");
  const digital = assessment.product?.type === "digital";
  if (digital && variants.length > 1) add("etsy_digital_variants", "variants", "Etsy does not support variations on digital listings.", "Select a single digital variant or use separate listings for distinct downloads.", "listing-variants", "variants", "etsy-variations");
  if (digital) {
    const issues = input.digitalFiles ? validateDigitalManifest(input.digitalFiles).issues : [{ code: "files_required", field: "files", message: "This digital listing has no released file pack for its selected destination.", fix: "Choose approved print files, review the buyer-facing manifest and release a valid pack." }];
    for (const issue of issues) blocking.push({ code: `etsy_digital_${issue.code}`, field: `digitalFiles.${issue.field}`, severity: "blocking", origin: "channel", message: issue.message, fix: issue.fix, tab: "details", focus: "digital-file-pack-editor", href: `${base}/digital-files#digital-file-pack-editor`, source: { ...DIGITAL_CHANNEL_RULES.source } });
  }
  if (!digital && assessment.product) {
    if (!positiveChannelId(settings.shippingProfileId)) add("etsy_shipping_profile", "shippingProfileId", "A positive numeric Etsy shipping-profile reference is required for a physical listing.", "Record the shipping profile selected for this exact shop. Its reference alone does not prove channel validity.", "publication-shipping-profile", "details", "etsy-listings-api");
    if (!positiveChannelId(settings.readinessStateId)) add("etsy_readiness_state", "readinessStateId", "A positive numeric Etsy processing-profile reference is required for a physical listing.", "Record the shop's processing profile (readiness state) and save the channel settings.", "publication-readiness-state", "details", "etsy-listings-api");
    if (settings.returnPolicyId && !positiveChannelId(settings.returnPolicyId)) add("etsy_return_policy_id", "returnPolicyId", "The recorded Etsy return-policy ID must be a positive numeric reference.", "Correct the policy reference, or clear it and record the applicable exemption evidence separately.", "publication-return-policy", "details", "etsy-api-reference");
    if (!positiveChannelId(settings.returnPolicyId) && !settings.returnPolicyExemption.trim()) add("pp_return_policy_evidence", "returnPolicyId", "Record this shop's return policy or the evidence for an applicable exemption.", "Etsy requires a return-policy ID for active physical listings except EU-based shops. Record the policy ID, or a checked exemption reference; the sales market alone does not establish shop location.", "publication-return-policy", "details", "etsy-api-reference", "seller_convention");
    if (!shopDelivery.destinations?.trim()) add("pp_shop_delivery", "shop.delivery.destinations", "This shop has no saved delivery destinations or profile details.", "The workspace owner must save this shop's delivery destinations/profile in Shop setup.", "destinations", "shop", "peppypress", "seller_convention");
    if (!shopDelivery.processingEstimate?.trim()) add("pp_shop_processing", "shop.delivery.processingEstimate", "This shop has no saved processing estimate.", "The workspace owner must save the selected shop's processing estimate in Shop setup.", "processingEstimate", "shop", "peppypress", "seller_convention");
  }
  const imageBasisValid = digital ? settings.imagePolicyBasis === "digital_preview" : ["actual_photo", "authorised_pod_mockup"].includes(settings.imagePolicyBasis);
  if (!imageBasisValid || !settings.imagePolicyReference.trim()) add("pp_image_policy_evidence", "imagePolicyBasis", "Record the image-policy basis and evidence for the reviewed gallery.", digital ? "Identify the visual preview of the actual digital content and record a reference." : "Identify an actual product photo, or an authorised stock-photo mockup for an eligible print-on-demand product, and record the supporting reference.", "publication-image-policy-basis", "details", "etsy-image-policy", "seller_convention");

  if (editor.tags.length < 13) add("seo_tags", "tags", "More relevant tags may help buyers find this listing; using all 13 is advice, not a publication requirement.", "Consider additional accurate search phrases without repeating the same ideas.", "listing-tags", "details", "etsy-tags", "seo", "advisory");
  if (listing.title.trim().split(/\s+/u).filter(Boolean).length >= 15) add("seo_title_words", "title", "Etsy recommends considering a clear title with fewer than 15 words.", "Review clarity and repetition. This suggestion does not block sign-off.", "listing-title", "details", "etsy-create", "seo", "advisory");
  if (assessment.media.items.some((item) => item.width < 2000 || item.height < 2000)) add("seo_media_size", "media", "Some images are below Etsy's recommended 2000-pixel width or height.", "Consider larger listing images for buyer clarity; this recommendation does not block sign-off.", "listing-media", "media", "etsy-images", "seo", "advisory");
  add("seller_recorded_metadata", "categoryAttributesReference", "Category properties, profile references and image-policy evidence are seller-recorded, not verified live with Etsy.", "Before actual publication, verify current category-specific requirements, profile validity and the evidence on Etsy. Local sign-off does not publish.", "publication-category-attributes", "details", "etsy-api-reference", "seller_convention", "advisory");
  return { ruleSet: ruleSet(channel, assessment.product?.type === "digital"), blocking, advisories };
}
