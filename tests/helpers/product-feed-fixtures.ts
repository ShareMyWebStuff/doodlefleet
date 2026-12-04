import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createContentCalendarService } from "../../lib/content-calendar/service";
import { createProductFeedService } from "../../lib/product-feeds/service";
import { createProductFeedWorker } from "../../lib/product-feeds/worker";
import type { ProductFeedDetail } from "../../lib/product-feeds/policy";
import { createContentCalendarFixture } from "./content-calendar-fixtures";
import { contentCalendarHttp } from "./content-calendar-http";
import { executeContentCalendarJourney } from "./content-calendar-journey";
import { setFixtureContentCalendarService } from "./content-calendar-runtime";
import { additionalProductFeedSource, setProductFeedSourceStock } from "./product-feed-catalogue";
import { productFeedHttp, productFeedRoute } from "./product-feed-http";
import { fixtureProductFeedProvider } from "./product-feed-provider";
import { setFixtureProductFeedService } from "./product-feed-runtime";

export const PRODUCT_FEED_FIXTURE_DOMAIN = "https://cosyhouseprints.example.com";
/** Exact approved catalogue sources plus separately recorded public landing and
 * display-image references. These URLs are never fetched by the fixture. */
export async function createProductFeedFixture(options: { baseURL?: string; migrateThrough?: string; catalogue?: boolean } = {}) {
  const fixture = await createContentCalendarFixture(options);
  try {
    assert.ok(fixture.retained); const retained = fixture.retained;
    const calendarService = createContentCalendarService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now }); setFixtureContentCalendarService(calendarService);
    const calendarFixture = { ...fixture, service: calendarService, http: contentCalendarHttp(fixture.baseURL, fixture.workspace.id, fixture.owner) }, journey = await executeContentCalendarJourney(calendarFixture);
    const unavailable = options.catalogue === false ? null : await additionalProductFeedSource(fixture, { name: "Unavailable Botanical print", sku: "BOTANICAL-FEED-A4" });
    const missingImage = options.catalogue === false ? null : await additionalProductFeedSource(fixture, { name: "Fern print needing a display image", sku: "FERN-FEED-A4" });
    if (unavailable) await setProductFeedSourceStock(fixture, unavailable, 0);
    const provider = fixtureProductFeedProvider({ workspaceId: fixture.workspace.id, now: fixture.now });
    const service = createProductFeedService({ database: fixture.database.prisma, providers: [provider.provider], now: fixture.now }); setFixtureProductFeedService(service);
    const http = productFeedHttp(fixture.baseURL, fixture.workspace.id, fixture.shopA.id, fixture.owner);
    const worker = createProductFeedWorker({ database: fixture.database.prisma, providers: [provider.provider], now: fixture.now, leaseMs: 10_000, retryDelayMs: 0 });
    const providerCallsAtFeedStart = fixture.publicationFixture?.remote.calls.length ?? 0;
    const approved = { product: retained.product, variant: retained.product.variants[0], draft: retained.draft, pack: retained.pack, approved: retained.approved };
    async function state(): Promise<ProductFeedDetail> { return service.get(fixture.owner, fixture.workspace.id, fixture.shopA.id, "google_merchant"); }
    return { ...fixture, retained, calendarService, calendarFixture, journey, provider, service, http, worker, approved, unavailable, missingImage, state,
      async configure() { return http.json<ProductFeedDetail>(productFeedRoute + "/configure", "POST", { accountId: "fixture-merchant-center-account", dataSourceId: "fixture-primary-product-source", domain: PRODUCT_FEED_FIXTURE_DOMAIN, market: "GB", language: "en", requestKey: randomUUID() }); },
      async checks(finalCheckoutUrl = PRODUCT_FEED_FIXTURE_DOMAIN + "/checkout") {
        fixture.tick(1001);
        for (const kind of ["account", "domain", "checkout"] as const) await http.json<ProductFeedDetail>(productFeedRoute + "/checks", "POST", { kind, status: "pass", reference: "Fixture owner observation of " + kind + "; not live Google verification.", checkedAt: fixture.now().toISOString(), url: kind === "checkout" ? PRODUCT_FEED_FIXTURE_DOMAIN + "/checkout" : PRODUCT_FEED_FIXTURE_DOMAIN, finalUrl: kind === "checkout" ? finalCheckoutUrl : PRODUCT_FEED_FIXTURE_DOMAIN, notes: "Isolated owner-reported fixture evidence only.", requestKey: randomUUID() });
        return state();
      },
      async bind(source = approved, changes: Record<string, unknown> = {}) {
        const signoff = source.approved.currentApproval; assert.ok(signoff); const hero = signoff.snapshot.media.items.find((item) => item.id === signoff.snapshot.media.heroId); assert.ok(hero);
        const productUrl = PRODUCT_FEED_FIXTURE_DOMAIN + "/products/" + source.variant.sku.toLowerCase(), imageUrl = PRODUCT_FEED_FIXTURE_DOMAIN + "/images/" + hero.checksum + ".png";
        return http.json<ProductFeedDetail>(productFeedRoute + "/items", "POST", { listingId: source.draft.listing.id, variantId: source.variant.id, approvalId: signoff.id, approvalFingerprint: signoff.fingerprint, heroChecksum: hero.checksum, productUrl, imageUrl, brand: "CosyHousePrints", gtin: "", mpn: "", identifierExists: false,
          productCheck: { status: "pass", reference: "Fixture owner verified this product page against the exact approved wording, variant and price.", checkedAt: fixture.now().toISOString(), finalUrl: productUrl },
          imageCheck: { status: "pass", reference: "Fixture owner verified this public display image against the exact approved hero checksum.", checkedAt: fixture.now().toISOString(), finalUrl: imageUrl }, requestKey: randomUUID(), ...changes });
      },
      assertNoFeedExternalRequests() { assert.equal(fixture.publicationFixture?.remote.calls.length ?? 0, providerCallsAtFeedStart); assert.equal(fixture.networkRequests(), 0); },
    };
  } catch (error) { await fixture.close(); throw error; }
}
export type ProductFeedFixture = Awaited<ReturnType<typeof createProductFeedFixture>>;
