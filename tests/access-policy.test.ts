import assert from "node:assert/strict";
import test from "node:test";

import { AccessDeniedError, assertSellerActor } from "../lib/auth/access-policy";

test("only an explicitly assigned, verified seller can use seller data operations", () => {
  assert.doesNotThrow(() => assertSellerActor({ id: "seller-a", role: "seller", emailVerified: true }));
  for (const actor of [
    { id: "platform-admin", role: "admin", emailVerified: true },
    { id: "unknown-role", role: "user", emailVerified: true },
    { id: "multiple-roles", role: "seller,admin", emailVerified: true },
    { id: "unverified", role: "seller", emailVerified: false },
    { id: "", role: "seller", emailVerified: true },
    { id: "no-role", emailVerified: true },
  ]) {
    assert.throws(() => assertSellerActor(actor), (error) => error instanceof AccessDeniedError && error.status === 403);
  }
});
