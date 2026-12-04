import type { PaidCampaignContent } from "./policy";

export class PaidCampaignCalculationError extends Error { constructor(readonly field: string, message: string) { super(message); this.name = "PaidCampaignCalculationError"; } }
export function exactPaidSum(values: number[]) {
  const value = values.reduce((sum, amount) => { if (!Number.isSafeInteger(amount)) throw new PaidCampaignCalculationError("amountMinor", "Use exact integer currency minor units."); return sum + BigInt(amount); }, 0n);
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) throw new PaidCampaignCalculationError("amountMinor", "The paid campaign total exceeds the supported exact money range.");
  return Number(value);
}
export type PaidSpendInput = { id: string; kind: string; source: string; reference: string; seriesReference: string; amountMinor: number | null; currency: string; periodStartAt: Date | string; periodEndAt: Date | string; reportedAt: Date | string; createdAt: Date | string };
export type PaidSpendRow = { id: string; kind: string; source: string; reference: string; seriesReference: string; amountMinor: number | null; currency: string; periodStartAt: string; periodEndAt: string; reportedAt: string; countedMinor: number | null; included: boolean; reason: string };
export type PaidSpendResult = { amountMinor: number | null; complete: boolean; rows: PaidSpendRow[]; issues: string[] };
const instant = (value: Date | string) => new Date(value).getTime();

/** A cumulative observation is a replacement for its own source/series total,
 * not a new independent expense. A subperiod needs an exact starting baseline;
 * missing coverage is never prorated or treated as a known zero. */
export function calculatePaidSpend(input: PaidSpendInput[], scope: { currency: string; startAt: Date | string; endAt: Date | string; cutoff: Date | string }): PaidSpendResult {
  const start = instant(scope.startAt), end = Math.min(instant(scope.endAt), instant(scope.cutoff)), cutoff = instant(scope.cutoff), issues: string[] = [], selected: { source: PaidSpendInput; row: PaidSpendRow }[] = [];
  const seen = new Map<string, string>();
  for (const source of [...input].sort((a, b) => instant(a.createdAt) - instant(b.createdAt) || a.id.localeCompare(b.id))) {
    if (instant(source.createdAt) > cutoff || instant(source.reportedAt) > cutoff) continue;
    const signature = JSON.stringify([source.kind, source.seriesReference, source.amountMinor, source.currency, new Date(source.periodStartAt).toISOString(), new Date(source.periodEndAt).toISOString(), new Date(source.reportedAt).toISOString()]), key = JSON.stringify([source.source, source.reference]);
    if (seen.has(key)) { if (seen.get(key) !== signature) issues.push("A stable spend source reference contains conflicting facts. Reconcile that exact source before treating spend as complete."); continue; }
    seen.set(key, signature);
    const row: PaidSpendRow = { id: source.id, kind: source.kind, source: source.source, reference: source.reference, seriesReference: source.seriesReference, amountMinor: source.amountMinor, currency: source.currency, periodStartAt: new Date(source.periodStartAt).toISOString(), periodEndAt: new Date(source.periodEndAt).toISOString(), reportedAt: new Date(source.reportedAt).toISOString(), countedMinor: null, included: false, reason: "Outside the selected reporting period." };
    selected.push({ source, row });
    if (source.currency !== scope.currency) { row.reason = "Different currency: no conversion basis was supplied."; issues.push(`${source.reference}: spend is in another currency.`); continue; }
    if (source.amountMinor === null || !Number.isSafeInteger(source.amountMinor) || source.amountMinor < 0) { row.reason = "Actual spend is missing or invalid; it is not a known zero."; issues.push(`${source.reference}: confirm the actual amount.`); continue; }
    if (!Number.isFinite(instant(source.periodStartAt)) || !Number.isFinite(instant(source.periodEndAt)) || instant(source.periodEndAt) < instant(source.periodStartAt) || instant(source.periodEndAt) > cutoff) { row.reason = "The spend interval cannot be established by this source cut-off."; issues.push(`${source.reference}: review its interval and observation time.`); continue; }
    if (source.kind === "incremental") {
      if (instant(source.periodEndAt) <= start || instant(source.periodStartAt) >= end) continue;
      if (instant(source.periodStartAt) < start || instant(source.periodEndAt) > end) { row.reason = "This independent charge crosses the reporting boundary. No portion was guessed."; issues.push(`${source.reference}: allocate or select a reporting period containing its complete interval.`); continue; }
      row.included = true; row.countedMinor = source.amountMinor; row.reason = "Independent actual charge; this stable source reference is counted once.";
    } else if (source.kind !== "cumulative" || !source.seriesReference) { row.reason = "The spend observation has no recognised source-series identity."; issues.push(`${source.reference}: select an independent charge or a named cumulative series.`); }
  }
  const cumulative = selected.filter(({ source }) => source.kind === "cumulative" && source.seriesReference && source.currency === scope.currency && source.amountMinor !== null && Number.isSafeInteger(source.amountMinor) && source.amountMinor >= 0 && instant(source.periodEndAt) <= cutoff && instant(source.periodEndAt) >= instant(source.periodStartAt));
  const groups = new Map<string, typeof cumulative>();
  for (const candidate of cumulative) { const key = JSON.stringify([candidate.source.source, candidate.source.seriesReference, instant(candidate.source.periodStartAt)]); groups.set(key, [...(groups.get(key) ?? []), candidate]); }
  for (const group of groups.values()) {
    const ordered = [...group].sort((a, b) => instant(b.source.periodEndAt) - instant(a.source.periodEndAt) || instant(b.source.reportedAt) - instant(a.source.reportedAt) || b.source.id.localeCompare(a.source.id));
    for (const candidate of group) candidate.row.reason = "Earlier cumulative snapshot: superseded for this report, not added again.";
    const current = ordered.find(candidate => instant(candidate.source.periodEndAt) <= end);
    if (!current || instant(current.source.periodEndAt) <= start || instant(current.source.periodStartAt) >= end) { for (const candidate of group) candidate.row.reason = "Cumulative source has no observation in the selected period by the cut-off."; continue; }
    const baseline = instant(current.source.periodStartAt) < start ? ordered.find(candidate => instant(candidate.source.periodEndAt) === start) : null;
    if (instant(current.source.periodStartAt) < start && !baseline) { current.row.reason = "This cumulative total began before the period and has no exact starting baseline."; issues.push(`${current.source.reference}: an exact starting snapshot is required; the whole cumulative amount was not attributed to this period.`); continue; }
    const amount = current.source.amountMinor! - (baseline?.source.amountMinor ?? 0);
    if (amount < 0) { current.row.reason = "A cumulative correction crosses this report's opening balance. Reconcile the period allocation."; issues.push(`${current.source.reference}: cumulative correction needs a dated allocation.`); continue; }
    current.row.included = true; current.row.countedMinor = amount; current.row.reason = baseline ? `Latest cumulative total less the exact opening snapshot ${baseline.source.reference}.` : "Latest actual cumulative total for this source/series; prior snapshots are not added.";
    if (baseline) baseline.row.reason = "Opening cumulative baseline used for subtraction, not an additional charge.";
  }
  // A source series cannot be both an aggregate and a set of its underlying
  // charges. Separate truly independent spend uses a different series ID.
  const includedBeforeConflicts = selected.filter(value => value.row.included), conflicting = new Set<string>();
  for (let index = 0; index < includedBeforeConflicts.length; index++) for (const other of includedBeforeConflicts.slice(index + 1)) {
    const item = includedBeforeConflicts[index];
    if (other.source.source === item.source.source && other.source.seriesReference === item.source.seriesReference && (other.source.kind !== item.source.kind || other.source.kind === "cumulative") && instant(other.source.periodStartAt) < instant(item.source.periodEndAt) && instant(item.source.periodStartAt) < instant(other.source.periodEndAt)) { conflicting.add(item.source.id); conflicting.add(other.source.id); }
  }
  for (const item of includedBeforeConflicts) if (conflicting.has(item.source.id)) { item.row.included = false; item.row.countedMinor = null; item.row.reason = "Overlapping aggregate/independent source scopes need reconciliation before any conflicting records can be counted."; issues.push(`${item.source.reference}: overlapping spend scopes must not be counted twice.`); }
  const counted = selected.filter(item => item.row.included);
  return { amountMinor: counted.length ? exactPaidSum(counted.map(item => item.row.countedMinor!)) : null, complete: counted.length > 0 && issues.length === 0, rows: selected.map(item => item.row).sort((a, b) => b.reportedAt.localeCompare(a.reportedAt) || a.id.localeCompare(b.id)), issues: [...new Set(issues)] };
}

export function paidAttributionWindow(touchAt: Date | string, purchaseAt: Date | string, hours: number | null) {
  const touch = instant(touchAt), purchase = instant(purchaseAt);
  if (hours === null || !Number.isSafeInteger(hours) || hours < 0 || !Number.isFinite(touch) || !Number.isFinite(purchase)) return { eligible: false, reason: "The approved attribution window or source timestamps are unavailable." };
  if (purchase < touch) return { eligible: false, reason: "The purchase predates the recorded campaign touch." };
  if (purchase - touch > hours * 3_600_000) return { eligible: false, reason: "The purchase is outside the approved attribution window." };
  return { eligible: true, reason: "The retained touch and purchase times fall within the explicitly approved attribution window." };
}
export type PaidCriterionResult = { status: "not_set" | "waiting" | "incomplete" | "breached" | "met" | "not_met"; reasons: string[]; recommendation: string };
export type PaidThresholdResult = { cap: PaidCriterionResult; stop: PaidCriterionResult; review: PaidCriterionResult; increase: PaidCriterionResult };
export function evaluatePaidCampaignThresholds(input: { content: PaidCampaignContent; spendMinor: number | null; spendComplete: boolean; contributionAfterMinor: number | null; contributionComplete: boolean; attributedOrders: number; startedAt: Date | string | null; at: Date | string }): PaidThresholdResult {
  const { content } = input, elapsed = input.startedAt === null ? null : Math.max(0, instant(input.at) - instant(input.startedAt)) / 3_600_000;
  const cap: PaidCriterionResult = { status: content.capMinor === null ? "not_set" : input.spendMinor !== null && input.spendMinor > content.capMinor ? "breached" : input.spendMinor === null || !input.spendComplete ? "incomplete" : "met", reasons: [], recommendation: "Keep spend within the current approved cap. A task or recommendation never pauses the external campaign." };
  if (cap.status === "breached") cap.reasons.push("Recorded campaign spend exceeds the currently approved cap.");
  const stopValues = Object.values(content.criteria.stop), stop: PaidCriterionResult = { status: stopValues.every(value => value === null) ? "not_set" : "met", reasons: [], recommendation: "Review any breached stop rule and record the actual platform pause evidence separately." };
  const gate = content.criteria.stop.reviewAfterHours;
  if (stop.status !== "not_set" && (elapsed === null || gate !== null && elapsed < gate)) stop.status = "waiting";
  else if (stop.status !== "not_set") {
    if (content.criteria.stop.minimumAttributedOrders !== null && input.attributedOrders < content.criteria.stop.minimumAttributedOrders) stop.reasons.push("Recorded attributed orders are below the approved minimum.");
    if (content.criteria.stop.minimumContributionMinor !== null && input.contributionComplete && input.contributionAfterMinor !== null && input.contributionAfterMinor < content.criteria.stop.minimumContributionMinor) stop.reasons.push("Actual contribution after advertising is below the approved minimum.");
    if (content.criteria.stop.maximumCostPerOrderMinor !== null && input.spendComplete && input.spendMinor !== null && input.attributedOrders > 0 && BigInt(input.spendMinor) > BigInt(content.criteria.stop.maximumCostPerOrderMinor) * BigInt(input.attributedOrders)) stop.reasons.push("Actual advertising cost per attributed order exceeds the approved maximum.");
    stop.status = stop.reasons.length ? "breached" : !input.spendComplete || content.criteria.stop.minimumContributionMinor !== null && !input.contributionComplete || content.criteria.stop.maximumCostPerOrderMinor !== null && input.attributedOrders === 0 ? "incomplete" : "met";
  }
  const reviewRules = content.criteria.review, review: PaidCriterionResult = { status: reviewRules.afterHours === null && reviewRules.spendAtLeastMinor === null ? "not_set" : "waiting", reasons: [], recommendation: "Review the retained source evidence; this does not change the external campaign." };
  if (review.status !== "not_set") {
    if (reviewRules.afterHours !== null && elapsed !== null && elapsed >= reviewRules.afterHours) review.reasons.push("The approved elapsed-time review point has been reached.");
    if (reviewRules.spendAtLeastMinor !== null && input.spendMinor !== null && input.spendMinor >= reviewRules.spendAtLeastMinor) review.reasons.push("The approved spend review point has been reached.");
    review.status = review.reasons.length ? "met" : reviewRules.spendAtLeastMinor !== null && input.spendMinor === null ? "incomplete" : "waiting";
  }
  const increaseRules = content.criteria.increase, increase: PaidCriterionResult = { status: Object.values(increaseRules).every(value => value === null) ? "not_set" : "not_met", reasons: [], recommendation: "A met increase rule is a recommendation only. A larger cap requires a fresh exact approval before spending." };
  if (increase.status !== "not_set") {
    if (!input.spendComplete || !input.contributionComplete || input.contributionAfterMinor === null || increaseRules.maximumCostPerOrderMinor !== null && input.attributedOrders === 0) increase.status = "incomplete";
    else {
      const qualifies = (increaseRules.minimumContributionMinor === null || input.contributionAfterMinor >= increaseRules.minimumContributionMinor) && (increaseRules.minimumAttributedOrders === null || input.attributedOrders >= increaseRules.minimumAttributedOrders) && (increaseRules.maximumCostPerOrderMinor === null || input.spendMinor !== null && BigInt(input.spendMinor) <= BigInt(increaseRules.maximumCostPerOrderMinor) * BigInt(input.attributedOrders));
      increase.status = qualifies ? "met" : "not_met";
      if (qualifies) increase.reasons.push("The recorded complete campaign results meet the approved increase-review criteria; no budget was changed.");
    }
  }
  return { cap, stop, review, increase };
}
