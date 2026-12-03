import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";
const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP040 invoice references, approvals and balances remain out of development request logs", () => {
  for (const prefix of ["/api/service-invoices", "/work/service-invoices"]) {
    for (const path of ["", "/private-engagement", "/private-engagement/work", "/private-engagement/private-invoice", "/private-engagement/private-invoice/request-approval", "/private-engagement/private-invoice/decision", "/private-engagement/private-invoice/issue", "/private-engagement/private-invoice/movements", "?reference=private-invoice"]) assert.equal(ignoreLoggingIncomingRequests({ url: prefix + path }, nextConfig.logging), true);
  }
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
  assert.equal(nextConfig.logging && nextConfig.logging.browserToTerminal, false);
});
