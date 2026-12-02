import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP-013 installed Next request logging excludes artwork searches, private file requests and action arguments", () => {
  for (const url of [
    "/studio/artwork?q=private-client-title",
    "/studio/artwork?_rsc=example",
    "/workspaces/workspace-a/artwork?q=private-client-title",
    "/workspaces/workspace-a/artwork/artwork-a?version=version-a",
    "/api/workspaces/workspace-a/artworks?q=private-client-title",
    "/api/workspaces/workspace-a/artworks/artwork-a/versions/version-a/file?download=1",
    "/api/workspaces/workspace-a/artworks/artwork-a/uploads/upload-a/complete",
    "/api/workspaces/workspace-a/artworks/artwork-a/versions/version-a/rights",
  ]) assert.equal(ignoreLoggingIncomingRequests({ url }, nextConfig.logging), true);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
