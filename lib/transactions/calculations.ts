import { isLedgerOnlyTransactionCategory, TRANSACTION_CATEGORIES, type ContributionComparison, type CurrencyContribution, type FinancialContributionPart, type TransactionCategory, type TransactionContribution, type TransactionSourceIssue } from "./source-policy";

export class TransactionCalculationError extends Error {
  constructor(readonly field: string, message: string) { super(message); this.name = "TransactionCalculationError"; }
}
export function transactionCategorySign(category: TransactionCategory) {
  return category === "tax" ? 0 : ["gross", "buyer_postage", "other_income", "payout_in"].includes(category) ? 1 : -1;
}
function checked(value: bigint) { if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) throw new TransactionCalculationError("amountMinor", "The financial total exceeds the supported exact integer range."); return Number(value); }
function sum(values: (number | null)[]): number | null { return values.some((value) => value === null) ? null : checked(values.reduce<bigint>((total, value) => total + BigInt(value!), 0n)); }
function key(part: FinancialContributionPart) { return JSON.stringify([part.orderId, part.category, part.lineId, part.componentKey ?? part.category]); }
function genericOrderForecast(part: FinancialContributionPart) { return part.lineId === null && part.category !== "reprint" && part.componentKey === `${part.category}:order`; }
function selectForecasts(values: FinancialContributionPart[], cutoff = Infinity) {
  const byScope = new Map<string, FinancialContributionPart[]>();
  for (const part of values.filter((part) => new Date(part.occurredAt).getTime() <= cutoff)) byScope.set(key(part), [...(byScope.get(key(part)) ?? []), part]);
  const selected = [...byScope.values()].map((rows) => [...rows].sort((left, right) => new Date(right.occurredAt).getTime() - new Date(left.occurredAt).getTime() || Number(right.amountMinor !== null) - Number(left.amountMinor !== null) || right.entryId.localeCompare(left.entryId))[0]);
  // A generic whole-order quote is an aggregate, not another per-line cost.
  // Distinct component keys (for example a fixed fee plus per-line fees) stay
  // additive unless an explicit aggregate for that category supersedes them.
  return selected.filter((part) => genericOrderForecast(part) || !selected.some((other) => genericOrderForecast(other) && other.orderId === part.orderId && other.category === part.category));
}
function matches(actual: FinancialContributionPart, estimate: FinancialContributionPart) {
  if (actual.category !== estimate.category || actual.orderId !== estimate.orderId) return false;
  // One case's actual replacement does not clear another case's expected cost.
  if (estimate.category === "reprint") return Boolean(actual.componentKey && actual.componentKey === estimate.componentKey);
  return actual.lineId === null || actual.lineId === estimate.lineId;
}

/** Exact integer contribution with explicit estimate substitution. Estimates
 * never become confirmed facts, and tax is shown without becoming earnings. */
export function calculateTransactionContribution(parts: FinancialContributionPart[], issues: TransactionSourceIssue[] = []): TransactionContribution {
  parts = parts.filter((part) => !isLedgerOnlyTransactionCategory(part.category) && (part.status !== "estimate" || part.active !== false));
  for (const part of parts) {
    if (!TRANSACTION_CATEGORIES.includes(part.category) || part.category === "supplier_charge") throw new TransactionCalculationError("category", "Break a combined supplier charge into its reconciled current allocation before calculating contribution.");
    if (!Number.isSafeInteger(part.divisor) || ![1, 10, 100, 1000, 10000].includes(part.divisor) || part.amountMinor === null && part.status !== "estimate" || part.amountMinor !== null && (!Number.isSafeInteger(part.amountMinor) || part.amountMinor < 0)) throw new TransactionCalculationError("amountMinor", "Use exact non-negative currency minor units; only an estimate may be unknown.");
  }
  const groups = new Map<string, FinancialContributionPart[]>();
  for (const part of parts) { const id = JSON.stringify([part.currency, part.divisor]); groups.set(id, [...(groups.get(id) ?? []), part]); }
  const currencies: CurrencyContribution[] = [];
  for (const rows of groups.values()) {
    const { currency, divisor } = rows[0], confirmed = rows.filter((part) => part.status === "confirmed"), allEstimates = rows.filter((row) => row.status === "estimate"), estimates = selectForecasts(allEstimates);
    const missing: CurrencyContribution["missing"] = [], comparisons: ContributionComparison[] = [];
    const unmatched: FinancialContributionPart[] = [];
    for (const example of estimates) {
      const actual = confirmed.filter((part) => matches(part, example));
      if (!actual.length) {
        unmatched.push(example);
        if (example.required !== false) missing.push({ category: example.category, lineId: example.lineId, componentKey: example.componentKey ?? example.category, reference: example.reference, reason: `Confirm ${example.category.replaceAll("_", " ")} for this ${example.lineId ? "purchased line" : "order"}; an estimate is not an incurred amount.` });
      }
    }
    // Compare each actual scope once. An order-wide bill can cover several
    // line estimates; its amount is not repeated against every line.
    const compared = new Set<string>();
    for (const actual of confirmed) {
      const categoryActuals = confirmed.filter((part) => part.orderId === actual.orderId && part.category === actual.category && (actual.category !== "reprint" || part.componentKey === actual.componentKey));
      const earliest = Math.min(...categoryActuals.map((part) => new Date(part.occurredAt).getTime())), baseline = selectForecasts(allEstimates.filter((part) => part.orderId === actual.orderId && part.category === actual.category && (actual.category !== "reprint" || part.componentKey === actual.componentKey)), earliest);
      const aggregate = actual.category !== "reprint" && (categoryActuals.some((part) => part.lineId === null) || baseline.some(genericOrderForecast));
      const id = JSON.stringify([actual.orderId, actual.category, aggregate ? "category-total" : actual.lineId, actual.category === "reprint" ? actual.componentKey : null]);
      if (compared.has(id)) continue;
      compared.add(id);
      const actualScope = aggregate ? categoryActuals : categoryActuals.filter((part) => part.lineId === actual.lineId), cutoff = Math.min(...actualScope.map((part) => new Date(part.occurredAt).getTime()));
      const estimateScope = selectForecasts(allEstimates.filter((part) => part.orderId === actual.orderId && part.category === actual.category), cutoff).filter((part) => aggregate ? part.category !== "reprint" : actualScope.some((candidate) => matches(candidate, part))), estimateMinor = sum(estimateScope.map((part) => part.amountMinor)), actualMinor = sum(actualScope.map((part) => part.amountMinor))!;
      const covered = estimateScope.every((part) => actualScope.some((candidate) => matches(candidate, part)));
      if (estimateScope.length) comparisons.push({ category: actual.category, lineId: aggregate ? null : actual.lineId, componentKey: aggregate ? `${actual.category}:order` : actual.componentKey ?? actual.category, estimateMinor, actualMinor, differenceMinor: estimateMinor === null || !covered ? null : actualMinor - estimateMinor });
    }
    const categories = TRANSACTION_CATEGORIES.filter((category) => category !== "supplier_charge" && rows.some((part) => part.category === category)).map((category) => {
      const categoryActuals = confirmed.filter((part) => part.category === category), actual = sum(categoryActuals.map((part) => part.amountMinor))!, estimated = selectForecasts(allEstimates.filter((part) => part.category === category), categoryActuals.length ? Math.min(...categoryActuals.map((part) => new Date(part.occurredAt).getTime())) : Infinity), estimateMinor = estimated.length ? sum(estimated.map((part) => part.amountMinor)) : null, unmatchedCategory = unmatched.filter((part) => part.category === category), remaining = sum(unmatchedCategory.map((part) => part.amountMinor));
      const partialAggregate = unmatchedCategory.some((part) => genericOrderForecast(part) && categoryActuals.some((candidate) => candidate.orderId === part.orderId));
      return { category, confirmedMinor: actual, estimateMinor, effectiveMinor: remaining === null || partialAggregate ? null : actual + remaining, differenceMinor: estimated.length && estimateMinor !== null && categoryActuals.length && estimated.every((part) => categoryActuals.some((candidate) => matches(candidate, part))) ? actual - estimateMinor : null };
    });
    const confirmedMinor = checked(confirmed.reduce((total, part) => total + BigInt(part.amountMinor!) * BigInt(transactionCategorySign(part.category)), 0n)), provisional = categories.map((row) => row.effectiveMinor === null && transactionCategorySign(row.category) !== 0 ? null : (row.effectiveMinor ?? 0) * transactionCategorySign(row.category)), provisionalMinor = sum(provisional);
    const relevantIssues = issues.some((issue) => issue.blocking !== false && (!issue.currency || issue.currency === currency)), mixedDivisors = [...groups.values()].some((other) => other[0].currency === currency && other[0].divisor !== divisor);
    currencies.push({ currency, divisor, confirmedMinor, provisionalMinor, complete: missing.length === 0 && !relevantIssues && !mixedDivisors, missing, categories, comparisons, taxMinor: sum(confirmed.filter((part) => part.category === "tax").map((part) => part.amountMinor))!, entryCount: new Set(rows.map((part) => part.entryId)).size });
  }
  currencies.sort((left, right) => left.currency.localeCompare(right.currency) || left.divisor - right.divisor);
  return { currencies, complete: currencies.length > 0 && !issues.some((issue) => issue.blocking !== false) && currencies.every((row) => row.complete) };
}
