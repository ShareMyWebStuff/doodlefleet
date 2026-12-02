// Isomorphic, dependency-free arithmetic. Every monetary result is an integer
// minor-unit amount; BigInt is used only internally and never leaves a result.
export const PRICING_CURRENCIES = ["GBP", "EUR", "USD", "CAD", "AUD"] as const;
export type PricingCurrency = typeof PRICING_CURRENCIES[number];
export type PricingFeeBasis = "net_item" | "net_item_and_delivery";
export const MAX_PRICING_MONEY_MINOR = 1_000_000_000;
export const MAX_PRICING_QUANTITY = 999;
export const MAX_PRICING_BASKET_LINES = 50;
export const MAX_PRICING_BASIS_POINTS = 10_000;
export const PRICING_CALCULATOR_VERSION = "pricing-v1-integer-largest-remainder";

export type PricingInputs = {
  currency: PricingCurrency;
  itemPriceMinor: number | null;
  discountMinor: number | null;
  buyerDeliveryMinor: number | null;
  productionCostMinor: number | null;
  shippingCostMinor: number | null;
  transactionFeeBps: number | null;
  paymentFeeBps: number | null;
  paymentFixedMinor: number | null;
  listingFeeMinor: number | null;
  otherCostMinor: number | null;
  minNetItemPriceMinor: number | null;
  maxDiscountBps: number | null;
  targetContributionMinor: number | null;
  feeBasis: PricingFeeBasis | null;
};
export type PricingMissingField = { sku: string | null; field: string; label: string };
export type PricingLimitBreach = {
  sku: string | null; code: "min_net_item_price" | "max_discount";
  field: "minNetItemPriceMinor" | "maxDiscountBps";
  actualMinor: number; limitMinor: number; message: string;
};
export type PricingLimitCheck = { complete: boolean; withinLimits: boolean; missing: PricingMissingField[]; breaches: PricingLimitBreach[] };
export type PricingTotals = {
  grossItemMinor: number | null; requestedDiscountMinor: number | null; discountMinor: number | null;
  netItemMinor: number | null; buyerDeliveryMinor: number | null; revenueMinor: number | null;
  productionCostMinor: number | null; shippingCostMinor: number | null; transactionFeeMinor: number | null;
  paymentFeeMinor: number | null; paymentFixedMinor: number | null; listingFeeMinor: number | null;
  otherCostMinor: number | null; feesMinor: number | null; totalCostsMinor: number | null;
  contributionMinor: number | null;
};
export type PricingLineCalculation = PricingTotals & {
  id: string; sku: string; type: "physical" | "digital"; quantity: number; currency: PricingCurrency;
  complete: boolean; missing: PricingMissingField[]; breaches: PricingLimitBreach[]; limits: PricingLimitCheck;
  netItemPerUnitMinor: number | null;
  targetContributionMinor: number | null; meetsTarget: boolean | null;
};
export type PricingLineResult = PricingLineCalculation;
export type PricingBasketLine = {
  id?: string; sku: string; type: "physical" | "digital"; quantity: number; pricing: PricingInputs;
  shippingGroupKey?: string | null;
};
export type PricingBasketInput = {
  currency: PricingCurrency; buyerDeliveryMinor: number | null; paymentFixedMinor: number | null;
  lines: PricingBasketLine[];
};
export type PricingBasketCalculation = PricingTotals & {
  calculatorVersion: string; currency: PricingCurrency; complete: boolean;
  missing: PricingMissingField[]; breaches: PricingLimitBreach[]; lines: PricingLineCalculation[];
  totals: PricingTotals;
  allocation: { buyerDelivery: string; paymentFixed: string; sharedShipping: string; feeRounding: string };
};
export type PricingBasketResult = PricingBasketCalculation;
export class PricingCalculationError extends Error {
  readonly status = 400;
  constructor(readonly field: string, message: string) { super(message); this.name = "PricingCalculationError"; }
}
const fields = ["itemPriceMinor", "discountMinor", "buyerDeliveryMinor", "productionCostMinor", "shippingCostMinor", "transactionFeeBps", "paymentFeeBps", "paymentFixedMinor", "listingFeeMinor", "otherCostMinor", "minNetItemPriceMinor", "maxDiscountBps", "targetContributionMinor"] as const;
const rateFields = new Set<string>(["transactionFeeBps", "paymentFeeBps", "maxDiscountBps"]);
const labels: Record<typeof fields[number] | "feeBasis", string> = {
  itemPriceMinor: "Item price", discountMinor: "Discount", buyerDeliveryMinor: "Buyer-paid delivery",
  productionCostMinor: "Production cost", shippingCostMinor: "Supplier shipping cost",
  transactionFeeBps: "Transaction fee rate", paymentFeeBps: "Payment fee rate", paymentFixedMinor: "Fixed order payment fee",
  listingFeeMinor: "Per-unit listing fee", otherCostMinor: "Other per-unit cost",
  minNetItemPriceMinor: "Minimum net item price", maxDiscountBps: "Maximum discount", targetContributionMinor: "Target contribution", feeBasis: "Percentage-fee basis",
};
function object(value: unknown, allowed: readonly string[], field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Object.keys(value).some((key) => !allowed.includes(key))) throw new PricingCalculationError(field, "Provide only the supported pricing fields.");
  return value as Record<string, unknown>;
}
function integer(value: unknown, field: string, maximum = MAX_PRICING_MONEY_MINOR, minimum = 0) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum) throw new PricingCalculationError(field, `Use an integer ${field} from ${minimum} to ${maximum}.`);
  return value;
}
function nullable(value: unknown, field: string, maximum = MAX_PRICING_MONEY_MINOR): number | null { return value === null || value === undefined ? null : integer(value, field, maximum); }
export function normalizePricingCurrency(value: unknown): PricingCurrency {
  if (typeof value !== "string" || !(PRICING_CURRENCIES as readonly string[]).includes(value)) throw new PricingCalculationError("currency", "Use one supported two-decimal currency: GBP, EUR, USD, CAD or AUD.");
  return value as PricingCurrency;
}
export function normalizePricingInputs(value: unknown): PricingInputs {
  const input = object(value, ["currency", "feeBasis", ...fields], "inputs");
  const currency = normalizePricingCurrency(input.currency);
  if (input.feeBasis !== undefined && input.feeBasis !== null && input.feeBasis !== "net_item" && input.feeBasis !== "net_item_and_delivery") throw new PricingCalculationError("feeBasis", "Choose net item revenue, or net item revenue plus buyer-paid delivery, as the percentage-fee basis.");
  const normalized = { currency, ...Object.fromEntries(fields.map((field) => [field, nullable(input[field], field, rateFields.has(field) ? MAX_PRICING_BASIS_POINTS : MAX_PRICING_MONEY_MINOR)])), feeBasis: input.feeBasis ?? null } as PricingInputs;
  if (normalized.itemPriceMinor !== null && normalized.discountMinor !== null && normalized.discountMinor > normalized.itemPriceMinor) throw new PricingCalculationError("discountMinor", "The item discount cannot exceed its item price.");
  return normalized;
}
function safe(value: bigint, field: string) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) throw new PricingCalculationError(field, "This calculation exceeds the supported safe integer range. Reduce quantities or monetary inputs.");
  return Number(value);
}
function sum(values: (number | null)[], field: string): number | null { return values.some((value) => value === null) ? null : safe(values.reduce<bigint>((total, value) => total + BigInt(value!), 0n), field); }
function multiply(value: number | null, quantity: number, field: string) { return value === null ? null : safe(BigInt(value) * BigInt(quantity), field); }
function missing(sku: string | null, field: keyof typeof labels): PricingMissingField { return { sku, field, label: labels[field] }; }
export function checkLimits(value: PricingInputs, context: { sku?: string } = {}): PricingLimitCheck {
  const input = normalizePricingInputs(value); const sku = context.sku ?? null;
  const absent = (["itemPriceMinor", "discountMinor", "minNetItemPriceMinor", "maxDiscountBps"] as const).filter((field) => input[field] === null).map((field) => missing(sku, field));
  const breaches: PricingLimitBreach[] = [];
  if (input.itemPriceMinor !== null && input.discountMinor !== null) {
    const net = input.itemPriceMinor - input.discountMinor;
    if (input.minNetItemPriceMinor !== null && net < input.minNetItemPriceMinor) breaches.push({ sku, code: "min_net_item_price", field: "minNetItemPriceMinor", actualMinor: net, limitMinor: input.minNetItemPriceMinor, message: "The net item price is below the recorded merchant floor." });
    if (input.maxDiscountBps !== null && BigInt(input.discountMinor) * 10_000n > BigInt(input.itemPriceMinor) * BigInt(input.maxDiscountBps)) breaches.push({ sku, code: "max_discount", field: "maxDiscountBps", actualMinor: input.discountMinor, limitMinor: safe(BigInt(input.itemPriceMinor) * BigInt(input.maxDiscountBps) / 10_000n, "discount limit"), message: "The discount exceeds the recorded merchant limit." });
  }
  return { complete: absent.length === 0, withinLimits: absent.length === 0 && breaches.length === 0, missing: absent, breaches };
}

export function calcPricingLine(value: PricingInputs, context: { sku?: string; type?: "physical" | "digital"; quantity?: number } = {}): PricingLineCalculation {
  const pricing = normalizePricingInputs(value);
  const result = calculateBasket({ currency: pricing.currency, buyerDeliveryMinor: pricing.buyerDeliveryMinor, paymentFixedMinor: pricing.paymentFixedMinor, lines: [{ id: "line-1", sku: context.sku ?? "Item", type: context.type ?? "physical", quantity: context.quantity ?? 1, pricing }] }).lines[0];
  return { ...result, missing: result.missing.map((field) => ({ ...field, sku: result.sku })) };
}

const totalFields: (keyof PricingTotals)[] = ["grossItemMinor", "requestedDiscountMinor", "discountMinor", "netItemMinor", "buyerDeliveryMinor", "revenueMinor", "productionCostMinor", "shippingCostMinor", "transactionFeeMinor", "paymentFeeMinor", "paymentFixedMinor", "listingFeeMinor", "otherCostMinor", "feesMinor", "totalCostsMinor", "contributionMinor"];
const perLineRequired = [...fields.filter((field) => field !== "buyerDeliveryMinor" && field !== "paymentFixedMinor"), "feeBasis"] as const;
function text(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 200 || /[\u0000-\u001f\u007f]/u.test(value)) throw new PricingCalculationError(field, `Provide a short ${field} without control characters.`);
  return value.trim().normalize("NFC");
}
function normalizeBasket(value: unknown): Omit<PricingBasketInput, "lines"> & { lines: (PricingBasketLine & { id: string })[] } {
  const input = object(value, ["currency", "buyerDeliveryMinor", "paymentFixedMinor", "lines"], "basket");
  const currency = normalizePricingCurrency(input.currency);
  if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > MAX_PRICING_BASKET_LINES) throw new PricingCalculationError("lines", `Choose 1 to ${MAX_PRICING_BASKET_LINES} basket lines.`);
  const lines = input.lines.map((value, index): PricingBasketLine & { id: string } => {
    const row = object(value, ["id", "sku", "type", "quantity", "pricing", "shippingGroupKey"], `lines.${index}`);
    const id = row.id === undefined ? `line-${index + 1}` : text(row.id, "line ID");
    const sku = text(row.sku, "SKU");
    if (row.type !== "physical" && row.type !== "digital") throw new PricingCalculationError(`lines.${index}.type`, "Choose a physical or digital line type.");
    const pricing = normalizePricingInputs(row.pricing);
    if (pricing.currency !== currency) throw new PricingCalculationError("currency", "Every basket line must use the same currency. Currency conversion is a separate workflow.");
    if (row.type === "digital" && ((pricing.productionCostMinor !== null && pricing.productionCostMinor !== 0) || (pricing.shippingCostMinor !== null && pricing.shippingCostMinor !== 0))) throw new PricingCalculationError(`lines.${index}.productionCostMinor`, "A digital line must explicitly record zero physical production and supplier shipping costs.");
    const shippingGroupKey = row.shippingGroupKey === undefined || row.shippingGroupKey === null || row.shippingGroupKey === "" ? null : text(row.shippingGroupKey, "shipping group key");
    return { id, sku, type: row.type, quantity: integer(row.quantity, "quantity", MAX_PRICING_QUANTITY, 1), pricing, shippingGroupKey };
  });
  if (new Set(lines.map((line) => line.id)).size !== lines.length) throw new PricingCalculationError("id", "Each basket line needs a distinct line ID.");
  return { currency, buyerDeliveryMinor: nullable(input.buyerDeliveryMinor, "buyerDeliveryMinor"), paymentFixedMinor: nullable(input.paymentFixedMinor, "paymentFixedMinor"), lines };
}

// Allocate whole minor units. Equal remainders resolve in submitted line order.
function distribute(total: number, weights: bigint[]): number[] {
  if (!weights.length || weights.some((weight) => weight < 0n)) throw new PricingCalculationError("allocation", "Provide nonnegative allocation weights.");
  const denominator = weights.reduce((left, right) => left + right, 0n);
  if (denominator <= 0n) throw new PricingCalculationError("allocation", "At least one allocation weight must be positive.");
  const numerator = weights.map((weight) => BigInt(total) * weight);
  const result = numerator.map((value) => value / denominator);
  const order = numerator.map((value, index) => ({ index, remainder: value % denominator })).sort((left, right) => left.remainder === right.remainder ? left.index - right.index : left.remainder > right.remainder ? -1 : 1);
  const remaining = BigInt(total) - result.reduce((left, right) => left + right, 0n);
  for (let index = 0; index < Number(remaining); index++) result[order[index].index] += 1n;
  return result.map((value) => safe(value, "allocation"));
}
function allocate(total: number | null, indices: number[], weights: (number | null)[], fallback: number[], count: number): (number | null)[] {
  const result: (number | null)[] = Array(count).fill(0);
  if (total === null) { for (const index of indices) result[index] = null; return result; }
  if (total === 0) return result;
  if (indices.length === 1) { result[indices[0]] = total; return result; }
  if (indices.some((index) => weights[index] === null)) { for (const index of indices) result[index] = null; return result; }
  const selected = indices.map((index) => BigInt(weights[index]!));
  const allocation = distribute(total, selected.some((weight) => weight > 0n) ? selected : indices.map((index) => BigInt(fallback[index])));
  indices.forEach((index, position) => { result[index] = allocation[position]; });
  return result;
}
function percentageFees(numerators: (bigint | null)[]): (number | null)[] {
  if (numerators.some((value) => value === null)) return numerators.map((value) => value === 0n ? 0 : null);
  const values = numerators as bigint[];
  const total = (values.reduce((left, right) => left + right, 0n) + 5_000n) / 10_000n;
  const result = values.map((value) => value / 10_000n);
  const order = values.map((value, index) => ({ index, remainder: value % 10_000n })).sort((left, right) => left.remainder === right.remainder ? left.index - right.index : left.remainder > right.remainder ? -1 : 1);
  const remaining = total - result.reduce((left, right) => left + right, 0n);
  for (let index = 0; index < Number(remaining); index++) result[order[index].index] += 1n;
  return result.map((value) => safe(value, "percentage fee"));
}

export function calculateBasket(value: PricingBasketInput): PricingBasketCalculation {
  const basket = normalizeBasket(value); const { lines } = basket; const count = lines.length;
  const indices = lines.map((_, index) => index), quantities = lines.map((line) => line.quantity);
  const netUnit = lines.map(({ pricing }) => pricing.itemPriceMinor === null || pricing.discountMinor === null ? null : pricing.itemPriceMinor - pricing.discountMinor);
  const net = netUnit.map((value, index) => multiply(value, quantities[index], "net item revenue"));
  const physical = indices.filter((index) => lines[index].type === "physical");
  const delivery = allocate(basket.buyerDeliveryMinor, physical.length ? physical : indices, net, quantities, count);
  const fixed = allocate(basket.paymentFixedMinor, indices, net, quantities, count);
  const shipping: (number | null)[] = lines.map(({ pricing, quantity }) => multiply(pricing.shippingCostMinor, quantity, "supplier shipping cost"));
  const groups = new Map<string, number[]>();
  lines.forEach((line, index) => { if (line.shippingGroupKey) groups.set(line.shippingGroupKey, [...(groups.get(line.shippingGroupKey) ?? []), index]); });
  for (const [key, group] of groups) {
    const known = group.map((index) => lines[index].pricing.shippingCostMinor).filter((value) => value !== null);
    if (new Set(known).size > 1) throw new PricingCalculationError("shippingGroupKey", `Shipping group ${key} must declare one equal supplier shipping charge in the same currency.`);
    const amount = known.length === group.length ? known[0] : null;
    const allocation = allocate(amount, group, quantities, quantities, count);
    for (const index of group) shipping[index] = allocation[index];
  }
  const feeBase = lines.map(({ pricing }, index) => pricing.feeBasis === "net_item" ? net[index] : pricing.feeBasis === "net_item_and_delivery" ? sum([net[index], delivery[index]], "fee basis") : null);
  const percentage = (field: "transactionFeeBps" | "paymentFeeBps") => percentageFees(lines.map(({ pricing }, index) => pricing[field] === null ? null : pricing[field] === 0 ? 0n : feeBase[index] === null ? null : BigInt(feeBase[index]!) * BigInt(pricing[field]!)));
  const transaction = percentage("transactionFeeBps"), payment = percentage("paymentFeeBps");
  const globalMissing: PricingMissingField[] = [
    ...(basket.buyerDeliveryMinor === null ? [missing(null, "buyerDeliveryMinor")] : []),
    ...(basket.paymentFixedMinor === null ? [missing(null, "paymentFixedMinor")] : []),
  ];
  const calculated: PricingLineCalculation[] = lines.map((line, index) => {
    const { pricing, quantity, sku } = line;
    const absent = perLineRequired.filter((field) => pricing[field] === null).map((field) => missing(sku, field));
    const limits = checkLimits(pricing, { sku });
    const grossItemMinor = multiply(pricing.itemPriceMinor, quantity, "gross item revenue"), discountMinor = multiply(pricing.discountMinor, quantity, "discount");
    const productionCostMinor = multiply(pricing.productionCostMinor, quantity, "production cost"), listingFeeMinor = multiply(pricing.listingFeeMinor, quantity, "listing fee"), otherCostMinor = multiply(pricing.otherCostMinor, quantity, "other cost");
    const revenueMinor = sum([net[index], delivery[index]], "revenue"), feesMinor = sum([transaction[index], payment[index], fixed[index], listingFeeMinor], "fees");
    const totalCostsMinor = sum([productionCostMinor, shipping[index], feesMinor, otherCostMinor], "total cost");
    const contributionMinor = revenueMinor === null || totalCostsMinor === null ? null : safe(BigInt(revenueMinor) - BigInt(totalCostsMinor), "contribution");
    const targetContributionMinor = multiply(pricing.targetContributionMinor, quantity, "target contribution");
    const ownMissing = [...absent, ...globalMissing];
    return {
      id: line.id, sku, type: line.type, quantity, currency: basket.currency, complete: ownMissing.length === 0 && contributionMinor !== null,
      missing: ownMissing, breaches: limits.breaches, limits, netItemPerUnitMinor: netUnit[index],
      grossItemMinor, requestedDiscountMinor: discountMinor, discountMinor, netItemMinor: net[index], buyerDeliveryMinor: delivery[index], revenueMinor,
      productionCostMinor, shippingCostMinor: shipping[index], transactionFeeMinor: transaction[index], paymentFeeMinor: payment[index], paymentFixedMinor: fixed[index], listingFeeMinor,
      otherCostMinor, feesMinor, totalCostsMinor, contributionMinor, targetContributionMinor,
      meetsTarget: contributionMinor === null || targetContributionMinor === null ? null : contributionMinor >= targetContributionMinor,
    };
  });
  const totals = Object.fromEntries(totalFields.map((field) => [field, sum(calculated.map((line) => line[field]), field)])) as PricingTotals;
  const allMissing = [...globalMissing, ...calculated.flatMap((line) => line.missing.filter((field) => field.sku !== null))];
  return {
    ...totals, totals, calculatorVersion: PRICING_CALCULATOR_VERSION, currency: basket.currency,
    complete: allMissing.length === 0 && calculated.every((line) => line.complete), missing: allMissing,
    breaches: calculated.flatMap((line) => line.breaches), lines: calculated,
    allocation: {
      buyerDelivery: "Net item revenue across physical lines, or all lines if digital-only; quantity fallback when eligible net revenue is zero.",
      paymentFixed: "Net item revenue across all lines; quantity fallback when net revenue is zero.",
      sharedShipping: "An explicit group with equal declared charges pays once, allocated by quantity; ungrouped shipping is per unit.",
      feeRounding: "Transaction and payment percentage categories each round half-up once per basket; largest remainder uses submitted line order for ties.",
    },
  };
}
