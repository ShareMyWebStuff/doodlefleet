import assert from "node:assert/strict";
import test from "node:test";
import { classifySync, EtsySyncValidationError, syncDecisions, syncValue } from "../lib/etsy-sync/policy";

test("PP029 classifies zero stock, missing common evidence and three-way edits without title-based or truthy guesses", () => {
  assert.equal(classifySync(undefined, 0, 0), "no_baseline"); assert.equal(classifySync(0, 0, 0), "unchanged");
  assert.equal(classifySync(0, 1, 0), "local_changed"); assert.equal(classifySync(0, 0, 1), "remote_changed");
  assert.equal(classifySync(0, 1, 1), "both_same"); assert.equal(classifySync(0, 1, 2), "conflict"); assert.equal(classifySync(0, 0, 0, false), "unavailable");
  assert.equal(classifySync({ minor: 2400, currency: "GBP" }, { minor: 2500, currency: "GBP" }, { minor: 2600, currency: "GBP" }), "conflict");
  assert.equal(classifySync({ minor: 2400, currency: "GBP" }, { minor: 2400, currency: "USD" }, { minor: 2400, currency: "GBP" }), "local_changed");
});

test("PP029 accepts explicit field decisions and rejects hidden replacement values, duplicate fields and malformed money", () => {
  assert.deepEqual(syncDecisions([{ fieldKey: "description", choice: "merge", value: "Explicit reviewed wording", target: "local" }]), [{ fieldKey: "description", choice: "merge", value: "Explicit reviewed wording", target: "local" }]);
  for (const value of [[{ fieldKey: "description", choice: "accept_remote", value: "Unreviewed replacement" }], [{ fieldKey: "description", choice: "keep_local", ownerId: "forged" }], [{ fieldKey: "description", choice: "keep_local" }, { fieldKey: "description", choice: "accept_remote" }], [{ fieldKey: "description", choice: "automatic" }]]) assert.throws(() => syncDecisions(value), EtsySyncValidationError);
  assert.deepEqual(syncValue("price", { minor: 2600, currency: "GBP" }, "GBP"), { minor: 2600, currency: "GBP" }); assert.equal(syncValue("stock", 0), 0);
  for (const value of [{ minor: 26.5, currency: "GBP" }, { minor: 2600, currency: "USD" }, { minor: 2600, currency: "GBP", token: "hidden" }]) assert.throws(() => syncValue("price", value, "GBP"), EtsySyncValidationError);
});
