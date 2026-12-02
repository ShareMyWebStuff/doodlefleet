import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP-020 installed Next logging excludes private catalogue names, SKU searches and listing references", () => {
  for (const root of ["/products", "/workspaces/workspace-a/products", "/api/workspaces/workspace-a/products"]) for (const suffix of ["", "?sku=KING-A4-UNFRAMED", "?q=private-client-product", "/product-a", "/product-a/variants", "/product-a/variants/variant-a", "/product-a/listings"]) assert.equal(ignoreLoggingIncomingRequests({ url: root + suffix }, nextConfig.logging), true, root + suffix);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false); assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
