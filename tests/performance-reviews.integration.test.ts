import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import type { PerformanceReviewDetail } from "../lib/performance-reviews/workflow-policy";
import type { TransactionReport } from "../lib/transactions/report-policy";
import { receiptPrivateSentinels } from "./helpers/etsy-receipt-fixtures";
import { setServicePlanRepresentative } from "../scripts/service-plan-access.mjs";
import { executePerformanceReviewJourney, performanceReviewJourneyFixture, performanceCurrency, performanceOrder, performanceDetailRoute } from "./helpers/performance-review-journey";
import { performanceReviewRoute } from "./helpers/performance-review-http";

register(new URL("./helpers/performance-review-runtime-loader.mjs", import.meta.url));

test("PP056 monthly reviews reconcile actuals, preserve dated shares and retain agreed work under current finance grants", { timeout: 240_000 }, async (t) => {
  const fixture = await performanceReviewJourneyFixture(); t.after(() => fixture.close());
  const journey = await executePerformanceReviewJourney(fixture), reviewId = journey.detail.review.id;

  await t.test("the exact GBP24/60% estimate and GBP22/55% actual use the purchase-time approval and recorded supplier variance", async () => {
    const order = performanceOrder(journey.first.metrics, fixture.first.order.id);
    assert.equal(order.estimatedContributionMinor, 2400); assert.equal(order.estimatedMarginBps, 6000); assert.equal(order.actualContributionMinor, 2200); assert.equal(order.actualMarginBps, 5500);
    assert.equal(order.varianceMinor, -200); assert.equal(order.unexplainedVarianceMinor, 0); assert.equal(order.lines[0].pricingVersionId, fixture.approvedPrice.id);
    assert.equal(journey.first.metrics.orderCount, 2); assert.equal(journey.first.metrics.uncostedSales.length, 1);
    const uncosted = journey.first.metrics.uncostedSales[0]; assert.equal(uncosted.id, journey.second.order.id); assert.equal(uncosted.complete, false); assert.equal(uncosted.includedInMargin, false); assert.ok(uncosted.missing.some((item) => item.category === "supplier_production"));
    const currency = performanceCurrency(journey.first.metrics); assert.equal(currency.costedOrderCount, 1); assert.equal(currency.uncostedOrderCount, 1); assert.equal(currency.marginRevenueMinor, 4000); assert.equal(currency.marginContributionMinor, 2200); assert.equal(currency.actualMarginBps, 5500); assert.equal(currency.complete, false);
    assert.equal(fixture.approvedPrice.snapshot.inputs.shippingCostMinor, 0, "A known zero postage assumption is retained distinctly from the second sale's absent production charge.");
  });

  await t.test("each shared cutoff reconciles exactly with the PP039 page after a late charge, without rewriting version one", async () => {
    for (const number of [1, 2]) {
      const version = await fixture.http.json<PerformanceReviewDetail>(performanceDetailRoute + "/versions/[version]", "GET", undefined, fixture.merchant, { reviewId, version: String(number) }); assert.ok(version.selectedVersion);
      const metrics = version.selectedVersion.snapshot.metrics;
      const query = { shopId: fixture.shop.id, startDate: "2026-12-01", endDate: "2026-12-31", currency: "GBP", cutoff: metrics.cutoff };
      const report = await fixture.http.json<TransactionReport>("workspaces/[workspaceId]/transactions/report", "GET", undefined, fixture.coordinator, {}, 200, query), total = report.totals.find((row) => row.group === "merchant_trading" && row.currency === "GBP"); assert.ok(total);
      assert.equal(total.confirmedMinor, performanceCurrency(metrics).confirmedContributionMinor); assert.equal(total.confirmedMinor, number === 1 ? 5800 : 4600);
      assert.equal(report.range.timeZone, metrics.range.timeZone); assert.deepEqual(report.totals.filter((row) => row.group === "merchant_trading"), metrics.reconciliation.totals.filter((row) => row.group === "merchant_trading"));
      assert.deepEqual(new Set(report.rows.map((row) => row.id)), new Set(metrics.reconciliation.rows.map((row) => row.id)));
      assert.equal(metrics.reconciliation.rows.some((row) => row.reference === "PP056-LATE-SECOND-PRODUCTION-12"), number === 2);
      if (number === 2) assert.equal(metrics.reconciliation.rows.find((row) => row.reference === "PP056-LATE-SECOND-PRODUCTION-12")?.reportDate, "2026-12-03");
    }
    const retained = await fixture.reviews.version(fixture.merchant, fixture.workspaceId, reviewId, 1); assert.deepEqual(retained.selectedVersion?.snapshot, journey.first);
  });

  await t.test("renewal commentary, named action owners and deadlines survive reopening; stale or foreign assignments cannot overwrite them", async () => {
    const before = await fixture.http.json<PerformanceReviewDetail>(performanceDetailRoute, "GET", undefined, fixture.merchant, { reviewId });
    assert.equal(before.commentary.renewalDecision, "renew"); assert.ok(before.commentary.rangeReview); assert.ok(before.commentary.retentionReview);
    const action = before.actions.find((item) => item.id === journey.actionId); assert.ok(action); assert.equal(action.ownerId, fixture.coordinator.id); assert.equal(action.dueDate, "2026-12-20"); assert.equal(action.status, "open"); assert.equal(action.ownerActive, true);
    assert.ok(before.agreements.some((agreement) => agreement.engagementId === fixture.main.id && agreement.version > 0));
    const agreement = before.agreements.find((item) => item.engagementId === fixture.main.id); assert.ok(agreement?.canOpen);
    await setServicePlanRepresentative(fixture.database.prisma, { engagementId: fixture.main.id, userId: fixture.coordinator.id, email: fixture.coordinator.email, action: "revoke" });
    const withoutPlanGrant = await fixture.reviews.get(fixture.coordinator, fixture.workspaceId, reviewId); assert.equal(withoutPlanGrant.agreements.find((item) => item.engagementId === fixture.main.id)?.canOpen, false);
    await setServicePlanRepresentative(fixture.database.prisma, { engagementId: fixture.main.id, userId: fixture.coordinator.id, email: fixture.coordinator.email, action: "assign" });
    const bad = await fixture.http.response(performanceDetailRoute, "PATCH", { expectedRevision: before.review.revision, commentary: before.commentary, actions: [{ id: action.id, description: action.description, ownerId: fixture.stranger.id, dueDate: action.dueDate, status: action.status }], requestKey: randomUUID() }, fixture.coordinator, { reviewId }); assert.equal(bad.status, 403);
    const stale = await fixture.http.response(performanceDetailRoute, "PATCH", { expectedRevision: before.review.revision - 1, commentary: before.commentary, actions: [], requestKey: randomUUID() }, fixture.coordinator, { reviewId }); assert.equal(stale.status, 409);
    const after = await fixture.reviews.get(fixture.merchant, fixture.workspaceId, reviewId); assert.equal(after.review.revision, before.review.revision); assert.deepEqual(after.actions, before.actions);
    const list = await fixture.reviews.list(fixture.coordinator, fixture.workspaceId, { shopId: fixture.shop.id, month: "2026-12" }); assert.equal(list.reviews.find((item) => item.id === reviewId)?.outstandingActions, 1);
  });

  await t.test("sharing one reviewed revision concurrently is single-use and immutable at the database boundary", async () => {
    const before = await fixture.reviews.get(fixture.coordinator, fixture.workspaceId, reviewId), packet = { expectedRevision: before.review.revision, fingerprint: before.review.fingerprint, confirmed: true, requestKey: randomUUID() };
    const [first, second] = await Promise.all([fixture.http.json<PerformanceReviewDetail>(performanceDetailRoute + "/share", "POST", packet, fixture.coordinator, { reviewId }), fixture.http.json<PerformanceReviewDetail>(performanceDetailRoute + "/share", "POST", { ...packet, requestKey: randomUUID() }, fixture.coordinator, { reviewId })]);
    assert.equal(first.versions.length, 2); assert.equal(second.versions.length, 2); assert.equal(await fixture.database.prisma.performanceReviewVersion.count({ where: { reviewId, workspaceId: fixture.workspaceId } }), 2);
    const row = await fixture.database.prisma.performanceReviewVersion.findFirstOrThrow({ where: { reviewId, number: 1 } });
    await assert.rejects(fixture.database.prisma.performanceReviewVersion.update({ where: { id: row.id }, data: { snapshot: {} } }));
    await assert.rejects(fixture.database.prisma.performanceReviewVersion.delete({ where: { id: row.id } }));
    const retained = await fixture.reviews.version(fixture.merchant, fixture.workspaceId, reviewId, 1); assert.deepEqual(retained.selectedVersion?.snapshot, journey.first);
  });

  await t.test("source references, currency boundaries and unsupported filters do not leak unrelated shops or buyer data", async () => {
    const current = await fixture.reviews.get(fixture.coordinator, fixture.workspaceId, reviewId), text = JSON.stringify(current);
    for (const sentinel of receiptPrivateSentinels) assert.ok(!text.includes(sentinel), "The report contains safe references, never fixture buyer payloads.");
    assert.ok(current.metrics.reconciliation.rows.every((row) => row.shopId === fixture.shop.id && row.currency === "GBP"));
    await fixture.actual(null, "PP056-UNALLOCATED-USD", "other_cost", 150, { currency: "USD", externalOrderReference: "UNALLOCATED-USD-SOURCE" });
    const all = await fixture.http.json<PerformanceReviewDetail>(performanceReviewRoute, "POST", { shopId: fixture.shop.id, month: "2026-12", currency: "", cutoff: fixture.now().toISOString(), requestKey: randomUUID() });
    assert.equal(performanceCurrency(all.metrics, "GBP").confirmedContributionMinor, 4600); assert.equal(performanceCurrency(all.metrics, "USD").confirmedContributionMinor, 0);
    assert.ok(all.metrics.reconciliation.rows.some((row) => row.currency === "USD" && !row.includedInConfirmedTotal && row.exceptionReference)); assert.ok(all.metrics.exceptions.some((item) => item.currency === "USD" && item.href));
    assert.equal((await fixture.http.response(performanceReviewRoute, "POST", { shopId: fixture.foreignShop.id, month: "2026-12", currency: "GBP", requestKey: randomUUID() })).status, 404);
    assert.equal((await fixture.http.response(performanceReviewRoute, "POST", { shopId: fixture.shop.id, month: "2026-13", currency: "GBP", requestKey: randomUUID() })).status, 400);
    assert.equal((await fixture.http.response(performanceReviewRoute, "POST", { shopId: fixture.shop.id, month: "2026-12", currency: "GBP", cutoff: "2027-01-01T00:00:00.000Z", requestKey: randomUUID() })).status, 400);
  });

  await t.test("ordinary membership, intake or Admin grants no financial report access; revocation protects saved shared links and open forms", async () => {
    for (const actor of [fixture.operator, fixture.intake, fixture.admin, fixture.stranger]) {
      assert.equal((await fixture.http.response(performanceDetailRoute, "GET", undefined, actor, { reviewId })).status, 403);
      assert.equal((await fixture.http.response(performanceDetailRoute + "/versions/[version]", "GET", undefined, actor, { reviewId, version: "1" })).status, 403);
    }
    assert.equal((await fixture.http.response(performanceDetailRoute, "GET", undefined, null, { reviewId })).status, 401);
    const before = await fixture.reviews.get(fixture.coordinator, fixture.workspaceId, reviewId);
    await fixture.transactions.revoke(fixture.merchant, fixture.workspaceId, fixture.shop.id, { grantId: fixture.grant.id, reason: "The named monthly finance reporting engagement has ended.", requestKey: randomUUID() });
    assert.equal((await fixture.http.response(performanceDetailRoute + "/versions/[version]", "GET", undefined, fixture.coordinator, { reviewId, version: "1" })).status, 403);
    assert.equal((await fixture.http.response(performanceDetailRoute, "PATCH", { expectedRevision: before.review.revision, commentary: before.commentary, actions: [], requestKey: randomUUID() }, fixture.coordinator, { reviewId })).status, 403);
    assert.equal((await fixture.http.response(performanceDetailRoute + "/refresh", "POST", { expectedRevision: before.review.revision, requestKey: randomUUID() }, fixture.coordinator, { reviewId })).status, 403);
    const personal = await fixture.reviews.options(fixture.coordinator, fixture.personalWorkspace.id); assert.equal(personal.access.role, "owner"); assert.ok(personal.shops.some((shop) => shop.id === fixture.personalShop.id));
    assert.equal((await fixture.http.response(performanceDetailRoute + "/versions/[version]", "GET", undefined, fixture.merchant, { reviewId, version: "1" })).status, 200);
    assert.equal(fixture.providerCalls(), 0); assert.equal(await fixture.database.prisma.supplierSubmissionIntent.count({ where: { workspaceId: fixture.workspaceId } }), 0);
  });
});
