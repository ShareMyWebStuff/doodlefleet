import assert from "node:assert/strict";
import test from "node:test";
import { calculatePaidSpend, evaluatePaidCampaignThresholds, exactPaidSum, paidAttributionWindow, type PaidSpendInput } from "../lib/paid-campaigns/calculations";
import type { PaidCampaignContent } from "../lib/paid-campaigns/policy";

const start = "2026-12-04T09:00:00.000Z", end = "2026-12-07T23:59:59.000Z", cutoff = "2026-12-08T12:00:00.000Z";
const scope = { currency: "GBP", startAt: start, endAt: end, cutoff };
const observation = (changes: Partial<PaidSpendInput> = {}): PaidSpendInput => ({ id: "first", kind: "cumulative", source: "Fixture ad account report", reference: "report-30", seriesReference: "same-external-campaign-lifetime", amountMinor: 3000, currency: "GBP", periodStartAt: start, periodEndAt: "2026-12-05T12:00:00.000Z", reportedAt: "2026-12-05T12:00:00.000Z", createdAt: "2026-12-05T12:01:00.000Z", ...changes });
test("PP055 cumulative spend replaces its prior source total and replay has one financial effect", () => {
  const first = observation(), second = observation({ id: "second", reference: "report-52", amountMinor: 5200, periodEndAt: "2026-12-06T12:00:00.000Z", reportedAt: "2026-12-06T12:00:00.000Z", createdAt: "2026-12-06T12:01:00.000Z" }), result = calculatePaidSpend([first, second, { ...second, id: "replayed" }], scope);
  assert.equal(result.amountMinor, 5200); assert.equal(result.complete, true); assert.equal(result.rows.filter((row) => row.included).length, 1); assert.equal(result.rows.find((row) => row.id === "first")?.countedMinor, null);
  assert.equal(calculatePaidSpend([first, second], { ...scope, cutoff: "2026-12-05T23:59:59.000Z" }).amountMinor, 3000);
});
test("PP055 missing actual spend is incomplete, an explicit zero stays zero and overlapping aggregate/charge scopes cannot inflate a total", () => {
  assert.equal(calculatePaidSpend([observation({ amountMinor: null })], scope).amountMinor, null); assert.equal(calculatePaidSpend([observation({ amountMinor: null })], scope).complete, false);
  const zero = calculatePaidSpend([observation({ amountMinor: 0 })], scope); assert.equal(zero.amountMinor, 0); assert.equal(zero.complete, true);
  const overlap = calculatePaidSpend([observation(), observation({ id: "underlying-charge", kind: "incremental", reference: "underlying-charge", amountMinor: 1000 })], scope); assert.equal(overlap.complete, false); assert.equal(overlap.amountMinor, null); assert.ok(overlap.issues.some((issue) => issue.includes("overlapping")));
  const three = calculatePaidSpend([observation(), observation({ id: "underlying-first", kind: "incremental", reference: "underlying-first", amountMinor: 1000 }), observation({ id: "underlying-second", kind: "incremental", reference: "underlying-second", amountMinor: 2000 })], scope); assert.equal(three.complete, false); assert.equal(three.amountMinor, null); assert.ok(three.rows.every((row) => !row.included));
  assert.equal(calculatePaidSpend([observation({ currency: "USD" })], scope).complete, false); assert.throws(() => exactPaidSum([Number.MAX_SAFE_INTEGER, 1]));
});
test("PP055 report subperiods need an exact cumulative opening balance rather than a guessed allocation", () => {
  const first = observation(), opening = observation({ id: "opening", reference: "opening-10", amountMinor: 1000, periodEndAt: "2026-12-05T00:00:00.000Z", reportedAt: "2026-12-05T00:00:00.000Z", createdAt: "2026-12-05T00:01:00.000Z" }), subperiod = { ...scope, startAt: "2026-12-05T00:00:00.000Z" };
  assert.equal(calculatePaidSpend([first], subperiod).complete, false); assert.equal(calculatePaidSpend([opening, first], subperiod).amountMinor, 2000);
});
test("PP055 attribution uses the exact approved inclusive hour boundary and never attributes a purchase before its touch", () => {
  const touched = Date.parse(start); assert.equal(paidAttributionWindow(start, new Date(touched + 168 * 3_600_000), 168).eligible, true); assert.equal(paidAttributionWindow(start, new Date(touched + 168 * 3_600_000 + 1), 168).eligible, false); assert.equal(paidAttributionWindow(start, new Date(touched - 1), 168).eligible, false); assert.equal(paidAttributionWindow(start, start, null).eligible, false);
});
test("PP055 exact cap boundaries and increase criteria remain assessments rather than budget changes", () => {
  const content: PaidCampaignContent = { objective: "Kingfisher paid pilot", channel: "pinterest", account: "Fixture account", accountOwner: "Merchant", creative: null, startAt: start, endAt: end, timeZone: "Europe/London", currency: "GBP", capMinor: 5000, attributionWindowHours: 168, responsibleId: null, notes: "", criteria: { stop: { minimumContributionMinor: null, maximumCostPerOrderMinor: null, minimumAttributedOrders: null, reviewAfterHours: null }, review: { afterHours: null, spendAtLeastMinor: null }, increase: { minimumContributionMinor: 1400, minimumAttributedOrders: 2, maximumCostPerOrderMinor: 1500 } } };
  const input = { content, spendMinor: 3000, spendComplete: true, contributionAfterMinor: 1400, contributionComplete: true, attributedOrders: 2, startedAt: start, at: cutoff };
  assert.equal(evaluatePaidCampaignThresholds(input).increase.status, "met"); assert.equal(content.capMinor, 5000); assert.equal(evaluatePaidCampaignThresholds({ ...input, spendMinor: 5000 }).cap.status, "met"); assert.equal(evaluatePaidCampaignThresholds({ ...input, spendMinor: 5001 }).cap.status, "breached"); assert.equal(evaluatePaidCampaignThresholds({ ...input, contributionComplete: false, contributionAfterMinor: null }).increase.status, "incomplete");
  assert.equal(evaluatePaidCampaignThresholds({ ...input, spendMinor: 3000, spendComplete: false }).cap.status, "incomplete", "A partial amount below the cap cannot clear an existing breach.");
  assert.equal(evaluatePaidCampaignThresholds({ ...input, spendMinor: 5200, spendComplete: false }).cap.status, "breached", "Known overspend still establishes a breach when another spend source is incomplete.");
});
