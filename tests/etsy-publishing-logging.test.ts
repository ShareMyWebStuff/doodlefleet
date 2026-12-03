import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP028 development logging omits private publication approvals, jobs and reconciliation identifiers", () => {
  for (const url of [
    "/workspaces/fixture/listings/private-listing/publish",
    "/workspaces/fixture/publishing",
    "/workspaces/fixture/publishing/private-job?reconcileListingId=12345",
    "/api/workspaces/fixture/listing-library/private-listing/publish",
    "/api/workspaces/fixture/publishing",
    "/api/workspaces/fixture/publishing/private-job",
    "/api/workspaces/fixture/publishing/private-job/retry?reconcileListingId=12345",
  ]) assert.equal(ignoreLoggingIncomingRequests({ url }, nextConfig.logging), true, url.split("?")[0]);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/api/workspaces/example/tasks" }, nextConfig.logging), true, "PP042 excludes private operational routes from request logs.");
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
