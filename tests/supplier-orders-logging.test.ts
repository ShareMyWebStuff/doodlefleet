import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";
const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");
test("PP034 supplier releases, granted order details and private artwork capabilities are omitted from development logs", () => {
  for (const root of ["/api/supplier-order-artwork/private-intent/private-line?token=DO_NOT_LOG_SUPPLIER_CAP", "/api/workspaces/private-workspace/orders/private-order/supplier-submission", "/workspaces/private-workspace/orders/private-order/submit", "/api/workspaces/private-workspace/supplier-orders", "/workspaces/private-workspace/supplier-orders", "/api/workspaces/private-workspace/shops/private-shop/fulfilment-access"]) {
    for (const suffix of ["", "/confirm", "/refresh", "/grants", "/grants/private-grant/revoke"]) assert.equal(ignoreLoggingIncomingRequests({ url: root + suffix }, nextConfig.logging), true, root + suffix);
  }
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false); assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
});
