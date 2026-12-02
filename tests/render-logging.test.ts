import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");
test("PP-014 installed Next request logging excludes private job queries, retries and preview downloads", () => {
  for (const url of ["/work/jobs", "/workspaces/workspace-a/jobs?private-filter=example", "/workspaces/workspace-a/jobs/job-a", "/api/workspaces/workspace-a/jobs", "/api/workspaces/workspace-a/jobs/job-a/items/item-a/retry", "/api/workspaces/workspace-a/jobs/job-a/items/item-a/file?download=1"]) assert.equal(ignoreLoggingIncomingRequests({ url }, nextConfig.logging), true);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
