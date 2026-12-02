import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { MediaPackManifest } from "@/lib/media-packs/service";
import type { PricingSnapshot } from "@/lib/pricing/policy";
import { mediaHash } from "@/lib/media-packs/policy";
import { pricingHash } from "@/lib/pricing/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";

export type ListingVariantSelection = { variantId: string; enabled: boolean; pricingVersionId: string | null; priceOverrideMinor: number | null };
export type ListingAssessmentInput = {
  workspaceId: string; listingId: string; title: string; description: string; tags: string[];
  productId: string | null; shopId: string | null; channel: string | null; market: string; currency: string;
  variants: ListingVariantSelection[]; mediaPackVersionId: string | null;
};
export type ListingProductSource = { id: string; name: string; type: string; sourceArtworkId: string };
export type ListingShopSource = { id: string; name: string; channel: string | null };
export type ListingVariantSource = { id: string; productId: string; sku: string; size: string | null; frame: string | null; finish: string | null; status: string };
export type ListingPriceSource = { id: string; number: number; profileId: string; variantId: string; productId: string; market: string; effectiveAt: Date; snapshot: PricingSnapshot; exceptionReason: string | null };
export type ListingMediaOptionSource = { id: string; packId: string; number: number; listingId: string; shopId: string; shopName: string; channel: string; createdAt: Date };
export type ListingMediaSource = ListingMediaOptionSource & { revisionId: string; manifestHash: string; manifest: MediaPackManifest };
export type ListingSourceBatch = {
  workspaceId: string; products: Map<string, ListingProductSource>; shops: Map<string, ListingShopSource>;
  variants: Map<string, ListingVariantSource[]>; currentPrices: Map<string, ListingPriceSource>;
  prices: Map<string, ListingPriceSource>; mediaOptions: ListingMediaOptionSource[]; media: Map<string, ListingMediaSource>;
};
export function listingPriceKey(variantId: string, market: string) { return `${variantId}:${market}`; }

// Batch source reads keep completeness filtering accurate beyond a preview's
// row limit without issuing a transaction/query for every legacy draft.
export async function loadListingSourcesInTransaction(tx: Prisma.TransactionClient, inputs: readonly ListingAssessmentInput[], at: Date): Promise<ListingSourceBatch> {
  const workspaceId = inputs[0]?.workspaceId ?? "";
  if (inputs.some((input) => input.workspaceId !== workspaceId)) throw new WorkspaceAccessError(400, "Load listing sources from one workspace at a time.");
  const result: ListingSourceBatch = { workspaceId, products: new Map(), shops: new Map(), variants: new Map(), currentPrices: new Map(), prices: new Map(), mediaOptions: [], media: new Map() };
  if (!inputs.length) return result;
  const productIds = [...new Set(inputs.flatMap((input) => input.productId ? [input.productId] : []))];
  const shopIds = [...new Set(inputs.flatMap((input) => input.shopId ? [input.shopId] : []))];
  if (productIds.length) {
    const products = await tx.product.findMany({ where: { workspaceId, id: { in: productIds } }, select: { id: true, name: true, type: true, sourceArtworkId: true } });
    for (const product of products) result.products.set(product.id, product);
    const variants = await tx.productVariant.findMany({ where: { workspaceId, productId: { in: productIds } }, select: { id: true, productId: true, sku: true, size: true, frame: true, finish: true, status: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    for (const variant of variants) { const list = result.variants.get(variant.productId) ?? []; list.push(variant); result.variants.set(variant.productId, list); }
    const markets = [...new Set(inputs.map((input) => input.market))];
    const profiles = await tx.pricingProfile.findMany({ where: { workspaceId, productId: { in: productIds }, market: { in: markets } }, select: { id: true, variantId: true, productId: true, market: true, versions: { where: { effectiveAt: { lte: at } }, orderBy: [{ effectiveAt: "desc" }, { number: "desc" }], take: 1, select: { id: true, number: true, effectiveAt: true, snapshot: true, snapshotHash: true, exceptionReason: true } } } });
    for (const profile of profiles) for (const version of profile.versions) {
      if (pricingHash(version.snapshot) !== version.snapshotHash) throw new WorkspaceAccessError(503, "An approved price failed its integrity check.");
      const price: ListingPriceSource = { id: version.id, number: version.number, profileId: profile.id, variantId: profile.variantId, productId: profile.productId, market: profile.market, effectiveAt: version.effectiveAt, snapshot: version.snapshot as unknown as PricingSnapshot, exceptionReason: version.exceptionReason };
      result.currentPrices.set(listingPriceKey(price.variantId, price.market), price); result.prices.set(price.id, price);
    }
  }
  if (shopIds.length) {
    const shops = await tx.shop.findMany({ where: { workspaceId, id: { in: shopIds } }, select: { id: true, name: true, configuration: { select: { channel: true } } } });
    for (const shop of shops) result.shops.set(shop.id, { id: shop.id, name: shop.name, channel: shop.configuration?.channel ?? "etsy" });
  }
  const priceIds = [...new Set(inputs.flatMap((input) => input.variants.flatMap((variant) => variant.pricingVersionId && !result.prices.has(variant.pricingVersionId) ? [variant.pricingVersionId] : [])))];
  if (priceIds.length) {
    const versions = await tx.pricingVersion.findMany({ where: { workspaceId, id: { in: priceIds } }, include: { profile: { select: { variantId: true, productId: true, market: true } } } });
    for (const version of versions) {
      if (pricingHash(version.snapshot) !== version.snapshotHash) throw new WorkspaceAccessError(503, "A retained approved price failed its integrity check.");
      result.prices.set(version.id, { id: version.id, number: version.number, profileId: version.profileId, variantId: version.profile.variantId, productId: version.profile.productId, market: version.profile.market, effectiveAt: version.effectiveAt, snapshot: version.snapshot as unknown as PricingSnapshot, exceptionReason: version.exceptionReason });
    }
  }
  const listingIds = [...new Set(inputs.map((input) => input.listingId))];
  const packs = await tx.mediaPack.findMany({ where: { workspaceId, listingId: { in: listingIds } }, select: { id: true, listingId: true, shopId: true, channel: true, shop: { select: { name: true } }, versions: { orderBy: { number: "desc" }, take: 30, select: { id: true, number: true, createdAt: true } } } });
  for (const pack of packs) for (const version of pack.versions) result.mediaOptions.push({ id: version.id, packId: pack.id, number: version.number, listingId: pack.listingId, shopId: pack.shopId, shopName: pack.shop.name, channel: pack.channel, createdAt: version.createdAt });
  const mediaIds = [...new Set(inputs.flatMap((input) => input.mediaPackVersionId ? [input.mediaPackVersionId] : []))];
  if (mediaIds.length) {
    const versions = await tx.mediaPackVersion.findMany({ where: { workspaceId, id: { in: mediaIds } }, include: { pack: { select: { listingId: true, shopId: true, channel: true, shop: { select: { name: true } } } } } });
    for (const version of versions) {
      if (mediaHash(version.manifest) !== version.manifestHash) throw new WorkspaceAccessError(503, "An approved media pack failed its integrity check.");
      result.media.set(version.id, { id: version.id, packId: version.packId, number: version.number, revisionId: version.revisionId, manifestHash: version.manifestHash, manifest: version.manifest as unknown as MediaPackManifest, listingId: version.pack.listingId, shopId: version.pack.shopId, shopName: version.pack.shop.name, channel: version.pack.channel, createdAt: version.createdAt });
    }
  }
  return result;
}

export async function materializeListingSelectionsInTransaction(tx: Prisma.TransactionClient, workspaceId: string, productId: string | null, market: string, currency: string, input?: readonly ListingVariantSelection[], at = new Date()): Promise<ListingVariantSelection[]> {
  if (!productId) { if (input?.length) throw new WorkspaceAccessError(400, "Choose a product before selecting its variants."); return []; }
  const state: ListingAssessmentInput = { workspaceId, listingId: "", title: "", description: "", tags: [], productId, shopId: null, channel: null, market, currency, variants: [...(input ?? [])], mediaPackVersionId: null };
  const sources = await loadListingSourcesInTransaction(tx, [state], at);
  if (!sources.products.has(productId)) throw new WorkspaceAccessError(400, "Choose a product in this workspace.");
  const variants = sources.variants.get(productId) ?? [], seen = new Set<string>();
  for (const selection of input ?? []) {
    if (seen.has(selection.variantId) || !variants.some((variant) => variant.id === selection.variantId)) throw new WorkspaceAccessError(400, "Choose each variant once from this workspace product.");
    seen.add(selection.variantId);
    if (selection.pricingVersionId) { const price = sources.prices.get(selection.pricingVersionId); if (!price || price.variantId !== selection.variantId || price.productId !== productId) throw new WorkspaceAccessError(400, "Choose an approved price for the exact workspace variant."); }
  }
  return variants.filter((variant) => variant.status !== "archived" || seen.has(variant.id)).map((variant) => {
    const selected = input?.find((item) => item.variantId === variant.id), current = sources.currentPrices.get(listingPriceKey(variant.id, market));
    return { variantId: variant.id, enabled: selected?.enabled ?? (input === undefined && variant.status !== "archived"), pricingVersionId: selected?.pricingVersionId ?? (current?.snapshot.inputs.currency === currency ? current.id : null), priceOverrideMinor: selected?.priceOverrideMinor ?? null };
  });
}
