import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP031 development logging excludes private receipt, line and reconciliation identifiers", () => {
  for (const root of ["/orders", "/workspaces/fixture/orders", "/api/workspaces/fixture/orders"]) {
    for (const suffix of ["", "?shopId=private-shop", "/private-order", "/shops/private-shop/reconcile", "/jobs/private-job/retry", "/private-order/refresh"]) {
      assert.equal(ignoreLoggingIncomingRequests({ url: root + suffix }, nextConfig.logging), true);
    }
  }
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
});
