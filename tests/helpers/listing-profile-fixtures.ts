import { randomUUID } from "node:crypto";
import { createListingLibraryService } from "../../lib/listings/service";
import type { ListingEditorDetail } from "../../lib/listings/policy";
import type { SceneFixtureContext } from "./scene-fixtures";
import { readyListingEditorCatalogue } from "./listing-editor-fixtures";

export function listingProfileSaveFields(detail: ListingEditorDetail, changes: Record<string, unknown> = {}) {
  return {
    expectedVersion: detail.editor.version, expectedTitleVersion: detail.listing.titleVersion,
    requestKey: randomUUID(), productId: detail.editor.productId, shopId: detail.editor.shopId,
    channel: detail.editor.channel, market: detail.editor.market, currency: detail.editor.currency,
    description: detail.editor.description, tags: detail.editor.tags, variants: detail.editor.variants,
    mediaPackVersionId: detail.editor.mediaPackVersionId, ...changes,
  };
}

/** Genuine PP024 rich listing with exact approved media/prices, not fabricated FKs. */
export async function readyListingProfileDraft(context: SceneFixtureContext, shopId: string) {
  const catalogue = await readyListingEditorCatalogue(context);
  const product = await catalogue.products.renameProduct(context.actor, context.workspaceId, catalogue.product.product.id, { name: "Kingfisher botanical wall print" });
  const library = createListingLibraryService({ database: context.database, storage: context.store.storage, now: context.now });
  let draft = await library.create(context.actor, context.workspaceId, {
    title: "Kingfisher original listing title", productId: product.product.id, shopId,
    channel: "etsy", market: "GB", currency: "GBP", requestKey: randomUUID(),
  });
  const pack = await catalogue.approvedPack(draft.listing.id, shopId);
  draft = await library.save(context.actor, context.workspaceId, draft.listing.id, listingProfileSaveFields(draft, {
    description: "Kingfisher wording written specifically for this saved draft.",
    tags: ["Kingfisher", "original listing tag"], mediaPackVersionId: pack.versions[0].id,
    variants: draft.editor.variants.map((variant) => ({ ...variant, priceOverrideMinor: variant.variantId === product.variants.find((item) => item.sku === "TREX-A4-UNFRAMED")?.id ? 2200 : null })),
  }));
  const sibling = await library.create(context.actor, context.workspaceId, {
    title: "Separate Kingfisher listing", productId: product.product.id, shopId,
    description: "Sibling copy must stay independent.", tags: ["sibling"], requestKey: randomUUID(),
  });
  return { ...catalogue, product, library, draft, sibling, pack };
}
