import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";
const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");
test("PP037 cancellation evidence, recovery costs and exact external refund references are omitted from development logs", () => {
  for (const prefix of ["/api/workspaces/private-workspace/orders/private-order", "/workspaces/private-workspace/orders/private-order"]) {
    for (const suffix of ["/cancellations", "/cancellations/private-cancellation/stop", "/cancellations/private-cancellation/stop/response", "/cancellations/private-cancellation/supplier-cost", "/refunds", "/refunds/private-refund/review", "/refunds/revisions/private-revision/decision", "/refunds/revisions/private-revision/external", "/refunds/executions/private-execution/resolve", "/refunds/observations/reconcile?reference=DO_NOT_LOG_EXTERNAL_REF"]) assert.equal(ignoreLoggingIncomingRequests({ url: prefix + suffix }, nextConfig.logging), true, prefix + suffix);
  }
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false); assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
});
