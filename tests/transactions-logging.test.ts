import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";
const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");
test("PP038 private source references, costs and reconciliation grants are excluded from development request logs", () => {
  for (const prefix of ["/api/workspaces/private-workspace", "/workspaces/private-workspace"]) {
    for (const path of ["/transactions?reference=PRIVATE-SUPPLIER-INVOICE", "/transactions/private-entry", "/transactions/private-entry/allocate", "/transactions/synchronize", "/orders/private-order/transactions", "/shops/private-shop/finance-access", "/shops/private-shop/finance-access/grants", "/shops/private-shop/finance-access/grants/private-grant/revoke"]) assert.equal(ignoreLoggingIncomingRequests({ url: prefix + path }, nextConfig.logging), true, prefix + path);
  }
  assert.equal(ignoreLoggingIncomingRequests({ url: "/transactions?reference=PRIVATE-MARKETPLACE-FEE" }, nextConfig.logging), true);
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
});
