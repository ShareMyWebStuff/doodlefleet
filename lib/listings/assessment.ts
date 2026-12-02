import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { checkLimits, PricingCalculationError, type PricingCurrency } from "@/lib/pricing/calculations";
import { WorkspaceAccessError, type WorkspaceRole } from "@/lib/workspaces/access";
import { loadListingSourcesInTransaction, listingPriceKey, type ListingAssessmentInput, type ListingMediaSource, type ListingPriceSource, type ListingSourceBatch, type ListingVariantSelection } from "@/lib/listings/sources";
export type { ListingAssessmentInput, ListingVariantSelection, ListingSourceBatch } from "@/lib/listings/sources";
export { materializeListingSelectionsInTransaction, loadListingSourcesInTransaction } from "@/lib/listings/sources";

export type ListingMissingInput = { tab: "details" | "variants" | "media"; code: string; message: string; variantId?: string };
export type ListingApprovedPrice = { id: string; profileId: string; version: number; effectiveAt: string; currency: string; itemPriceMinor: number; discountMinor: number; netPriceMinor: number; exceptionApproved: boolean };
export type ListingSalePrice = { currency: string; itemPriceMinor: number; discountMinor: number; netPriceMinor: number | null; overridden: boolean; valid: boolean };
export type ListingVariantAssessment = ListingVariantSelection & {
  id: string; sku: string; size: string | null; frame: string | null; finish: string | null; status: string;
  sourcePrice: ListingApprovedPrice | null; currentPrice: ListingApprovedPrice | null; salePrice: ListingSalePrice | null;
  checks: { complete: boolean; sourceCurrent: boolean; withinLimits: boolean; sourceExceptionApplied: boolean; failures: string[] };
};
export type ListingGalleryItem = { id: string; kind: string; altText: string; position: number; checksum: string; width: number; height: number; url: string };
export type ListingAssessment = {
  product: { id: string; name: string; type: string; artworkId: string | null } | null;
  shop: { id: string; name: string; channel: string | null } | null;
  variants: ListingVariantAssessment[];
  media: { selectedVersionId: string | null; eligible: boolean; packId: string | null; version: number | null; heroId: string | null; items: ListingGalleryItem[]; options: { id: string; packId: string; number: number; createdAt: string }[] };
  missing: ListingMissingInput[]; complete: boolean;
};

function publicPrice(price: ListingPriceSource | undefined): ListingApprovedPrice | null {
  if (!price) return null;
  const { inputs } = price.snapshot;
  if (inputs.itemPriceMinor === null || inputs.discountMinor === null) throw new WorkspaceAccessError(503, "An approved price is missing its retained selling figures.");
  return { id: price.id, profileId: price.profileId, version: price.number, effectiveAt: price.effectiveAt.toISOString(), currency: inputs.currency, itemPriceMinor: inputs.itemPriceMinor, discountMinor: inputs.discountMinor, netPriceMinor: inputs.itemPriceMinor - inputs.discountMinor, exceptionApproved: Boolean(price.exceptionReason?.trim()) };
}
function mediaMatches(input: ListingAssessmentInput, selected: ListingMediaSource | undefined, currentShopChannel: string | null | undefined) {
  return Boolean(selected && input.shopId && input.channel && currentShopChannel === input.channel && selected.listingId === input.listingId && selected.shopId === input.shopId && selected.channel === input.channel && selected.manifest.listing.id === input.listingId && selected.manifest.destination.shopId === input.shopId && selected.manifest.destination.channel === input.channel);
}

// Assessment is intentionally a pure projection over saved inputs and scoped
// sources. It never writes a source product/price or calls a marketplace client.
export function assessListingFromSources(input: ListingAssessmentInput, sources: ListingSourceBatch, at: Date, role: WorkspaceRole = "owner"): ListingAssessment {
  if (sources.workspaceId !== input.workspaceId) throw new WorkspaceAccessError(403, "Listing sources belong to another workspace.");
  const missing: ListingMissingInput[] = [];
  const add = (tab: ListingMissingInput["tab"], code: string, message: string, variantId?: string) => missing.push({ tab, code, message, ...(variantId ? { variantId } : {}) });
  const product = input.productId ? sources.products.get(input.productId) : undefined;
  const shop = input.shopId ? sources.shops.get(input.shopId) : undefined;
  if (!input.title.trim()) add("details", "title_missing", "Add a listing title.");
  if (!product) add("details", "product_missing", "Link a product to bring in its offered variants and source title.");
  if (!shop) add("details", "shop_missing", "Choose a shop in this workspace.");
  if (!input.channel) add("details", "channel_missing", "Choose the listing's sales channel.");
  else if (shop && shop.channel !== input.channel) add("details", "shop_channel_mismatch", "The selected channel does not match this shop's saved channel setup.");
  if (!input.description.trim()) add("details", "description_missing", "Add the listing description. The product has no source description.");
  if (!input.tags.length) add("details", "tags_missing", "Add listing tags. The product has no source tags.");

  const catalogue = product ? sources.variants.get(product.id) ?? [] : [];
  const variants: ListingVariantAssessment[] = [];
  for (const variant of catalogue) {
    const selection = input.variants.find((entry) => entry.variantId === variant.id);
    const enabled = selection?.enabled ?? false;
    if (role === "reviewer" && !enabled) continue;
    const selected = selection?.pricingVersionId ? sources.prices.get(selection.pricingVersionId) : undefined;
    const current = sources.currentPrices.get(listingPriceKey(variant.id, input.market));
    const compatible = Boolean(selected && selected.variantId === variant.id && selected.productId === product?.id && selected.market === input.market && selected.snapshot.inputs.currency === input.currency && selected.effectiveAt <= at);
    const currentCompatible = Boolean(current && current.snapshot.inputs.currency === input.currency && current.effectiveAt <= at);
    const sourceCurrent = Boolean(compatible && currentCompatible && selected?.id === current?.id);
    const failures: string[] = [];
    let withinLimits = false, sourceExceptionApplied = false;
    let salePrice: ListingSalePrice | null = null;
    if (enabled) {
      if (variant.status === "archived") { failures.push("This variant is retired. Choose an offered variant."); add("variants", "variant_retired", `${variant.sku}: the selected variant is retired.`, variant.id); }
      if (!compatible || !selected) { failures.push("Select an approved price effective for this exact SKU, market and currency."); add("variants", "price_missing", `${variant.sku}: an approved ${input.currency} price for ${input.market} is missing or ineligible.`, variant.id); }
      else {
        if (!sourceCurrent) { failures.push("A newer approved price is now effective. Select the current source price."); add("variants", "price_source_outdated", `${variant.sku}: refresh the selected approved price; its retained version is no longer current.`, variant.id); }
        const amount = selection?.priceOverrideMinor ?? selected.snapshot.inputs.itemPriceMinor!;
        const discount = selected.snapshot.inputs.discountMinor!;
        const explicitOverride = selection?.priceOverrideMinor !== null && selection?.priceOverrideMinor !== undefined;
        const unchanged = !explicitOverride || amount === selected.snapshot.inputs.itemPriceMinor;
        try {
          const limits = checkLimits({ ...selected.snapshot.inputs, itemPriceMinor: amount, currency: input.currency as PricingCurrency }, { sku: variant.sku });
          sourceExceptionApplied = unchanged && Boolean(selected.exceptionReason?.trim()) && limits.breaches.length > 0;
          withinLimits = limits.complete && limits.withinLimits;
          const permitted = withinLimits || sourceExceptionApplied;
          if (!permitted) {
            const reason = limits.breaches.length ? limits.breaches.map((breach) => breach.message).join(" ") : "Complete the approved pricing inputs.";
            failures.push(reason + " This changed listing proposal needs its own exact pricing exception; it cannot inherit the source approval.");
            add("variants", "price_exception_required", `${variant.sku}: ${reason} Record and approve this exact pricing proposal through Pricing and margins before treating it as ready.`, variant.id);
          }
          salePrice = { currency: input.currency, itemPriceMinor: amount, discountMinor: discount, netPriceMinor: amount - discount, overridden: explicitOverride, valid: permitted && sourceCurrent && variant.status !== "archived" };
        } catch (error) {
          if (!(error instanceof PricingCalculationError)) throw error;
          failures.push(error.message); add("variants", "price_override_invalid", `${variant.sku}: ${error.message}`, variant.id);
          salePrice = { currency: input.currency, itemPriceMinor: amount, discountMinor: discount, netPriceMinor: null, overridden: explicitOverride, valid: false };
        }
      }
    }
    variants.push({ variantId: variant.id, id: variant.id, sku: variant.sku, size: variant.size, frame: variant.frame, finish: variant.finish, status: variant.status, enabled, pricingVersionId: role === "reviewer" ? null : selection?.pricingVersionId ?? null, priceOverrideMinor: role === "reviewer" ? null : selection?.priceOverrideMinor ?? null, sourcePrice: role !== "reviewer" && compatible ? publicPrice(selected) : null, currentPrice: role !== "reviewer" && currentCompatible ? publicPrice(current) : null, salePrice, checks: { complete: failures.length === 0 && enabled, sourceCurrent, withinLimits: role === "reviewer" ? failures.length === 0 : withinLimits, sourceExceptionApplied: role !== "reviewer" && sourceExceptionApplied, failures: role === "reviewer" && failures.length ? ["This variant needs current approved pricing or a pricing review."] : failures } });
  }
  if (!variants.some((variant) => variant.enabled)) add("variants", "variants_missing", "Choose at least one of the product's offered variants.");
  for (const selection of input.variants) if (selection.enabled && !catalogue.some((variant) => variant.id === selection.variantId)) add("variants", "variant_missing", "A selected variant no longer belongs to this workspace product. Replace it.", selection.variantId);

  const selectedMedia = input.mediaPackVersionId ? sources.media.get(input.mediaPackVersionId) : undefined;
  const eligible = mediaMatches(input, selectedMedia, shop?.channel);
  if (!eligible) add("media", input.mediaPackVersionId ? "media_destination_mismatch" : "media_missing", input.mediaPackVersionId ? "The selected approved gallery is not eligible for this listing, shop and channel. Select or approve a pack for the new destination." : "Select an approved media pack for this exact listing, shop and channel.");
  const options = sources.mediaOptions.filter((option) => shop?.channel === input.channel && option.listingId === input.listingId && option.shopId === input.shopId && option.channel === input.channel);
  if (eligible && selectedMedia && !options.some((option) => option.id === selectedMedia.id)) options.unshift(selectedMedia);
  const mediaItems = eligible && selectedMedia ? [...selectedMedia.manifest.items].sort((left, right) => Number(right.id === selectedMedia.manifest.heroId) - Number(left.id === selectedMedia.manifest.heroId) || left.position - right.position || left.id.localeCompare(right.id)).map((item, position): ListingGalleryItem => ({ id: item.id, kind: item.kind, altText: item.altText, position, checksum: item.source.checksum, width: item.source.width, height: item.source.height, url: `/api/workspaces/${input.workspaceId}/listing-library/${input.listingId}/media/items/${item.id}/file?${new URLSearchParams({ versionId: selectedMedia.id, checksum: item.source.checksum })}` })) : [];
  return { product: product ? { id: product.id, name: product.name, type: product.type, artworkId: role === "reviewer" ? null : product.sourceArtworkId } : null, shop: shop ? { ...shop } : null, variants, media: { selectedVersionId: input.mediaPackVersionId, eligible, packId: eligible && selectedMedia ? selectedMedia.packId : null, version: eligible && selectedMedia ? selectedMedia.number : null, heroId: eligible && selectedMedia ? selectedMedia.manifest.heroId : null, items: mediaItems, options: role === "reviewer" ? [] : options.map((option) => ({ id: option.id, packId: option.packId, number: option.number, createdAt: option.createdAt.toISOString() })) }, missing: role === "reviewer" ? missing.map((item) => item.code.startsWith("price_") ? { ...item, code: "pricing_review_required", message: "An offered variant needs current approved pricing or a pricing review." } : item) : missing, complete: missing.length === 0 };
}

export async function assessListingInTransaction(tx: Prisma.TransactionClient, input: ListingAssessmentInput, at: Date, role: WorkspaceRole = "owner", batch?: ListingSourceBatch): Promise<ListingAssessment> {
  return assessListingFromSources(input, batch ?? await loadListingSourcesInTransaction(tx, [input], at), at, role);
}

export async function selectedListingMediaItemInTransaction(tx: Prisma.TransactionClient, input: ListingAssessmentInput, itemId: string, at: Date) {
  const sources = await loadListingSourcesInTransaction(tx, [input], at), version = input.mediaPackVersionId ? sources.media.get(input.mediaPackVersionId) : undefined;
  if (!version || !mediaMatches(input, version, input.shopId ? sources.shops.get(input.shopId)?.channel : undefined)) throw new WorkspaceAccessError(404, "The gallery is not approved for this saved listing destination.");
  const item = version.manifest.items.find((entry) => entry.id === itemId);
  if (!item) throw new WorkspaceAccessError(404, "Image not found in the listing's exact approved gallery.");
  const stored = await tx.mediaPackRevisionItem.findFirst({ where: { workspaceId: input.workspaceId, revisionId: version.revisionId, itemId }, include: { scene: { include: { render: true, decision: true } }, asset: true } });
  const objectKey = stored?.scene?.render.outputKey ?? stored?.asset?.objectKey;
  const checksum = stored?.scene?.render.outputSha256 ?? stored?.asset?.sha256;
  const byteSize = stored?.scene?.render.outputByteSize ?? stored?.asset?.byteSize;
  const contentType = stored?.scene?.render.outputContentType ?? stored?.asset?.contentType;
  const matchingSource = item.source.kind === "scene" ? stored?.sceneRevisionId === item.source.sceneRevisionId : stored?.assetId === item.source.assetId;
  if (!stored || !matchingSource || !objectKey || checksum !== item.source.checksum || byteSize !== item.source.byteSize || contentType !== item.source.contentType || stored.scene && (stored.scene.render.status !== "completed" || stored.scene.decision?.decision !== "approved" || stored.scene.decision.outputChecksum !== checksum || stored.scene.decision.settingsHash !== stored.scene.settingsHash || stored.scene.render.outputWidth !== item.source.width || stored.scene.render.outputHeight !== item.source.height) || stored.asset && (stored.asset.status !== "completed" || stored.asset.width !== item.source.width || stored.asset.height !== item.source.height)) throw new WorkspaceAccessError(503, "The exact approved listing image could not be verified.");
  return { objectKey, checksum, contentType: item.source.contentType, byteSize: item.source.byteSize, filename: item.source.filename, packId: version.packId, versionId: version.id, version: version.number, itemId, manifestHash: version.manifestHash };
}
