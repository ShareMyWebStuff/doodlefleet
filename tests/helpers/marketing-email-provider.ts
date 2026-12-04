import assert from "node:assert/strict";
import { MarketingEmailProviderError, type MarketingEmailProvider, type MarketingEmailReceipt, type MarketingEmailSendInput } from "../../lib/marketing-email/provider";

type Failure = "lost_response" | "temporary_before_send" | "rejected" | "unknown_exception";
/** Captures exact approved mail privately. No address or payload is logged,
 * no real recipient is contacted and deployment configuration cannot select it. */
export function fixtureMarketingEmailProvider(options: { now: () => Date; key?: string }) {
  const deliveries = new Map<string, MarketingEmailReceipt>(), inputs = new Map<string, MarketingEmailSendInput>(), calls: { operation: "send" | "find"; reference: string }[] = [];
  let failure: Failure | null = null, unknownLookup = false;
  const provider: MarketingEmailProvider = {
    key: options.key ?? "fixture-marketing-email", kind: "fixture", scopeFingerprint: "fixture-private-marketing-provider-scope", idempotencyWindowMs: 23 * 3_600_000,
    async send(input) {
      calls.push({ operation: "send", reference: input.reference }); assert.match(input.payloadHash, /^[a-f\d]{64}$/u); assert.ok(input.idempotencyKey);
      const next = failure; failure = null;
      if (next === "temporary_before_send" || next === "rejected") throw new MarketingEmailProviderError(next, "fixture_confirmed_no_message");
      if (next === "unknown_exception") throw new Error("fixture-private-recipient-and-provider-credential-body-must-not-be-logged");
      let receipt = deliveries.get(input.reference);
      if (receipt) { const original = inputs.get(input.reference)!; assert.equal(original.idempotencyKey, input.idempotencyKey); assert.equal(original.payloadHash, input.payloadHash); assert.deepEqual(original.payload, input.payload); }
      else { receipt = { messageId: "fixture-marketing-mail-" + (deliveries.size + 1), reference: input.reference, payloadHash: input.payloadHash, acceptedAt: options.now().toISOString(), providerStatus: "accepted" }; deliveries.set(input.reference, receipt); inputs.set(input.reference, structuredClone(input)); }
      if (next === "lost_response") throw new MarketingEmailProviderError("unknown", "fixture_response_lost");
      return { ...receipt };
    },
    async find(input) {
      calls.push({ operation: "find", reference: input.reference });
      if (unknownLookup) return { outcome: "unknown" };
      const receipt = deliveries.get(input.reference), original = inputs.get(input.reference);
      return receipt && original?.payloadHash === input.payloadHash && JSON.stringify(original.payload) === JSON.stringify(input.payload) ? { outcome: "found", receipt: { ...receipt } } : { outcome: "not_found" };
    },
  };
  return { provider, deliveries, inputs, calls, failNext(mode: Failure) { failure = mode; }, setUnknownLookup(value: boolean) { unknownLookup = value; }, sendCalls() { return calls.filter((call) => call.operation === "send").length; }, lookupCalls() { return calls.filter((call) => call.operation === "find").length; } };
}
