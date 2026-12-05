import assert from "node:assert/strict";
import test from "node:test";
import { assessmentContent, planContent } from "../lib/supplier-fallback/data";
import { emptyFallbackAssessment, emptyFallbackPlan } from "../lib/supplier-fallback/policy";
const variantId = "11111111-1111-4111-8111-111111111111";
test("PP060 candidate costs preserve an explicit zero separately from a missing quotation", () => {
  const input = { ...emptyFallbackAssessment, name: "Recorded candidate", intendedUse: "A3 GB contingency", variantIds: [variantId], markets: ["GB"], costs: { itemMinor: 1200, deliveryMinor: 0, currency: "GBP" }, fileRequirements: "Exact approved A3 PNG", deliveryTerms: "Merchant-confirmed delivery", exceptionTerms: "Manual resolution only", capabilities: [{ name: "A3 print", statement: "Candidate statement", source: "Operator-entered source" }] };
  assert.equal(assessmentContent(input).costs.deliveryMinor, 0); assert.equal(assessmentContent({ ...input, costs: { ...input.costs, deliveryMinor: null } }).costs.deliveryMinor, null);
  assert.throws(() => assessmentContent({ ...input, costs: { ...input.costs, deliveryMinor: -1 } })); assert.throws(() => assessmentContent({ ...input, capabilities: [...input.capabilities, ...input.capabilities] }));
});
test("PP060 fallback quantities are positive whole copies and trial checks keep their explicit outcome", () => {
  const input = { ...emptyFallbackPlan, reason: "A3 outage", maxQuantity: 1, deliveryTerms: "GBP5 GB delivery", exceptionTerms: "Stop on uncertainty", ownerId: "fixture-operator", trialRequired: true, trialFailureAction: "Hold and assign a correction", requiredChecks: [{ name: "File dimensions", status: "not_checked", evidence: "" }] };
  assert.equal(planContent(input).requiredChecks[0].status, "not_checked"); for (const maximum of [0, -1, 0.5]) assert.throws(() => planContent({ ...input, maxQuantity: maximum })); assert.throws(() => planContent({ ...input, requiredChecks: [{ name: "File", status: "approved", evidence: "Not an allowed check state" }] }));
});
