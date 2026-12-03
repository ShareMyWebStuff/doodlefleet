import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP025 installed Next logging excludes private profile wording, affected drafts and comparison/application paths", () => {
  for (const url of [
    "/listing-profiles",
    "/workspaces/fixture/listing-profiles",
    "/workspaces/fixture/listing-profiles/new?private-reference=example",
    "/workspaces/fixture/listing-profiles/private-profile?private-reference=example",
    "/api/workspaces/fixture/listing-profiles",
    "/api/workspaces/fixture/listing-profiles/private-profile",
    "/api/workspaces/fixture/listing-library/private-draft/profiles",
    "/api/workspaces/fixture/listing-library/private-draft/profiles/private-profile/preview",
    "/api/workspaces/fixture/listing-library/private-draft/profiles/private-profile/apply",
  ]) assert.equal(ignoreLoggingIncomingRequests({ url }, nextConfig.logging), true, url.split("?")[0]);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/api/workspaces/example/tasks" }, nextConfig.logging), true, "PP042 excludes private operational routes from request logs.");
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
