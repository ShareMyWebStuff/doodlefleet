import assert from "node:assert/strict";
import test from "node:test";
import { labourCostMinor, exactWorkloadSum, labourPercentage } from "../lib/service-workload/calculations";
import { workloadMoneyDivisor, workloadInputMinor, workloadMoneyInput } from "../lib/service-workload/money";

test("PP057 two hours at GBP30 is GBP60 and sixty percent of the separate GBP100 service fee", () => {
  const cost = exactWorkloadSum([60, 30, 30].map(minutes => labourCostMinor(minutes, 3000)));
  assert.equal(cost, 6000); assert.equal(labourPercentage(cost, 10000), 60);
});
test("PP057 explicit zero rates stay zero, missing values stay unknown and rounding uses integer minor units", () => {
  assert.equal(labourCostMinor(60, 0), 0); assert.equal(labourCostMinor(1, 3000), 50); assert.equal(labourCostMinor(30, 1), 1);
  assert.equal(labourPercentage(null, 10000), null); assert.equal(labourPercentage(6000, null), null); assert.equal(labourPercentage(0, 10000), 0); assert.equal(labourPercentage(6000, 0), null);
});
test("PP057 fractional, negative and overflowing internal cost inputs are rejected", () => {
  for (const [minutes, rate] of [[0.5, 3000], [-1, 3000], [60, -1], [60, 0.5]]) assert.throws(() => labourCostMinor(minutes, rate));
  assert.throws(() => labourCostMinor(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)); assert.throws(() => exactWorkloadSum([Number.MAX_SAFE_INTEGER, 1])); assert.throws(() => exactWorkloadSum([0.5]));
});
test("PP057 money controls preserve GBP, JPY and BHD precision without accepting fractional minor units", () => {
  assert.equal(workloadInputMinor("30.00", "GBP"), 3000); assert.equal(workloadMoneyInput(3000, "GBP"), "30.00");
  assert.equal(workloadMoneyDivisor("JPY"), 1); assert.equal(workloadInputMinor("30", "JPY"), 30); assert.equal(workloadMoneyInput(30, "JPY"), "30"); assert.throws(() => workloadInputMinor("30.5", "JPY"));
  assert.equal(workloadMoneyDivisor("BHD"), 1000); assert.equal(workloadInputMinor("30.001", "BHD"), 30001); assert.equal(workloadMoneyInput(30001, "BHD"), "30.001"); assert.throws(() => workloadInputMinor("30.0001", "BHD"));
  assert.throws(() => workloadInputMinor("30.001", "GBP")); assert.equal(workloadInputMinor("", "GBP"), null); assert.equal(workloadMoneyInput(null, "GBP"), "");
});
