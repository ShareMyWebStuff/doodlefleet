import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP-015 installed Next logging excludes private print preparation, review and file requests", () => {
  for (const url of [
    "/workspaces/workspace-a/artwork/artwork-a/prints/plan-a?revision=1",
    "/api/workspaces/workspace-a/prints?artworkId=private-artwork",
    "/api/workspaces/workspace-a/prints/plan-a",
    "/api/workspaces/workspace-a/prints/plan-a/queue",
    "/api/workspaces/workspace-a/prints/plan-a/review",
    "/api/workspaces/workspace-a/prints/plan-a/approve",
    "/api/workspaces/workspace-a/prints/plan-a/revisions/1/file?purpose=full&download=1",
  ]) assert.equal(ignoreLoggingIncomingRequests({ url }, nextConfig.logging), true);
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
