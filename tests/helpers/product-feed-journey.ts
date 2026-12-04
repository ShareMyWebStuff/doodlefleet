import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { FeedDeliveryRecord, FeedPreview, ProductFeedDetail } from "../../lib/product-feeds/policy";
import { PRODUCT_FEED_FIXTURE_DOMAIN, type ProductFeedFixture } from "./product-feed-fixtures";
import { productFeedRoute } from "./product-feed-http";

export { createProductFeedFixture } from "./product-feed-fixtures";
export const feedDeliveryRoute = productFeedRoute + "/deliveries/[deliveryId]";
export async function drainProductFeedWorker(fixture: ProductFeedFixture) {
  for (let delivery = 0; delivery < 30; delivery++) if (!(await fixture.worker.runOnce()).claimed) return;
  throw new Error("The bounded product-feed fixture queue did not settle.");
}
export async function prepareProductFeed(fixture: ProductFeedFixture, route: "manual" | "integration" = "integration") {
  const preview = await fixture.http.json<FeedPreview>(productFeedRoute + "/preview"), before = new Set((await fixture.state()).deliveries.map((delivery) => delivery.id));
  const body = { fingerprint: preview.fingerprint, route, ...(route === "integration" ? { providerKey: fixture.provider.provider.key } : {}), requestKey: randomUUID() };
  const detail = await fixture.http.json<ProductFeedDetail>(productFeedRoute + "/prepare", "POST", body);
  const delivery = detail.deliveries.find((item) => !before.has(item.id)) ?? detail.deliveries.find((item) => item.route === route); assert.ok(delivery);
  return { detail, delivery, body, preview };
}
export async function changeProductFeedImageReference(fixture: ProductFeedFixture, label: string) {
  fixture.tick(60_000); const signoff = fixture.approved.approved.currentApproval!;
  const hero = signoff.snapshot.media.items.find((item) => item.id === signoff.snapshot.media.heroId)!;
  const imageUrl = PRODUCT_FEED_FIXTURE_DOMAIN + "/images/" + label + "/" + hero.checksum + ".png";
  return fixture.bind(fixture.approved, { imageUrl, imageCheck: { status: "pass", reference: "Fixture owner rechecked the exact approved display image at its revised stable public URL.", checkedAt: fixture.now().toISOString(), finalUrl: imageUrl } });
}
export function parseProductFeedTsv(bytes: Uint8Array): Record<string, string>[] {
  const lines = Buffer.from(bytes).toString("utf8").replace(/^\uFEFF/u, "").trimEnd().split(/\r?\n/u), fields = lines.shift()!.split("\t");
  return lines.filter(Boolean).map((line) => Object.fromEntries(line.split("\t").map((value, index) => [fields[index], value])));
}
export async function productFeedDownload(fixture: ProductFeedFixture, delivery: FeedDeliveryRecord) {
  const response = await fixture.http.response(feedDeliveryRoute + "/download", "GET", undefined, fixture.owner, { deliveryId: delivery.id });
  assert.equal(response.status, 200); assert.match(response.headers.get("cache-control") ?? "", /no-store/iu); assert.match(response.headers.get("content-type") ?? "", /tab-separated-values/iu);
  return new Uint8Array(await response.arrayBuffer());
}

/** Normal authenticated application entry points; only the provider transport
 * and the already-existing approved-source infrastructure are fixtures. */
export async function executeProductFeedJourney(fixture: ProductFeedFixture) {
  let state = await fixture.state(); assert.equal(state.eligibility.status, "not_checked");
  state = await fixture.configure(); assert.equal(state.eligibility.status, "not_checked");
  state = await fixture.http.json<ProductFeedDetail>(productFeedRoute + "/checks", "POST", { kind: "checkout", status: "pass", reference: "Fixture first checkout observation redirects from the merchant page to Etsy.", checkedAt: fixture.now().toISOString(), url: PRODUCT_FEED_FIXTURE_DOMAIN + "/checkout", finalUrl: "https://www.etsy.com/listing/910001", notes: "Known ineligible checkout must remain distinct from the other requirements not checked yet.", requestKey: randomUUID() });
  assert.equal(state.eligibility.status, "ineligible"); assert.ok(state.eligibility.issues.some((issue) => issue.field === "checkout")); assert.ok(state.eligibility.issues.some((issue) => issue.code === "account_not_checked")); assert.ok(state.eligibility.issues.some((issue) => issue.code === "domain_not_checked"));
  state = await fixture.checks("https://www.etsy.com/listing/910001"); assert.equal(state.eligibility.status, "ineligible"); assert.ok(state.eligibility.issues.some((issue) => issue.field === "checkout"));
  const blocked = await fixture.http.response(productFeedRoute + "/prepare", "POST", { fingerprint: state.preview.fingerprint, route: "manual", requestKey: randomUUID() }); assert.ok([400, 409].includes(blocked.status));
  const organic = await fixture.calendarService.getEntry(fixture.operator, fixture.workspace.id, fixture.journey.pin.entry.id); assert.equal(organic.revision.isReady, true); assert.match(organic.revision.destination?.url ?? "", /^https:\/\/www\.etsy\.com\/listing\//u);
  state = await fixture.checks(); assert.equal(state.eligibility.status, "eligible");
  await fixture.bind(); assert.ok(fixture.unavailable); assert.ok(fixture.missingImage);
  await fixture.bind(fixture.unavailable);
  state = await fixture.bind(fixture.missingImage, { imageUrl: "", imageCheck: { status: "not_checked", reference: "Fixture display image still required.", checkedAt: fixture.now().toISOString(), finalUrl: "" } });
  const approvedItem = state.preview.items.find((item) => item.listingId === fixture.approved.draft.listing.id && item.variantId === fixture.approved.variant.id); assert.ok(approvedItem);
  const approvedId = approvedItem.id, unavailable = state.preview.items.find((item) => item.variantId === fixture.unavailable!.variant.id), missing = state.preview.items.find((item) => item.variantId === fixture.missingImage!.variant.id);
  assert.equal(state.preview.included, 1); assert.equal(unavailable?.outcome, "excluded"); assert.ok(unavailable.reasons.length); assert.equal(missing?.outcome, "correction"); assert.ok(missing.reasons.some((issue) => /image/iu.test(issue.field + issue.code)));
  const queued = await prepareProductFeed(fixture);
  assert.equal((await fixture.http.response(feedDeliveryRoute + "/download", "GET", undefined, fixture.owner, { deliveryId: queued.delivery.id })).status, 400, "An integration attempt cannot be sent again as a manual pack.");
  assert.equal(fixture.provider.deliveryCalls(), 0, "Preparing/downloading cannot contact the feed destination.");
  await drainProductFeedWorker(fixture); state = await fixture.state();
  const delivered = state.deliveries.find((item) => item.id === queued.delivery.id)!; assert.equal(delivered.status, "delivered"); assert.ok(state.configuration?.lastSuccessfulAt); const firstSuccessAt = state.configuration.lastSuccessfulAt;
  const input = fixture.provider.inputs.get(delivered.reference); assert.ok(input); assert.deepEqual(input.offerIds, [approvedId]); assert.equal(fixture.provider.deliveryCalls(), 1);
  const feedRows = parseProductFeedTsv(input.feed.bytes);
  assert.equal(feedRows.length, 1); assert.equal(feedRows[0].id, approvedId); assert.equal(feedRows[0].availability, "in_stock"); assert.ok(feedRows[0].title.includes("Kingfisher")); assert.ok(feedRows[0].link.startsWith(PRODUCT_FEED_FIXTURE_DOMAIN)); assert.ok(feedRows[0].image_link.startsWith(PRODUCT_FEED_FIXTURE_DOMAIN));
  assert.ok(!state.observations.some((observation) => observation.status === "approved"), "Receipt of a feed is not approval of its products.");
  fixture.tick(60_000);
  state = await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/health", "POST", { feedItemId: approvedId, kind: "item_approval", status: "disapproved", code: "fixture_image_requires_attention", reference: "Fixture Merchant Center report for this exact offer.", checkedAt: fixture.now().toISOString(), notes: "Review the public display image, then record the corrected item outcome.", requestKey: randomUUID() }, fixture.owner, { deliveryId: delivered.id });
  assert.ok(state.observations.some((observation) => observation.feedItemId === approvedId && observation.status === "disapproved" && observation.href.includes(fixture.approved.draft.listing.id)));
  await changeProductFeedImageReference(fixture, "failed-refresh"); const failed = await prepareProductFeed(fixture); fixture.provider.failNext("rejected"); await drainProductFeedWorker(fixture); state = await fixture.state();
  assert.equal(state.deliveries.find((item) => item.id === failed.delivery.id)?.status, "failed"); assert.equal(state.configuration?.lastSuccessfulAt, firstSuccessAt); assert.ok(state.observations.some((observation) => observation.status === "disapproved"));
  fixture.assertNoFeedExternalRequests();
  return { delivered, failed: state.deliveries.find((item) => item.id === failed.delivery.id)!, approvedId, firstSuccessAt, report: { provider: "fixture", destination: "google_merchant", ineligibleEtsyRedirectBlocked: true, organicPinStillReady: true, catalogueProducts: 3, onlyApprovedAvailableItemDelivered: true, missingImageIdentified: true, deliveryReceiptIsNotItemApproval: true, disapprovalPreserved: true, failedAttemptPreservesLastSuccess: true, liveProviderRequests: 0 } };
}
