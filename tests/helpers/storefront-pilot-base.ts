import { createEbayPilotFixtureBase } from "./ebay-pilot-base";
import { extendStorefrontPilotCatalogue } from "./storefront-pilot-catalogue";
import { createStorefrontBuyerFixture } from "./storefront-pilot-shop";

/** Genuine verified accounts and catalogue, plus a loopback-owned buyer shop.
 * Its recorded URLs are the actual loopback fixture, never a claimed live domain. */
export async function createStorefrontPilotFixtureBase(options: { baseURL?: string; migrateThrough?: string } = {}) {
  const nativeFetch = globalThis.fetch, base = await createEbayPilotFixtureBase(options);
  let buyer: Awaited<ReturnType<typeof createStorefrontBuyerFixture>> | undefined;
  try {
    const catalogue = await extendStorefrontPilotCatalogue(base.context, base.shop.id, base.catalogue);
    base.setTime("2026-12-04T13:00:00.000Z");
    const image = catalogue.approved.currentApproval!.snapshot.media.items[0], file = await catalogue.publication.downloadHistoryMedia(base.owner, base.workspaceId, catalogue.draft.listing.id, catalogue.approved.currentApproval!.approvalId, image.id);
    buyer = await createStorefrontBuyerFixture({ now: base.now, deliveryMinor: 300, variants: [{ id: "gid://shopify/ProductVariant/590001", sku: catalogue.a4.sku, size: "A4", priceMinor: catalogue.priceVersion.snapshot.inputs.itemPriceMinor! }, { id: "gid://shopify/ProductVariant/590003", sku: catalogue.a3.sku, size: "A3", priceMinor: catalogue.a3Price.snapshot.inputs.itemPriceMinor! }], image: { bytes: file.bytes, contentType: file.contentType, alt: image.altText } });
    const shop = buyer;
    const transport: typeof fetch = async (input, init) => { const request = new Request(input, init), url = new URL(request.url); if (url.origin !== `https://${shop.shopDomain}` || url.pathname !== "/admin/api/2026-10/graphql.json" || request.method !== "POST") throw new Error("Only the exact isolated Shopify read endpoint is supported."); return nativeFetch(shop.origin + url.pathname, { method: "POST", headers: request.headers, body: await request.text(), redirect: "error", signal: request.signal }); };
    return { ...base, catalogue, buyer: shop, nativeFetch, transport, canonical: shop.origin, async close() { await shop.close(); await base.close(); } };
  } catch (error) { await buyer?.close(); await base.close(); throw error; }
}
export type StorefrontPilotFixtureBase = Awaited<ReturnType<typeof createStorefrontPilotFixtureBase>>;
