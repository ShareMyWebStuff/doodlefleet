import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createPortfolioService } from "../../lib/portfolio/service";
import type { PortfolioDetail, PortfolioOptions, PublicPortfolioExample } from "../../lib/portfolio/workflow-policy";
import { portfolioCacheInvalidations, resetPortfolioCacheInvalidations } from "./portfolio-cache-runtime";
import { createPortfolioFixture, portfolioFileHash, PORTFOLIO_PRIVATE_MARKERS } from "./portfolio-fixtures";
import { portfolioHttp, portfolioRoute } from "./portfolio-http";
import { setFixturePortfolioService } from "./portfolio-runtime";

export const portfolioDetailRoute = portfolioRoute + "/[exampleId]";
export async function portfolioJourneyFixture(baseURL?: string) {
  const fixture = await createPortfolioFixture(baseURL);
  const service = createPortfolioService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now });
  setFixturePortfolioService(service); resetPortfolioCacheInvalidations();
  return { ...fixture, service, http: portfolioHttp(fixture.baseURL, fixture.workspace.id, fixture.operator) };
}
export type PortfolioJourneyFixture = Awaited<ReturnType<typeof portfolioJourneyFixture>>;
export function portfolioContent(fixture: PortfolioJourneyFixture, caption = "Kingfisher wall art shown in an approved light-oak room mockup.") {
  return { publicTitle: "Kingfisher print in a light-oak room", caption, altText: "Two Kingfisher art prints sit inside light-oak frames in a bright hallway.", service: "listings", channel: "etsy", claim: "example", source: { kind: "scene", id: fixture.sceneRevision.id }, changeSummary: `Private review context only: ${fixture.privateSource.privateNote}. Prepare the exact Kingfisher display image and public wording.` };
}
export async function grantPortfolioOperator(fixture: PortfolioJourneyFixture, canPublish = true) {
  return fixture.http.json<PortfolioOptions>(portfolioRoute + "/access", "POST", { userId: fixture.operator.id, expiresAt: "2026-12-20T12:00:00.000Z", canPublish, requestKey: randomUUID() }, fixture.owner);
}
export async function portfolioConsent(fixture: PortfolioJourneyFixture, detail: PortfolioDetail) {
  return fixture.http.json<PortfolioDetail>(portfolioDetailRoute + "/consent", "POST", { version: detail.version.number, fingerprint: detail.version.fingerprint, publicUseConfirmed: true, rightsReference: "PP061-MERCHANT-SIGNED-PUBLIC-USE-KINGFISHER", consentScope: "The merchant permits this exact display image, public title, caption and accessible description in DoodleFleet's public Etsy listing-preparation portfolio. The room photograph and overlay are licensed for that display. Do not share masters, print-ready files, buyer data or internal notes.", requestKey: randomUUID() }, fixture.owner, { exampleId: detail.example.id });
}
export async function approvePortfolio(fixture: PortfolioJourneyFixture, detail: PortfolioDetail) {
  return fixture.http.json<PortfolioDetail>(portfolioDetailRoute + "/approval", "POST", { version: detail.version.number, fingerprint: detail.version.fingerprint, decision: "approved", reason: "The merchant inspected and approves this exact display image, public copy and channel-specific evidence statement.", requestKey: randomUUID() }, fixture.owner, { exampleId: detail.example.id });
}
export async function publishPortfolio(fixture: PortfolioJourneyFixture, detail: PortfolioDetail) {
  return fixture.http.json<PortfolioDetail>(portfolioDetailRoute + "/publish", "POST", { version: detail.version.number, fingerprint: detail.version.fingerprint, confirmed: true, requestKey: randomUUID() }, fixture.operator, { exampleId: detail.example.id });
}
export function assertSafePublicExample(example: PublicPortfolioExample, fixture: PortfolioJourneyFixture) {
  assert.deepEqual(Object.keys(example).sort(), ["publicId", "publicTitle", "caption", "altText", "service", "channel", "claim", "availabilityCopy", "imageUrl", "width", "height"].sort());
  const body = JSON.stringify(example);
  for (const marker of [...PORTFOLIO_PRIVATE_MARKERS, fixture.print.version.id, fixture.sceneRevision.id, fixture.privateSource.sourceKey, fixture.owner.email, fixture.operator.email, "PP061-MERCHANT-SIGNED-PUBLIC-USE", "/workspaces/"]) assert.ok(!body.includes(marker), "The public projection excludes private file, identity and consent evidence references.");
  const url = new URL(example.imageUrl, fixture.baseURL); assert.equal(url.origin, fixture.baseURL); assert.ok(url.pathname.startsWith("/api/portfolio/")); assert.ok(url.searchParams.get("publication"));
}
export async function publicPortfolioImage(fixture: PortfolioJourneyFixture, example: PublicPortfolioExample, method = "GET") {
  const url = new URL(example.imageUrl, fixture.baseURL);
  return fixture.http.response("portfolio/[publicId]/image", method, undefined, null, { publicId: example.publicId }, { publication: url.searchParams.get("publication")! });
}
export async function submitPortfolioEnquiry(fixture: PortfolioJourneyFixture, stage: string) {
  const response = await fixture.http.response("enquiries", "POST", { name: "Portfolio fixture merchant", email: `portfolio-${stage}@example.test`, stage: "starting", supportArea: "launch", message: "I saw the Kingfisher service example and would like help preparing my shop's artwork listings.", website: "" }, null);
  assert.equal(response.status, 201); assert.deepEqual(await response.json(), { success: true }); assert.equal(response.headers.get("cache-control"), "no-store");
}
export async function executePortfolioJourney(fixture: PortfolioJourneyFixture) {
  await grantPortfolioOperator(fixture);
  const payload = portfolioContent(fixture), created = await fixture.http.json<PortfolioDetail>(portfolioRoute, "POST", { ...payload, requestKey: randomUUID() });
  const scope = { exampleId: created.example.id };
  let publicRows = await fixture.http.json<{ examples: PublicPortfolioExample[] }>("portfolio", "GET", undefined, null, {}, 200, { service: "listings" }); assert.equal(publicRows.examples.length, 0);
  assert.equal((await fixture.http.response(portfolioDetailRoute + "/publish", "POST", { version: created.version.number, fingerprint: created.version.fingerprint, confirmed: true, requestKey: randomUUID() }, fixture.operator, scope)).status, 409);
  await submitPortfolioEnquiry(fixture, "before");
  let detail = await portfolioConsent(fixture, created); assert.equal(detail.checks.consentActive, true); assert.equal(detail.checks.approved, false);
  assert.equal((await fixture.http.response(portfolioDetailRoute + "/publish", "POST", { version: detail.version.number, fingerprint: detail.version.fingerprint, confirmed: true, requestKey: randomUUID() }, fixture.operator, scope)).status, 409);
  detail = await approvePortfolio(fixture, detail); assert.equal(detail.checks.approved, true);
  const publishBody = { version: detail.version.number, fingerprint: detail.version.fingerprint, confirmed: true, requestKey: randomUUID() };
  const published = await Promise.all([fixture.http.json<PortfolioDetail>(portfolioDetailRoute + "/publish", "POST", publishBody, fixture.operator, scope), fixture.http.json<PortfolioDetail>(portfolioDetailRoute + "/publish", "POST", publishBody, fixture.operator, scope)]);
  assert.equal(published[0].example.activePublicationId, published[1].example.activePublicationId); detail = published[0]; assert.ok(detail.published);
  publicRows = await fixture.http.json<{ examples: PublicPortfolioExample[] }>("portfolio", "GET", undefined, null, {}, 200, { service: "listings" }); assert.equal(publicRows.examples.length, 1);
  const publicExample = publicRows.examples[0]; assertSafePublicExample(publicExample, fixture); assert.equal(publicExample.caption, payload.caption);
  const display = await publicPortfolioImage(fixture, publicExample); assert.equal(display.status, 200); assert.match(display.headers.get("content-type") ?? "", /^image\/png/u); assert.match(display.headers.get("cache-control") ?? "", /no-store/u); assert.equal(display.headers.get("cdn-cache-control"), "no-store");
  const displayBytes = Buffer.from(await display.arrayBuffer()); assert.equal(portfolioFileHash(displayBytes), detail.version.display.sha256); const metadata = await sharp(displayBytes).metadata(); assert.ok(Math.max(metadata.width!, metadata.height!) <= 1600); assert.equal(metadata.exif, undefined); assert.equal(metadata.xmp, undefined); assert.notEqual(portfolioFileHash(displayBytes), fixture.print.version.sha256);
  const head = await publicPortfolioImage(fixture, publicExample, "HEAD"); assert.equal(head.status, 200); assert.equal((await head.arrayBuffer()).byteLength, 0); assert.equal(head.headers.get("content-length"), String(displayBytes.length));
  const revisedCaption = "Kingfisher print shown with a warmer caption, awaiting fresh merchant review.";
  const revised = await fixture.http.json<PortfolioDetail>(portfolioDetailRoute, "PATCH", { ...portfolioContent(fixture, revisedCaption), expectedVersion: detail.version.number, changeSummary: "Revise only the caption; preserve the previous approved public wording.", requestKey: randomUUID() }, fixture.operator, scope);
  assert.equal(revised.version.number, 2); assert.equal(revised.checks.approved, false);
  const stillPublic = await fixture.http.json<{ examples: PublicPortfolioExample[] }>("portfolio", "GET", undefined, null, {}, 200, { service: "listings" }); assert.equal(stillPublic.examples[0].caption, payload.caption);
  assert.equal((await publicPortfolioImage(fixture, publicExample)).status, 200);
  const withdrawn = await fixture.http.json<PortfolioDetail>(portfolioDetailRoute + "/withdraw", "POST", { reason: "The merchant withdrew public consent for this example and its copied display URL.", requestKey: randomUUID() }, fixture.owner, scope);
  assert.equal(withdrawn.published, null); assert.ok(withdrawn.example.withdrawnAt); assert.ok(withdrawn.decisions.some((row) => row.version === 1 && row.decision === "approved"));
  assert.equal((await fixture.http.json<{ examples: PublicPortfolioExample[] }>("portfolio", "GET", undefined, null, {}, 200, { service: "listings" })).examples.length, 0);
  assert.equal((await publicPortfolioImage(fixture, publicExample)).status, 404); assert.equal((await publicPortfolioImage(fixture, publicExample, "HEAD")).status, 404);
  assert.equal((await fixture.http.response(portfolioDetailRoute + "/publish", "POST", publishBody, fixture.operator, scope)).status, 409, "A successful old publish nonce cannot acknowledge or revive a withdrawn publication.");
  const privatePreview = await fixture.http.response(portfolioDetailRoute + "/versions/[version]/image", "GET", undefined, fixture.owner, { ...scope, version: "1" }); assert.equal(privatePreview.status, 200); assert.equal(portfolioFileHash(Buffer.from(await privatePreview.arrayBuffer())), detail.version.display.sha256);
  await submitPortfolioEnquiry(fixture, "after");
  assert.equal(await fixture.database.prisma.shopEnquiry.count({ where: { email: { startsWith: "portfolio-" } } }), 2); assert.ok(portfolioCacheInvalidations() >= 2); assert.equal(fixture.networkRequests(), 0);
  return { created, published: detail, revised, withdrawn, publicExample, displayBytes, report: { command: "npm run demo:portfolio", provider: "fixture", privateUntilExactConsentAndApproval: true, publicDisplayChecksum: portfolioFileHash(displayBytes), publicCaptionPreservedDuringDraftEdit: true, withdrawnImageStatus: 404, withdrawnHeadStatus: 404, privateDecisionHistoryPreserved: true, enquiriesAcceptedBeforeAndAfter: 2, cacheInvalidations: portfolioCacheInvalidations(), liveProviderRequests: fixture.networkRequests() } };
}

export async function executePortfolioChannelJourney(fixture: PortfolioJourneyFixture) {
    const evidence = await fixture.ensurePilotEvidence(); assert.equal(evidence.normalFixtureLiveRejected, true); assert.equal(evidence.trustedSavedLiveRestoration, true);
    const negative = await fixture.http.response(portfolioRoute, "POST", { ...portfolioContent(fixture), publicTitle: "Fixture rehearsal is not live", claim: "live", pilotRunId: evidence.rehearsalRunId, requestKey: randomUUID() });
    assert.equal(negative.status, 200); const rejected = await negative.json() as PortfolioDetail; assert.ok(rejected.checks.blockers.some((blocker) => /rehearsal|live/iu.test(blocker)));
    const imageConsent = await portfolioConsent(fixture, rejected); assert.equal(imageConsent.checks.consentActive, true);
    assert.equal((await fixture.http.response(portfolioDetailRoute + "/approval", "POST", { version: rejected.version.number, fingerprint: rejected.version.fingerprint, decision: "approved", reason: "A fixture rehearsal cannot justify this unsupported live claim.", requestKey: randomUUID() }, fixture.owner, { exampleId: rejected.example.id })).status, 409);
    assert.equal((await fixture.http.response(portfolioDetailRoute + "/publish", "POST", { version: rejected.version.number, fingerprint: rejected.version.fingerprint, confirmed: true, requestKey: randomUUID() }, fixture.operator, { exampleId: rejected.example.id })).status, 409);
    let live = await fixture.http.json<PortfolioDetail>(portfolioRoute, "POST", { ...portfolioContent(fixture), publicTitle: "Kingfisher Etsy listing preparation", claim: "live", pilotRunId: evidence.liveRunId, requestKey: randomUUID() });
    live = await portfolioConsent(fixture, live); live = await approvePortfolio(fixture, live); live = await publishPortfolio(fixture, live); assert.ok(live.published); assert.match(live.published.availabilityCopy, /confirmed live pilot/iu); assert.match(live.published.availabilityCopy, /Etsy/u); assertSafePublicExample(live.published, fixture);
    let rehearsal = await fixture.http.json<PortfolioDetail>(portfolioRoute, "POST", { ...portfolioContent(fixture), publicTitle: "Kingfisher eBay listing rehearsal", channel: "ebay", claim: "rehearsal", evidenceReference: "PP061-EBAY-REHEARSAL-ONLY: local reviewed layout, no live eBay publication or order.", requestKey: randomUUID() });
    rehearsal = await portfolioConsent(fixture, rehearsal); rehearsal = await approvePortfolio(fixture, rehearsal); rehearsal = await publishPortfolio(fixture, rehearsal); assert.ok(rehearsal.published); assert.match(rehearsal.published.availabilityCopy, /rehearsal/iu); assert.match(rehearsal.published.availabilityCopy, /does not establish live service availability/iu);
    const wrongChannel = await fixture.http.json<PortfolioDetail>(portfolioRoute, "POST", { ...portfolioContent(fixture), channel: "shopify", claim: "live", pilotRunId: evidence.liveRunId, requestKey: randomUUID() }); assert.ok(wrongChannel.checks.blockers.some((reason) => /different channel|specific service/iu.test(reason)));
    const wrongService = await fixture.http.json<PortfolioDetail>(portfolioRoute, "POST", { ...portfolioContent(fixture), service: "promotion", claim: "live", pilotRunId: evidence.liveRunId, requestKey: randomUUID() }); assert.ok(wrongService.checks.blockers.some((reason) => /specific service|service stages/iu.test(reason)));
    const publicRows = await fixture.http.json<{ examples: PublicPortfolioExample[] }>("portfolio", "GET", undefined, null, {}, 200, { service: "listings" });
    for (const row of publicRows.examples) { assertSafePublicExample(row, fixture); for (const privateValue of evidence.protectedBuyerValues) assert.ok(!JSON.stringify(row).includes(privateValue), "Public responses omit the real fixture buyer fields retained by the private order workflow."); }
    assert.equal(publicRows.examples.filter((row) => row.claim === "live").length, 1); assert.equal(publicRows.examples.find((row) => row.claim === "live")?.channel, "etsy");
    return { live, rehearsal, evidence, report: { confirmedEtsyLiveClaim: live.published!.claim === "live", trustedSavedLiveFixtureOnly: true, normalFixtureLiveCompletionRejected: evidence.normalFixtureLiveRejected, secondChannel: rehearsal.published!.channel, secondChannelClaim: rehearsal.published!.claim, privateBuyerFieldsExcluded: true, liveProviderRequests: fixture.networkRequests() } };
}
