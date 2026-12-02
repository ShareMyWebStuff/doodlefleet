import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP-018 installed Next logging excludes private media packs, exact-version lookups and uploaded-image URLs", () => {
  for (const root of ["/studio/media-packs", "/workspaces/workspace-a/media-packs", "/api/workspaces/workspace-a/media-packs"]) for (const suffix of ["", "?listingId=private-draft&shopId=private-shop", "/pack-a", "/pack-a?version=1", "/pack-a/hero-review", "/pack-a/approve", "/pack-a/assets", "/pack-a/assets/asset-a/complete", "/pack-a/assets/asset-a/file?download=1", "/pack-a/revisions/2/items/item-a/file", "/pack-a/versions/1/items/item-a/file?download=1"]) assert.equal(ignoreLoggingIncomingRequests({ url: root + suffix }, nextConfig.logging), true, root + suffix);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/api/workspaces/workspace-a/listings/private-listing/media-packs?shopId=private-shop&channel=etsy&version=1" }, nextConfig.logging), true);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false); assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
