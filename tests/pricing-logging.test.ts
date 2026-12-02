import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP-023 installed Next logging excludes private pricing assumptions, proposals and purchase-time quotes", () => {
  for (const root of ["/pricing", "/workspaces/workspace-a/pricing", "/api/workspaces/workspace-a/pricing"]) for (const suffix of ["", "?variantId=private-variant&market=GB", "/profile-a", "/profile-a/approval", "/profile-a/versions/1", "/profile-a/effective?purchaseAt=2026-12-02T10:00:00Z", "/cost-source?variantId=private-sku&market=GB&currency=GBP", "/basket", "/profile-a/sale-snapshots", "/sale-snapshots/sale-a"]) assert.equal(ignoreLoggingIncomingRequests({ url: root + suffix }, nextConfig.logging), true, root + suffix);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false); assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
