import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import type { ProductFeedDetail } from "../lib/product-feeds/policy";
import { createProductFeedWorker, ProductFeedWorkerCrash } from "../lib/product-feeds/worker";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { changeProductFeedImageReference, createProductFeedFixture, drainProductFeedWorker, executeProductFeedJourney, feedDeliveryRoute, parseProductFeedTsv, prepareProductFeed, productFeedDownload } from "./helpers/product-feed-journey";
import { productFeedRoute } from "./helpers/product-feed-http";
import { setProductFeedSourceStock } from "./helpers/product-feed-catalogue";

register(new URL("./helpers/product-feed-runtime-loader.mjs", import.meta.url));

test("PP053 product feeds gate independent eligibility, preserve exact approved items and retain recoverable delivery health", { timeout: 300_000 }, async (t) => {
  const fixture = await createProductFeedFixture(); t.after(() => fixture.close());
  let journey!: Awaited<ReturnType<typeof executeProductFeedJourney>>;
  await t.test("an Etsy redirect blocks feed delivery while the organic Pin remains usable, and only the approved available source is delivered", async () => { journey = await executeProductFeedJourney(fixture); });
  if (!journey) return;
  await t.test("a passing domain label cannot conceal a final redirect to Etsy", async () => {
    fixture.tick(60_000);
    const state = await fixture.http.json<ProductFeedDetail>(productFeedRoute + "/checks", "POST", { kind: "domain", status: "pass", reference: "Fixture domain opens a branded URL but redirects to Etsy.", checkedAt: fixture.now().toISOString(), url: "https://cosyhouseprints.example.com/", finalUrl: "https://www.etsy.com/listing/910001", notes: "The external redirect must remain a blocker despite this reported pass.", requestKey: randomUUID() });
    assert.equal(state.eligibility.status, "ineligible"); assert.ok(state.eligibility.issues.some((issue) => issue.code === "domain_redirect_mismatch"));
    assert.equal((await fixture.http.response(productFeedRoute + "/prepare", "POST", { fingerprint: state.preview.fingerprint, route: "manual", requestKey: randomUUID() })).status, 409);
    const corrected = await fixture.http.json<ProductFeedDetail>(productFeedRoute + "/checks", "POST", { kind: "domain", status: "pass", reference: "Fixture same-clock corrected direct merchant domain.", checkedAt: fixture.now().toISOString(), url: "https://cosyhouseprints.example.com/", finalUrl: "https://cosyhouseprints.example.com/", notes: "The latest same-clock check must replace the old redirect finding without changing its reported time.", requestKey: randomUUID() });
    assert.equal(corrected.eligibility.status, "eligible"); assert.equal(corrected.checks.find((check) => check.kind === "domain")?.checkedAt, fixture.now().toISOString());
  });
  await t.test("item disapproval, broken image evidence and a failed health check remain distinct from a successful delivery", async () => {
    const params = { deliveryId: journey.delivered.id }, successAt = (await fixture.state()).configuration?.lastSuccessfulAt;
    fixture.provider.setItem(journey.approvedId, { status: "disapproved", image: "unavailable", issueCodes: ["fixture_image_unavailable"] }); fixture.tick(60_000);
    await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/health-check", "POST", { requestKey: randomUUID() }, fixture.owner, params); await drainProductFeedWorker(fixture);
    let state = await fixture.state(), delivery = state.deliveries.find((item) => item.id === journey.delivered.id)!; const lastChecked = delivery.healthCheckedAt;
    assert.equal(delivery.status, "delivered"); assert.equal(delivery.healthStatus, "completed"); assert.ok(lastChecked); assert.ok(state.observations.some((item) => item.origin === "fixture" && item.kind === "image_url" && item.status === "fail" && item.href.includes(fixture.approved.draft.listing.id) && item.nextAction));
    fixture.provider.setHealthFailure(true); fixture.tick(60_000);
    try { await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/health-check", "POST", { requestKey: randomUUID() }, fixture.owner, params); await drainProductFeedWorker(fixture); } finally { fixture.provider.setHealthFailure(false); }
    state = await fixture.state(); delivery = state.deliveries.find((item) => item.id === journey.delivered.id)!;
    assert.equal(delivery.status, "delivered"); assert.equal(delivery.healthStatus, "failed"); assert.equal(delivery.healthCheckedAt, lastChecked); assert.ok(delivery.healthFailureCode); assert.ok(delivery.healthNextAction); assert.equal(state.configuration?.lastSuccessfulAt, successAt); assert.ok(state.observations.some((item) => item.kind === "item_approval" && item.status === "disapproved"));
    fixture.provider.setItem(journey.approvedId, { status: "pending", image: "available", issueCodes: [] });
  });
  await t.test("a delayed older health response cannot replace newer item evidence or its successful-check timestamp", async () => {
    const before = await fixture.state(), original = before.deliveries.find((item) => item.id === journey.delivered.id)!; assert.ok(original.healthCheckedAt);
    fixture.provider.setHealthCheckedAt(new Date(new Date(original.healthCheckedAt).getTime() - 1000).toISOString()); fixture.provider.setItem(journey.approvedId, { status: "disapproved", issueCodes: ["fixture_stale_disapproval"] });
    try { await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/health-check", "POST", { requestKey: randomUUID() }, fixture.owner, { deliveryId: original.id }); await drainProductFeedWorker(fixture); } finally { fixture.provider.setHealthCheckedAt(null); fixture.provider.setItem(journey.approvedId, { status: "pending", issueCodes: [] }); }
    const after = await fixture.state(), delivery = after.deliveries.find((item) => item.id === original.id)!;
    assert.equal(delivery.status, "delivered"); assert.equal(delivery.healthStatus, "failed"); assert.equal(delivery.healthFailureCode, "stale_health"); assert.equal(delivery.healthCheckedAt, original.healthCheckedAt); assert.equal(after.configuration?.lastSuccessfulAt, before.configuration?.lastSuccessfulAt); assert.deepEqual(after.observations, before.observations);
  });
  await t.test("manual TSV download remains awaiting confirmation and records one full-replacement delivery separately from item approval", async () => {
    await changeProductFeedImageReference(fixture, "manual-pack"); const prepared = await prepareProductFeed(fixture, "manual"), before = fixture.provider.deliveryCalls();
    const rows = parseProductFeedTsv(await productFeedDownload(fixture, prepared.delivery)); assert.deepEqual(rows.map((row) => row.id), [journey.approvedId]);
    assert.equal((await fixture.state()).deliveries.find((item) => item.id === prepared.delivery.id)?.status, "awaiting_confirmation"); assert.equal(fixture.provider.deliveryCalls(), before);
    const params = { deliveryId: prepared.delivery.id }, confirmation = { reference: "Fixture manual replacement upload receipt", deliveredAt: fixture.now().toISOString(), fullReplacementConfirmed: true, requestKey: randomUUID() };
    assert.equal((await fixture.http.response(feedDeliveryRoute + "/confirm", "POST", { ...confirmation, fullReplacementConfirmed: false }, fixture.owner, params)).status, 400);
    const responses = await Promise.all([fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/confirm", "POST", confirmation, fixture.owner, params), fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/confirm", "POST", confirmation, fixture.owner, params)]);
    const deliveries = responses.map((state) => state.deliveries.find((item) => item.id === prepared.delivery.id)!); assert.equal(deliveries[0].status, "delivered"); assert.equal(deliveries[0].confirmedAt, deliveries[1].confirmedAt); assert.equal(fixture.provider.deliveryCalls(), before);
    assert.ok(!responses[0].observations.some((item) => item.deliveryId === prepared.delivery.id && item.status === "approved"));
  });
  await t.test("a failed manual upload retries the same file, and a stale existing upload requires explicit reconciliation evidence", async () => {
    await changeProductFeedImageReference(fixture, "manual-retry"); const prepared = await prepareProductFeed(fixture, "manual"), params = { deliveryId: prepared.delivery.id }, bytes = await productFeedDownload(fixture, prepared.delivery);
    let state = await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/confirm", "POST", { outcome: "failed", reference: "Fixture Merchant Center upload rejection", deliveredAt: fixture.now().toISOString(), failureReason: "Fixture operator reports that no owning-source replacement was accepted.", requestKey: randomUUID() }, fixture.owner, params);
    assert.equal(state.deliveries.find((item) => item.id === prepared.delivery.id)?.status, "failed");
    state = await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/retry", "POST", { requestKey: randomUUID() }, fixture.owner, params);
    assert.equal(state.deliveries.find((item) => item.id === prepared.delivery.id)?.status, "awaiting_confirmation"); assert.deepEqual(await productFeedDownload(fixture, prepared.delivery), bytes);
    await changeProductFeedImageReference(fixture, "newer-than-existing-manual-file");
    const existing = { reference: "Fixture upload accepted externally before the source edit", deliveredAt: fixture.now().toISOString(), fullReplacementConfirmed: true, requestKey: randomUUID() };
    assert.equal((await fixture.http.response(feedDeliveryRoute + "/confirm", "POST", existing, fixture.owner, params)).status, 409);
    assert.equal((await fixture.http.response(feedDeliveryRoute + "/confirm", "POST", { ...existing, reconcileExisting: true }, fixture.owner, params)).status, 400);
    state = await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/confirm", "POST", { ...existing, reconcileExisting: true, reason: "The owner checked the account's existing source-upload receipt against the original saved file; retain the received file as historical evidence and prepare the newer source separately." }, fixture.owner, params);
    const reconciled = state.deliveries.find((item) => item.id === prepared.delivery.id)!; assert.equal(reconciled.status, "delivered"); assert.equal(reconciled.failureCode, "existing_delivery_source_changed"); assert.ok(reconciled.nextAction); assert.deepEqual(await productFeedDownload(fixture, reconciled), bytes);
  });
  await t.test("a confirmed broken current image blocks that item until a newer passing check, while item disapproval remains separate", async () => {
    await changeProductFeedImageReference(fixture, "known-broken-image"); const prepared = await prepareProductFeed(fixture); await drainProductFeedWorker(fixture); fixture.tick(60_000);
    let state = await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/health", "POST", { feedItemId: journey.approvedId, kind: "image_url", status: "fail", code: "fixture_current_image_broken", reference: "Fixture owner observed that this exact delivered display image is unavailable.", checkedAt: fixture.now().toISOString(), notes: "Restore the approved image at the same stable URL.", requestKey: randomUUID() }, fixture.owner, { deliveryId: prepared.delivery.id });
    let item = state.preview.items.find((row) => row.listingId === fixture.approved.draft.listing.id && row.variantId === fixture.approved.variant.id)!;
    assert.equal(item.outcome, "correction"); assert.ok(item.reasons.some((reason) => reason.field === "imageLink")); const binding = item.binding!; assert.ok(binding.imageCheck);
    fixture.tick(60_000);
    state = await fixture.bind(fixture.approved, { productUrl: binding.productUrl, imageUrl: binding.imageUrl, productCheck: binding.productCheck, imageCheck: { ...binding.imageCheck, status: "pass", checkedAt: fixture.now().toISOString(), reference: "Fixture owner restored the exact approved display image and rechecked its stable URL." } });
    item = state.preview.items.find((row) => row.listingId === fixture.approved.draft.listing.id && row.variantId === fixture.approved.variant.id)!; assert.equal(item.outcome, "included");
    state = await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/health", "POST", { feedItemId: journey.approvedId, kind: "item_approval", status: "disapproved", code: "fixture_processed_item_disapproval", reference: "Fixture Merchant Center processed-item report; URL itself is now available.", checkedAt: fixture.now().toISOString(), notes: "Review the provider's item decision separately from delivery and URL readiness.", requestKey: randomUUID() }, fixture.owner, { deliveryId: prepared.delivery.id });
    assert.equal(state.preview.items.find((row) => row.listingId === fixture.approved.draft.listing.id && row.variantId === fixture.approved.variant.id)?.outcome, "included"); assert.ok(state.observations.some((observation) => observation.status === "disapproved"));
  });
  await t.test("an accepted delivery with a lost response is looked up before retry, and an unknown result cannot send again", async () => {
    await changeProductFeedImageReference(fixture, "lost-response"); const queued = await prepareProductFeed(fixture), params = { deliveryId: queued.delivery.id }, before = fixture.provider.deliveryCalls();
    fixture.provider.failNext("lost_response"); await drainProductFeedWorker(fixture);
    let state = await fixture.state(); assert.equal(state.deliveries.find((item) => item.id === queued.delivery.id)?.status, "needs_reconciliation"); assert.equal(fixture.provider.deliveryCalls(), before + 1);
    fixture.provider.setUnknownLookup(true);
    await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/retry", "POST", { requestKey: randomUUID() }, fixture.owner, params); await drainProductFeedWorker(fixture);
    state = await fixture.state(); assert.equal(state.deliveries.find((item) => item.id === queued.delivery.id)?.status, "needs_reconciliation"); assert.equal(fixture.provider.deliveryCalls(), before + 1);
    fixture.provider.setUnknownLookup(false);
    await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/retry", "POST", { requestKey: randomUUID() }, fixture.owner, params); await drainProductFeedWorker(fixture);
    state = await fixture.state(); assert.equal(state.deliveries.find((item) => item.id === queued.delivery.id)?.status, "delivered"); assert.equal(fixture.provider.deliveryCalls(), before + 1); assert.ok(fixture.provider.lookupCalls() >= 2);
  });
  await t.test("repeated confirmation and concurrent workers share the saved exact feed selection", async () => {
    await changeProductFeedImageReference(fixture, "concurrent-workers"); const prepared = await prepareProductFeed(fixture), before = fixture.provider.deliveryCalls();
    const duplicate = await Promise.all([fixture.http.json<ProductFeedDetail>(productFeedRoute + "/prepare", "POST", prepared.body), fixture.http.json<ProductFeedDetail>(productFeedRoute + "/prepare", "POST", { ...prepared.body, requestKey: randomUUID() })]);
    for (const state of duplicate) assert.equal(state.deliveries.filter((item) => item.snapshotHash === prepared.delivery.snapshotHash).length, 1);
    const second = createProductFeedWorker({ database: fixture.database.prisma, providers: [fixture.provider.provider], now: fixture.now, leaseMs: 10_000, retryDelayMs: 0 });
    await Promise.all([fixture.worker.runOnce(), second.runOnce()]); await drainProductFeedWorker(fixture);
    assert.equal((await fixture.state()).deliveries.find((item) => item.id === prepared.delivery.id)?.status, "delivered"); assert.equal(fixture.provider.deliveryCalls(), before + 1);
  });
  await t.test("a rejected integration cannot retry over another pending full-source replacement", async () => {
    await changeProductFeedImageReference(fixture, "pending-source-owner"); const automatic = await prepareProductFeed(fixture), before = fixture.provider.deliveryCalls();
    fixture.provider.failNext("rejected"); await drainProductFeedWorker(fixture); assert.equal((await fixture.state()).deliveries.find((item) => item.id === automatic.delivery.id)?.status, "failed");
    const manual = await prepareProductFeed(fixture, "manual"); assert.equal(manual.delivery.status, "awaiting_confirmation");
    assert.equal((await fixture.http.response(feedDeliveryRoute + "/retry", "POST", { requestKey: randomUUID() }, fixture.owner, { deliveryId: automatic.delivery.id })).status, 409);
    assert.equal(fixture.provider.deliveryCalls(), before + 1);
    await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/confirm", "POST", { outcome: "failed", reference: "Fixture confirms the pending manual file was not accepted", deliveredAt: fixture.now().toISOString(), failureReason: "Fixture manual source replacement was rejected before acceptance.", requestKey: randomUUID() }, fixture.owner, { deliveryId: manual.delivery.id });
    await fixture.http.json<ProductFeedDetail>(feedDeliveryRoute + "/retry", "POST", { requestKey: randomUUID() }, fixture.owner, { deliveryId: automatic.delivery.id }); await drainProductFeedWorker(fixture);
    assert.equal((await fixture.state()).deliveries.find((item) => item.id === automatic.delivery.id)?.status, "delivered"); assert.equal(fixture.provider.deliveryCalls(), before + 2);
  });
  await t.test("a crashed worker recovers an accepted source replacement by its original reference", async () => {
    await changeProductFeedImageReference(fixture, "restart-after-acceptance"); const prepared = await prepareProductFeed(fixture), before = fixture.provider.deliveryCalls();
    const crashing = createProductFeedWorker({ database: fixture.database.prisma, providers: [fixture.provider.provider], now: fixture.now, leaseMs: 10_000, hooks: { afterProviderAccepted: async () => { throw new ProductFeedWorkerCrash(); } } });
    await assert.rejects(crashing.runOnce(), ProductFeedWorkerCrash); assert.equal((await fixture.state()).deliveries.find((item) => item.id === prepared.delivery.id)?.status, "running");
    assert.equal((await fixture.worker.runOnce()).claimed, 0); fixture.tick(10_001); await drainProductFeedWorker(fixture);
    assert.equal((await fixture.state()).deliveries.find((item) => item.id === prepared.delivery.id)?.status, "delivered"); assert.equal(fixture.provider.deliveryCalls(), before + 1);
  });
  await t.test("changed source references require fresh review and preserve the last successful delivery", async () => {
    await changeProductFeedImageReference(fixture, "queued-before-source-edit"); const prepared = await prepareProductFeed(fixture), before = fixture.provider.deliveryCalls(), successAt = (await fixture.state()).configuration?.lastSuccessfulAt;
    await changeProductFeedImageReference(fixture, "newer-source-edit"); await drainProductFeedWorker(fixture);
    const state = await fixture.state(); assert.equal(state.deliveries.find((item) => item.id === prepared.delivery.id)?.status, "paused"); assert.equal(state.configuration?.lastSuccessfulAt, successAt); assert.equal(fixture.provider.deliveryCalls(), before);
  });
  await t.test("an unavailable previously delivered offer is explicitly removed by the next full replacement", async () => {
    await setProductFeedSourceStock(fixture, fixture.approved, 0); let state = await fixture.state();
    assert.equal(state.preview.items.find((item) => item.listingId === fixture.approved.draft.listing.id && item.variantId === fixture.approved.variant.id)?.outcome, "excluded"); assert.ok(state.preview.removedIds.includes(journey.approvedId));
    const prepared = await prepareProductFeed(fixture); await drainProductFeedWorker(fixture);
    const rows = parseProductFeedTsv(fixture.provider.inputs.get(prepared.delivery.reference)!.feed.bytes); assert.equal(rows.length, 0);
    state = await fixture.state(); assert.equal(state.deliveries.find((item) => item.id === prepared.delivery.id)?.status, "delivered"); assert.ok(fixture.provider.inputs.get(prepared.delivery.reference)?.removedOfferIds.includes(journey.approvedId));
    await setProductFeedSourceStock(fixture, fixture.approved, 10);
  });
  await t.test("another workspace, a platform Admin and an unassigned Reviewer cannot inspect, deliver or change eligibility", async () => {
    const state = await fixture.state(), params = { deliveryId: journey.delivered.id };
    for (const actor of [fixture.stranger, fixture.admin, fixture.reviewer, null]) {
      for (const path of [productFeedRoute, productFeedRoute + "/preview", feedDeliveryRoute + "/download"]) assert.ok([401, 403, 404].includes((await fixture.http.response(path, "GET", undefined, actor, params)).status));
      assert.ok([401, 403, 404].includes((await fixture.http.response(productFeedRoute + "/checks", "POST", { kind: "account", status: "pass", requestKey: randomUUID() }, actor)).status));
      assert.ok([401, 403, 404].includes((await fixture.http.response(productFeedRoute + "/prepare", "POST", { fingerprint: state.preview.fingerprint, route: "manual", requestKey: randomUUID() }, actor)).status));
    }
    assert.equal((await fixture.http.response(productFeedRoute, "GET", undefined, fixture.owner, { shopId: fixture.foreignShop.id })).status, 404);
    const sameSource = { accountId: "fixture-merchant-center-account", dataSourceId: "fixture-primary-product-source", domain: "https://cosyhouseprints.example.com", market: "GB", language: "en", requestKey: randomUUID() };
    assert.equal((await fixture.http.response(productFeedRoute + "/configure", "POST", sameSource, fixture.owner, { shopId: fixture.shopB.id })).status, 409, "One owning full-replacement source cannot be assigned to another shop.");
    const second = await fixture.http.json<ProductFeedDetail>(productFeedRoute + "/configure", "POST", { ...sameSource, dataSourceId: "fixture-second-shop-owning-source", requestKey: randomUUID() }, fixture.owner, { shopId: fixture.shopB.id }); assert.equal(second.eligibility.status, "not_checked"); assert.equal(second.deliveries.length, 0);
    assert.equal((await fixture.http.response(feedDeliveryRoute + "/download", "GET", undefined, fixture.owner, { shopId: fixture.shopB.id, deliveryId: journey.delivered.id })).status, 404);
    assert.equal((await fixture.state()).configuration?.id, state.configuration?.id);
    for (const value of ["X-Amz-Signature", "fixture-private-provider-credential", "objectKey", "encryptedCredential"]) assert.ok(!JSON.stringify(state).includes(value));
  });
  await t.test("revoking an open read session blocks its existing download and leaves the personal workspace usable", async () => {
    const params = { deliveryId: journey.delivered.id }, before = await fixture.http.response(productFeedRoute, "GET", undefined, fixture.operator); assert.equal(before.status, 200);
    await assert.rejects(fixture.retained.library.get(fixture.operator, fixture.workspace.id, fixture.approved.draft.listing.id), (error: unknown) => error instanceof Error && "status" in error && error.status === 404, "The scoped feed projection must not grant an Operator general access to active listing editors.");
    await fixture.invitations.revoke(fixture.owner, fixture.workspace.id, fixture.operator.id);
    assert.equal((await fixture.http.response(productFeedRoute, "GET", undefined, fixture.operator)).status, 403);
    assert.equal((await fixture.http.response(feedDeliveryRoute + "/download", "GET", undefined, fixture.operator, params)).status, 403);
    assert.equal((await fixture.http.response(feedDeliveryRoute + "/health", "POST", { kind: "item_approval", status: "approved", reference: "Stale form must not record a decision", checkedAt: fixture.now().toISOString(), requestKey: randomUUID() }, fixture.operator, params)).status, 403);
    assert.ok((await createDraftRepository(fixture.database.prisma).create(fixture.operator, fixture.personalWorkspace.id, { title: "Personal draft remains independent of the revoked feed workspace" })).id);
    fixture.assertNoFeedExternalRequests();
  });
});
