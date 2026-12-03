import assert from "node:assert/strict";
import test from "node:test";
import { readinessFields, readinessText, readinessTime, OrderReadinessValidationError } from "../lib/order-readiness/policy";

test("PP032 preserves explicit buyer wording while refusing malformed evidence and untrusted readiness fields", () => {
  assert.equal(readinessText("  \u00c9lodie-Rose  ", "buyer wording"), "\u00c9lodie-Rose"); assert.equal(readinessText("", "optional field", 20, true), "");
  for (const value of ["", "\u0000private", "a".repeat(21), {}, null]) assert.throws(() => readinessText(value, "evidence", 20), OrderReadinessValidationError);
  assert.deepEqual(readinessFields({ requestKey: "reviewed-request" }, ["requestKey"]), { requestKey: "reviewed-request" });
  for (const field of ["ready", "resolved", "ownerId", "workspaceId", "actorId", "paymentStatus"]) assert.throws(() => readinessFields({ requestKey: "reviewed-request", [field]: true }, ["requestKey"]));
});

test("PP032 buyer approval evidence uses a precise timestamp with a timezone", () => {
  assert.equal(readinessTime("2026-12-03T12:00:00.000Z", "approvedAt").toISOString(), "2026-12-03T12:00:00.000Z");
  assert.equal(readinessTime("2026-12-03T13:00:00+01:00", "approvedAt").toISOString(), "2026-12-03T12:00:00.000Z");
  for (const value of ["2026-12-03", "2026-12-03T12:00:00", "not a time", 1796299200000, null]) assert.throws(() => readinessTime(value, "approvedAt"), OrderReadinessValidationError);
});
