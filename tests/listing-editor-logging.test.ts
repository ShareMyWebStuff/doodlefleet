import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP024 installed Next logging excludes private listing searches, destination choices, saved previews and gallery files", () => {
  for (const url of [
    "/listings",
    "/workspaces/fixture/listings?q=private-draft-title&shopId=private-shop&channel=etsy&completeness=incomplete",
    "/workspaces/fixture/listings/new?productId=private-product",
    "/workspaces/fixture/listings/fixture-listing?tab=media&_rsc=private",
    "/workspaces/fixture/listings/fixture-listing/preview?private-reference=example",
    "/api/workspaces/fixture/listing-library?q=private-draft-title&shopId=private-shop",
    "/api/workspaces/fixture/listing-library/fixture-listing",
    "/api/workspaces/fixture/listing-library/fixture-listing/preview",
    "/api/workspaces/fixture/listing-library/fixture-listing/media/items/private-item/file?download=1&private=example",
  ]) assert.equal(ignoreLoggingIncomingRequests({ url }, nextConfig.logging), true, url.split("?")[0]);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/api/workspaces/example/tasks" }, nextConfig.logging), true, "PP042 excludes private operational routes from request logs.");
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
