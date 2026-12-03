import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP027 installed Next logging excludes private import previews, source IDs and reviewed matching decisions", () => {
  for (const url of [
    "/workspaces/fixture/etsy-imports",
    "/workspaces/fixture/etsy-imports/private-batch",
    "/workspaces/fixture/etsy-imports/private-batch?listingId=private-listing",
    "/api/workspaces/fixture/etsy-imports",
    "/api/workspaces/fixture/etsy-imports/private-batch",
    "/api/workspaces/fixture/etsy-imports/private-batch/items/private-item/confirm",
    "/api/workspaces/fixture/listing-library/private-draft/etsy",
    "/api/workspaces/fixture/listing-library/private-draft/etsy/review",
    "/api/workspaces/fixture/etsy-imports/links/private-link/eligibility?externalVariationId=123&market=GB",
  ]) assert.equal(ignoreLoggingIncomingRequests({ url }, nextConfig.logging), true, url.split("?")[0]);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/api/workspaces/example/tasks" }, nextConfig.logging), true, "PP042 excludes private operational routes from request logs.");
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
