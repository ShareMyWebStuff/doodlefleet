import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP026 installed Next logging excludes private publication settings, exact snapshots and sign-off requests", () => {
  for (const url of [
    "/workspaces/fixture/listings/private-draft/review",
    "/workspaces/fixture/listings/private-draft/review?private-reference=example",
    "/api/workspaces/fixture/listing-library/private-draft/publication",
    "/api/workspaces/fixture/listing-library/private-draft/publication/signoff",
    "/api/workspaces/fixture/listing-library/private-draft/publication/history/private-review",
  ]) assert.equal(ignoreLoggingIncomingRequests({ url }, nextConfig.logging), true, url.split("?")[0]);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/api/workspaces/example/tasks" }, nextConfig.logging), true, "PP042 excludes private operational routes from request logs.");
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
