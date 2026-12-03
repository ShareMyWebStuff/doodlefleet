import assert from "node:assert/strict";
import test from "node:test";
import { pilotMoneyMinor, pilotFields, PilotRunValidationError } from "../lib/pilot-runs/policy";

test("PP045 compares provider receipt totals with authorised spend using exact currency minor units", () => {
  assert.equal(pilotMoneyMinor({ amount: "4000", divisor: 100, currency: "GBP" }, "GBP"), 4000);
  assert.equal(pilotMoneyMinor({ amount: "40", divisor: 1, currency: "GBP" }, "GBP"), 4000);
  assert.equal(pilotMoneyMinor({ amount: "0", divisor: 100, currency: "GBP" }, "GBP"), 0);
  assert.equal(pilotMoneyMinor({ amount: "75", divisor: 1, currency: "JPY" }, "JPY"), 75);
  for (const amount of ["-1", "1.2", "1e9", "90071992547409920000"]) assert.equal(pilotMoneyMinor({ amount, divisor: 100, currency: "GBP" }, "GBP"), null);
  for (const divisor of [0, -1, 2.5, Number.NaN]) assert.equal(pilotMoneyMinor({ amount: "100", divisor, currency: "GBP" }, "GBP"), null);
  assert.equal(pilotMoneyMinor({ amount: "1", divisor: 3, currency: "GBP" }, "GBP"), null, "Fractional minor units require reconciliation rather than rounding under a cap.");
  assert.equal(pilotMoneyMinor({ amount: "40", divisor: 1, currency: "USD" }, "GBP"), null);
  assert.equal(pilotMoneyMinor({ amount: 4000, divisor: 100, currency: "GBP" }, "GBP"), null, "The provider contract uses decimal integer strings.");
});

test("PP045 rejects caller-supplied outcome and origin labels on completion", () => {
  for (const field of ["mode", "passed", "origin", "live", "supplierAccepted"]) assert.throws(() => pilotFields({ confirmed: true, [field]: true }, ["confirmed", "fingerprint", "requestKey"]), (error: unknown) => error instanceof PilotRunValidationError && error.field === "form");
});
