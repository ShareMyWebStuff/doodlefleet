import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP029 development logging excludes private sync reviews, field decisions and retry identifiers", () => {
  for (const url of ["/workspaces/fixture/sync-conflicts", "/workspaces/fixture/sync-conflicts/private-listing", "/workspaces/fixture/sync-jobs/private-job", "/api/workspaces/fixture/sync-conflicts", "/api/workspaces/fixture/sync-conflicts/private-listing/check", "/api/workspaces/fixture/sync-conflicts/private-listing/prepare", "/api/workspaces/fixture/sync-conflicts/private-listing/local", "/api/workspaces/fixture/sync-conflicts/private-listing/preview", "/api/workspaces/fixture/sync-conflicts/private-listing/apply?reviewId=private-review", "/api/workspaces/fixture/sync-jobs/private-job/retry"]) assert.equal(ignoreLoggingIncomingRequests({ url }, nextConfig.logging), true, url.split("?")[0]);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false); assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
