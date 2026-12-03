import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP032 private buyer evidence, proof and hold routes are omitted from development request logs", () => {
  for (const root of ["/workspaces/fixture/orders/private-order", "/api/workspaces/fixture/orders/private-order"]) {
    for (const suffix of ["", "/readiness", "/readiness/evaluate", "/readiness/eligibility", "/buyer", "/buyer/refresh", "/holds/private-hold/assign", "/lines/private-line/proof?evidence=private-buyer-name"]) {
      assert.equal(ignoreLoggingIncomingRequests({ url: root + suffix }, nextConfig.logging), true);
    }
  }
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
});
