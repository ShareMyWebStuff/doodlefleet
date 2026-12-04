import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createPerformanceReviewService } from "../../lib/performance-reviews/service";
import type { PerformanceReviewDetail } from "../../lib/performance-reviews/workflow-policy";
import type { PerformanceMetrics } from "../../lib/performance-reviews/policy";
import { setFixturePerformanceReviews } from "./performance-review-runtime";
import { setFixtureTransactions } from "./transactions-runtime";
import { performanceReviewHttp, performanceReviewRoute } from "./performance-review-http";
import { createPerformanceReviewFixture, type PerformanceReviewFixture } from "./performance-review-fixtures";

export function performanceCurrency(metrics: PerformanceMetrics, currency = "GBP") { const value = metrics.currencies.find((row) => row.currency === currency); assert.ok(value, `The ${currency} currency subtotal is explicit.`); return value; }
export function performanceOrder(metrics: PerformanceMetrics, orderId: string) { const value = metrics.orders.find((row) => row.id === orderId); assert.ok(value, "The exact imported receipt has supporting figures."); return value; }
export const performanceDetailRoute = performanceReviewRoute + "/[reviewId]";

export async function performanceReviewJourneyFixture(baseURL?: string) {
  const fixture = await createPerformanceReviewFixture(baseURL);
  const reviews = createPerformanceReviewService({ database: fixture.database.prisma, now: fixture.now });
  setFixturePerformanceReviews(reviews); setFixtureTransactions(fixture.transactions);
  return { ...fixture, reviews, http: performanceReviewHttp(fixture.baseURL, fixture.workspaceId, fixture.coordinator) };
}
export type PerformanceJourneyFixture = Awaited<ReturnType<typeof performanceReviewJourneyFixture>>;

export async function firstPerformanceReview(fixture: PerformanceJourneyFixture) {
  return fixture.http.json<PerformanceReviewDetail>(performanceReviewRoute, "POST", { shopId: fixture.shop.id, month: "2026-12", currency: "GBP", cutoff: fixture.now().toISOString(), requestKey: randomUUID() });
}
export function assertWorkedPerformance(detail: PerformanceReviewDetail, fixture: PerformanceReviewFixture) {
  const order = performanceOrder(detail.metrics, fixture.first.order.id), currency = performanceCurrency(detail.metrics);
  assert.equal(detail.review.timeZone, "Europe/London"); assert.equal(detail.metrics.range.startAt, "2026-12-01T00:00:00.000Z"); assert.equal(detail.metrics.range.endAtExclusive, "2027-01-01T00:00:00.000Z");
  assert.equal(order.estimatedContributionMinor, 2400); assert.equal(order.estimatedMarginBps, 6000); assert.equal(order.actualContributionMinor, 2200); assert.equal(order.actualMarginBps, 5500); assert.equal(order.varianceMinor, -200); assert.equal(order.unexplainedVarianceMinor, 0);
  assert.equal(order.complete, true); assert.equal(order.includedInMargin, true); assert.equal(order.lines[0].pricingVersionId, fixture.approvedPrice.id);
  const supplier = order.explanations.find((row) => row.category === "supplier_production"); assert.ok(supplier); assert.equal(supplier.estimatedMinor, 1200); assert.equal(supplier.actualMinor, 1400); assert.equal(supplier.contributionDifferenceMinor, -200); assert.ok(supplier.entryHrefs.length);
  assert.equal(currency.marginContributionMinor, 2200); assert.equal(currency.marginRevenueMinor, 4000); assert.equal(currency.actualMarginBps, 5500);
  assert.ok(order.href.includes(fixture.first.order.id)); assert.ok(order.entriesHref.includes(fixture.first.order.id)); assert.ok(detail.metrics.reconciliation.href.includes(fixture.shop.id));
}

/** Normal application handlers and the official private-data adapters only;
 * no provider write, message, invoice, payment or supplier order is created. */
export async function executePerformanceReviewJourney(fixture: PerformanceJourneyFixture) {
  let detail = await firstPerformanceReview(fixture); assertWorkedPerformance(detail, fixture);
  const first = { estimatedContributionMinor: 2400, estimatedMarginBps: 6000, actualContributionMinor: 2200, actualMarginBps: 5500, explainedSupplierDifferenceMinor: -200 };
  const second = await fixture.addUncostedSale();
  detail = await fixture.http.json<PerformanceReviewDetail>(performanceDetailRoute + "/refresh", "POST", { expectedRevision: detail.review.revision, cutoff: fixture.now().toISOString(), requestKey: randomUUID() }, fixture.coordinator, { reviewId: detail.review.id });
  assert.equal(detail.metrics.orderCount, 2); assert.equal(detail.metrics.uncostedSales.length, 1); assert.equal(detail.metrics.uncostedSales[0].id, second.order.id); assert.equal(performanceOrder(detail.metrics, second.order.id).includedInMargin, false); assert.equal(performanceCurrency(detail.metrics).marginContributionMinor, 2200);
  const actionId = randomUUID();
  detail = await fixture.http.json<PerformanceReviewDetail>(performanceDetailRoute, "PATCH", {
    expectedRevision: detail.review.revision,
    commentary: { rangeReview: "Keep Kingfisher A4 in the opening range; review the framed option's recorded production price.", retentionReview: "Retain the dated source entries, original price approval and outstanding uncosted-sale record.", renewalDecision: "renew", renewalNotes: "Merchant and assigned representative agree to renew the existing service package for the next month, subject to the recorded terms." },
    actions: [{ id: actionId, description: "Review framed-print pricing against the next confirmed supplier charge.", ownerId: fixture.coordinator.id, dueDate: "2026-12-20", status: "open" }], requestKey: randomUUID(),
  }, fixture.coordinator, { reviewId: detail.review.id });
  assert.equal(detail.commentary.renewalDecision, "renew"); assert.equal(detail.actions[0].ownerId, fixture.coordinator.id); assert.equal(detail.actions[0].dueDate, "2026-12-20");
  const shared = await fixture.http.json<PerformanceReviewDetail>(performanceDetailRoute + "/share", "POST", { expectedRevision: detail.review.revision, fingerprint: detail.review.fingerprint, confirmed: true, requestKey: randomUUID() }, fixture.coordinator, { reviewId: detail.review.id });
  assert.equal(shared.versions.length, 1);
  const original = await fixture.http.json<PerformanceReviewDetail>(performanceDetailRoute + "/versions/[version]", "GET", undefined, fixture.merchant, { reviewId: detail.review.id, version: "1" }); assert.ok(original.selectedVersion);
  const originalSnapshot = structuredClone(original.selectedVersion.snapshot), originalTotal = performanceCurrency(originalSnapshot.metrics).confirmedContributionMinor;
  assert.equal(originalTotal, 5800); assert.equal(originalSnapshot.metrics.uncostedSales.length, 1);
  fixture.setTime(fixture.dates.laterCutoff);
  await fixture.actual(second.order.id, "PP056-LATE-SECOND-PRODUCTION-12", "supplier_production", 1200);
  detail = await fixture.http.json<PerformanceReviewDetail>(performanceDetailRoute + "/refresh", "POST", { expectedRevision: shared.review.revision, cutoff: fixture.now().toISOString(), requestKey: randomUUID() }, fixture.coordinator, { reviewId: detail.review.id });
  assert.equal(detail.metrics.uncostedSales.length, 0); assert.equal(performanceCurrency(detail.metrics).confirmedContributionMinor, 4600);
  const revised = await fixture.http.json<PerformanceReviewDetail>(performanceDetailRoute + "/share", "POST", { expectedRevision: detail.review.revision, fingerprint: detail.review.fingerprint, confirmed: true, requestKey: randomUUID() }, fixture.coordinator, { reviewId: detail.review.id });
  assert.equal(revised.versions.length, 2);
  const retained = await fixture.http.json<PerformanceReviewDetail>(performanceDetailRoute + "/versions/[version]", "GET", undefined, fixture.merchant, { reviewId: detail.review.id, version: "1" }); assert.deepEqual(retained.selectedVersion?.snapshot, originalSnapshot);
  const current = await fixture.http.json<PerformanceReviewDetail>(performanceDetailRoute, "GET", undefined, fixture.merchant, { reviewId: detail.review.id }); assert.equal(current.actions.find((action) => action.id === actionId)?.ownerId, fixture.coordinator.id); assert.equal(current.actions.find((action) => action.id === actionId)?.dueDate, "2026-12-20"); assert.equal(current.commentary.renewalDecision, "renew");
  assert.equal(fixture.providerCalls(), 0);
  const report = { command: "npm run demo:performance-review", provider: "fixture", month: "2026-12", timeZone: "Europe/London", ...first, orderCountAfterSecondSale: 2, uncostedSalesAsShared: 1, sharedVersionOneContributionMinor: originalTotal, revisedVersionTwoContributionMinor: 4600, originalSharedVersionPreserved: true, namedActionAndDueDatePersisted: true, sourceCutoffBefore: originalSnapshot.metrics.cutoff, sourceCutoffAfter: detail.metrics.cutoff, lateChargeTransactionDate: fixture.dates.charge, liveProviderRequests: fixture.providerCalls(), disposableDatabaseRemoved: true };
  return { report, detail: current, first: originalSnapshot, second, actionId };
}
