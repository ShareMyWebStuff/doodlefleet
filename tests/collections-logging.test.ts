import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP-022 installed Next logging excludes private collections, component previews and purchase snapshots", () => {
  for (const root of ["/collections", "/workspaces/workspace-a/collections", "/api/workspaces/workspace-a/collections"]) for (const suffix of ["", "?q=private-botanical-range", "/collection-a", "/sets?sku=BOTANICAL-TRIO", "/sets/preview", "/sets/set-a", "/sets/set-a/versions/1", "/sets/set-a/eligibility?version=1&market=GB", "/sets/set-a/purchases", "/sets/set-a/order-lines", "/sets/set-a/resolve-at-purchase?purchaseAt=2026-12-02T10:00:00Z", "/order-lines/line-a"]) assert.equal(ignoreLoggingIncomingRequests({ url: root + suffix }, nextConfig.logging), true, root + suffix);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
