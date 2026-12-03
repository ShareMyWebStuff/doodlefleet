import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";
const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");
test("PP035 private parcel evidence, tracking decisions and dispatch grants are omitted from development logs", () => {
  for (const path of ["/api/workspaces/private-workspace/orders/private-order/supplier-tracking", "/workspaces/private-workspace/orders/private-order/tracking", "/api/workspaces/private-workspace/shops/private-shop/dispatch-access", "/workspaces/private-workspace/shops/private-shop/dispatch-access"]) {
    for (const suffix of ["", "/refresh", "/parcels", "/parcels/private-parcel/dispatch", "/parcels/private-parcel/reconcile", "/parcels/private-parcel/delivery", "/grants", "/grants/private-grant/revoke"]) assert.equal(ignoreLoggingIncomingRequests({ url: path + suffix }, nextConfig.logging), true, path + suffix);
  }
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false); assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
});
