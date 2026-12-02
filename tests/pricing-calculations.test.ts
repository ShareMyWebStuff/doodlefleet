import assert from "node:assert/strict";
import test from "node:test";
import { calcPricingLine, calculateBasket, checkLimits, MAX_PRICING_MONEY_MINOR, normalizePricingInputs, PricingCalculationError, type PricingBasketInput, type PricingBasketLine, type PricingInputs } from "../lib/pricing/calculations";

function inputs(overrides: Partial<PricingInputs> = {}): PricingInputs {
  return { currency: "GBP", itemPriceMinor: 0, discountMinor: 0, buyerDeliveryMinor: 0, productionCostMinor: 0, shippingCostMinor: 0, transactionFeeBps: 0, paymentFeeBps: 0, paymentFixedMinor: 0, listingFeeMinor: 0, otherCostMinor: 0, minNetItemPriceMinor: 0, maxDiscountBps: 10_000, targetContributionMinor: 0, feeBasis: "net_item_and_delivery", ...overrides };
}
const physical = () => inputs({ itemPriceMinor: 2000, discountMinor: 200, buyerDeliveryMinor: 300, productionCostMinor: 700, shippingCostMinor: 400, listingFeeMinor: 100, minNetItemPriceMinor: 1800, maxDiscountBps: 1000, targetContributionMinor: 900 });
const digital = () => inputs({ itemPriceMinor: 500, listingFeeMinor: 100, targetContributionMinor: 400 });
const line = (sku: string, pricing: PricingInputs, type: "physical" | "digital" = "physical", quantity = 1): PricingBasketLine => ({ sku, type, quantity, pricing });
const fails = (field?: string) => (error: unknown) => error instanceof PricingCalculationError && (!field || error.field === field);

test("PP-023 worked print and digital contributions are exactly 9, 4 and 13 in one mixed basket", () => {
  const print = calcPricingLine(physical(), { sku: "PRINT", type: "physical" });
  assert.equal(print.complete, true); assert.equal(print.contributionMinor, 900); assert.equal(print.meetsTarget, true); assert.deepEqual(print.breaches, []);
  assert.deepEqual([print.grossItemMinor, print.discountMinor, print.buyerDeliveryMinor, print.productionCostMinor, print.shippingCostMinor, print.feesMinor], [2000, 200, 300, 700, 400, 100]);
  const download = calcPricingLine(digital(), { sku: "DIGITAL", type: "digital" }); assert.equal(download.contributionMinor, 400);
  const basket = calculateBasket({ currency: "GBP", buyerDeliveryMinor: 300, paymentFixedMinor: 0, lines: [line("PRINT", physical()), line("DIGITAL", digital(), "digital")] });
  assert.equal(basket.complete, true); assert.equal(basket.contributionMinor, 1300); assert.deepEqual(basket.lines.map((item) => item.contributionMinor), [900, 400]); assert.deepEqual(basket.lines.map((item) => item.buyerDeliveryMinor), [300, 0]);
});

test("quantity multiplies unit costs while buyer-paid delivery and the fixed payment fee apply once", () => {
  const basket = calculateBasket({ currency: "GBP", buyerDeliveryMinor: 300, paymentFixedMinor: 101, lines: [line("PRINT", physical(), "physical", 2), line("DIGITAL", digital(), "digital", 3)] });
  assert.equal(basket.buyerDeliveryMinor, 300); assert.equal(basket.paymentFixedMinor, 101); assert.equal(basket.shippingCostMinor, 800); assert.equal(basket.productionCostMinor, 1400); assert.equal(basket.listingFeeMinor, 500);
  assert.deepEqual(basket.lines.map((item) => item.paymentFixedMinor), [71, 30]); assert.deepEqual(basket.lines.map((item) => item.contributionMinor), [1429, 1170]); assert.equal(basket.contributionMinor, 2599);
  // Per-profile delivery/fixed suggestions are intentionally not added again.
  const changed = calculateBasket({ currency: "GBP", buyerDeliveryMinor: 300, paymentFixedMinor: 101, lines: [line("PRINT", { ...physical(), buyerDeliveryMinor: 9999, paymentFixedMinor: 9999 }, "physical", 2), line("DIGITAL", { ...digital(), buyerDeliveryMinor: null, paymentFixedMinor: null }, "digital", 3)] });
  assert.equal(changed.contributionMinor, 2599); assert.equal(changed.complete, true);
});

test("explicit shared shipping and percentage-fee largest remainders reconcile to hand-calculated totals", () => {
  const pricing = inputs({ itemPriceMinor: 1000, productionCostMinor: 100, shippingCostMinor: 400, transactionFeeBps: 125, paymentFeeBps: 225, listingFeeMinor: 50 });
  const basket = calculateBasket({ currency: "GBP", buyerDeliveryMinor: 301, paymentFixedMinor: 101, lines: [{ ...line("A", pricing), shippingGroupKey: "one-agreed-parcel" }, { ...line("B", pricing, "physical", 2), shippingGroupKey: "one-agreed-parcel" }] });
  assert.deepEqual(basket.lines.map((item) => item.buyerDeliveryMinor), [100, 201]); assert.deepEqual(basket.lines.map((item) => item.shippingCostMinor), [133, 267]); assert.deepEqual(basket.lines.map((item) => item.paymentFixedMinor), [34, 67]);
  assert.deepEqual(basket.lines.map((item) => item.transactionFeeMinor), [14, 27]); assert.deepEqual(basket.lines.map((item) => item.paymentFeeMinor), [25, 49]); assert.deepEqual(basket.lines.map((item) => item.contributionMinor), [744, 1491]);
  assert.equal(basket.revenueMinor, 3301); assert.equal(basket.totalCostsMinor, 1066); assert.equal(basket.contributionMinor, 2235);
});

test("fractional percentage pennies round once per basket and stable ties follow submitted line order", () => {
  const pricing = inputs({ itemPriceMinor: 1, transactionFeeBps: 5000 });
  const basket = calculateBasket({ currency: "GBP", buyerDeliveryMinor: 0, paymentFixedMinor: 0, lines: [line("C", pricing), line("A", pricing), line("B", pricing)] });
  assert.deepEqual(basket.lines.map((item) => [item.sku, item.transactionFeeMinor]), [["C", 1], ["A", 1], ["B", 0]]); assert.equal(basket.transactionFeeMinor, 2); assert.equal(basket.contributionMinor, 1);
  assert.equal(calcPricingLine(pricing).transactionFeeMinor, 1); assert.deepEqual(calculateBasket({ currency: "GBP", buyerDeliveryMinor: 0, paymentFixedMinor: 0, lines: [line("C", pricing), line("A", pricing), line("B", pricing)] }), basket);
});

test("the merchant explicitly chooses whether percentage fees include buyer delivery", () => {
  const pricing = inputs({ itemPriceMinor: 1000, discountMinor: 100, buyerDeliveryMinor: 100, transactionFeeBps: 1000 });
  const item = calcPricingLine({ ...pricing, feeBasis: "net_item" }); const delivered = calcPricingLine({ ...pricing, feeBasis: "net_item_and_delivery" });
  assert.equal(item.transactionFeeMinor, 90); assert.equal(delivered.transactionFeeMinor, 100); assert.equal(item.contributionMinor, 910); assert.equal(delivered.contributionMinor, 900);
});

test("zero-priced lines use explicit quantity fallback without dividing by zero", () => {
  const basket = calculateBasket({ currency: "GBP", buyerDeliveryMinor: 1, paymentFixedMinor: 1, lines: [line("FREE-A", inputs()), line("FREE-B", inputs(), "physical", 2)] });
  assert.equal(basket.complete, true); assert.deepEqual(basket.lines.map((item) => item.buyerDeliveryMinor), [0, 1]); assert.deepEqual(basket.lines.map((item) => item.paymentFixedMinor), [0, 1]); assert.equal(basket.contributionMinor, 0);
  assert.equal(checkLimits(inputs({ itemPriceMinor: 0, discountMinor: 0, maxDiscountBps: 0 })).withinLimits, true);
});

test("unknown cost stays incomplete with its SKU/field while a declared zero is complete", () => {
  const unknown = calcPricingLine({ ...physical(), shippingCostMinor: null }, { sku: "PRINT" }); assert.equal(unknown.complete, false); assert.equal(unknown.contributionMinor, null); assert.ok(unknown.missing.some((field) => field.sku === "PRINT" && field.field === "shippingCostMinor"));
  const zero = calcPricingLine({ ...physical(), shippingCostMinor: 0 }, { sku: "PRINT" }); assert.equal(zero.complete, true); assert.equal(zero.contributionMinor, 1300);
  const target = calcPricingLine({ ...physical(), targetContributionMinor: null }, { sku: "PRINT" }); assert.equal(target.complete, false); assert.equal(target.contributionMinor, 900); assert.equal(target.meetsTarget, null); assert.ok(target.missing.some((field) => field.field === "targetContributionMinor"));
  const delivery = calcPricingLine({ ...physical(), buyerDeliveryMinor: null }, { sku: "PRINT" }); assert.ok(delivery.missing.some((field) => field.sku === "PRINT" && field.field === "buyerDeliveryMinor"));
});

test("guardrails compare exact basis-point fractions and floor boundaries without rounding a breach away", () => {
  const breached = checkLimits(inputs({ itemPriceMinor: 1999, discountMinor: 300, minNetItemPriceMinor: 1700, maxDiscountBps: 1500 }), { sku: "PRINT" });
  assert.equal(breached.complete, true); assert.equal(breached.withinLimits, false); assert.deepEqual(breached.breaches.map((breach) => [breach.code, breach.actualMinor, breach.limitMinor]), [["min_net_item_price", 1699, 1700], ["max_discount", 300, 299]]);
  const exact = checkLimits(inputs({ itemPriceMinor: 2000, discountMinor: 300, minNetItemPriceMinor: 1700, maxDiscountBps: 1500 })); assert.equal(exact.withinLimits, true);
  const unknown = checkLimits(inputs({ minNetItemPriceMinor: null })); assert.equal(unknown.complete, false); assert.equal(unknown.withinLimits, false);
});

test("under-target comparison and a negative contribution are visible rather than invented exception breaches", () => {
  const below = calcPricingLine({ ...physical(), targetContributionMinor: 1000 }); assert.equal(below.complete, true); assert.equal(below.meetsTarget, false); assert.deepEqual(below.breaches, []);
  const loss = calcPricingLine(inputs({ itemPriceMinor: 100, productionCostMinor: 1000 })); assert.equal(loss.contributionMinor, -900); assert.equal(loss.meetsTarget, false); assert.equal(loss.complete, true); assert.deepEqual(loss.breaches, []);
});

test("discounts above item price, fractional inputs, unsafe numbers and unsupported bounds are rejected", () => {
  assert.throws(() => calcPricingLine(inputs({ itemPriceMinor: 100, discountMinor: 101 })), fails("discountMinor"));
  for (const value of [0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, MAX_PRICING_MONEY_MINOR + 1, -1]) assert.throws(() => normalizePricingInputs({ ...inputs(), itemPriceMinor: value }), fails("itemPriceMinor"));
  assert.throws(() => normalizePricingInputs({ ...inputs(), paymentFeeBps: 10001 }), fails("paymentFeeBps")); assert.throws(() => normalizePricingInputs({ ...inputs(), transactionFeeBps: 1.5 }), fails("transactionFeeBps"));
  for (const quantity of [0, 1000, 1.1, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => calculateBasket({ currency: "GBP", buyerDeliveryMinor: 0, paymentFixedMinor: 0, lines: [line("A", inputs(), "physical", quantity)] }), fails("quantity"));
});

test("unrecorded defaults remain null, including fee basis, and no BigInt leaks into JSON results", () => {
  const normalized = normalizePricingInputs({ currency: "GBP" }); assert.equal(normalized.itemPriceMinor, null); assert.equal(normalized.listingFeeMinor, null); assert.equal(normalized.feeBasis, null);
  const calculation = calcPricingLine(normalized, { sku: "DRAFT" }); assert.equal(calculation.complete, false); assert.equal(calculation.contributionMinor, null); assert.ok(calculation.missing.every((field) => field.sku === "DRAFT")); assert.doesNotThrow(() => JSON.stringify(calculation));
  const basis = calcPricingLine({ ...inputs(), feeBasis: null }); assert.equal(basis.complete, false); assert.ok(basis.missing.some((field) => field.field === "feeBasis"));
});

test("currencies do not mix and digital physical costs must be explicitly zero", () => {
  assert.throws(() => calculateBasket({ currency: "GBP", buyerDeliveryMinor: 0, paymentFixedMinor: 0, lines: [line("A", inputs()), line("B", inputs({ currency: "EUR" }))] }), fails("currency"));
  assert.throws(() => normalizePricingInputs({ ...inputs(), currency: "JPY" }), fails("currency"));
  assert.throws(() => calcPricingLine(inputs({ productionCostMinor: 1 }), { type: "digital" }), fails());
  const unknown = calcPricingLine(inputs({ productionCostMinor: null, shippingCostMinor: null }), { type: "digital" }); assert.equal(unknown.complete, false); assert.equal(unknown.contributionMinor, null);
});

test("shipping combines only by explicit matching charge group, never merely similar line data", () => {
  const pricing = inputs({ itemPriceMinor: 1000, shippingCostMinor: 400 }); const plain = calculateBasket({ currency: "GBP", buyerDeliveryMinor: 0, paymentFixedMinor: 0, lines: [line("A", pricing), line("B", pricing)] }); assert.equal(plain.shippingCostMinor, 800);
  const shared: PricingBasketInput = { currency: "GBP", buyerDeliveryMinor: 0, paymentFixedMinor: 0, lines: [{ ...line("A", pricing), shippingGroupKey: "confirmed-parcel" }, { ...line("B", pricing), shippingGroupKey: "confirmed-parcel" }] }; assert.equal(calculateBasket(shared).shippingCostMinor, 400);
  assert.throws(() => calculateBasket({ ...shared, lines: [shared.lines[0], { ...shared.lines[1], pricing: { ...pricing, shippingCostMinor: 401 } }] }), fails("shippingGroupKey"));
  const unknown = calculateBasket({ ...shared, lines: [shared.lines[0], { ...shared.lines[1], pricing: { ...pricing, shippingCostMinor: null } }] }); assert.equal(unknown.shippingCostMinor, null); assert.equal(unknown.complete, false);
});

test("all permitted cap-sized products, sums and percentage weights remain safe integers", () => {
  const pricing = inputs({ itemPriceMinor: MAX_PRICING_MONEY_MINOR, productionCostMinor: MAX_PRICING_MONEY_MINOR, shippingCostMinor: MAX_PRICING_MONEY_MINOR, listingFeeMinor: MAX_PRICING_MONEY_MINOR, otherCostMinor: MAX_PRICING_MONEY_MINOR, transactionFeeBps: 10000, paymentFeeBps: 10000 });
  const basket = calculateBasket({ currency: "GBP", buyerDeliveryMinor: MAX_PRICING_MONEY_MINOR, paymentFixedMinor: MAX_PRICING_MONEY_MINOR, lines: Array.from({ length: 50 }, (_, index) => line(String(index), pricing, "physical", 999)) });
  assert.equal(basket.complete, true); for (const value of Object.values(basket.totals)) assert.equal(Number.isSafeInteger(value), true); assert.ok(basket.contributionMinor! < 0); assert.doesNotThrow(() => JSON.stringify(basket));
});

test("mixed quantities reconcile every basket field, preserve inputs and round each fee category correctly", () => {
  for (let run = 0; run < 40; run++) {
    const values: PricingBasketInput = { currency: "GBP", buyerDeliveryMinor: run * 7 + 1, paymentFixedMinor: run + 3, lines: Array.from({ length: run % 7 + 1 }, (_, index) => {
      const type = index % 2 ? "digital" : "physical";
      return { ...line(`SKU-${index}`, inputs({ itemPriceMinor: 5000 + run * 31 + index * 101, discountMinor: index * 13, productionCostMinor: type === "physical" ? 133 : 0, shippingCostMinor: type === "physical" ? 100 : 0, transactionFeeBps: 317 + index, paymentFeeBps: 211 + run, listingFeeMinor: 17, otherCostMinor: 3 }), type, index + 1), ...(type === "physical" ? { shippingGroupKey: "one-explicit-parcel" } : {}) };
    }) };
    const before = structuredClone(values), result = calculateBasket(values); assert.equal(result.complete, true); assert.deepEqual(values, before);
    for (const [field, total] of Object.entries(result.totals)) assert.equal(result.lines.reduce((sum, row) => sum + row[field as keyof typeof result.totals]!, 0), total);
    for (const row of result.lines) assert.equal(row.revenueMinor! - row.totalCostsMinor!, row.contributionMinor);
    const transactionNumerator = result.lines.reduce((sum, row, index) => sum + BigInt(row.netItemMinor! + row.buyerDeliveryMinor!) * BigInt(values.lines[index].pricing.transactionFeeBps!), 0n);
    assert.equal(result.transactionFeeMinor, Number((transactionNumerator + 5000n) / 10000n));
  }
});
