import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP-017 installed Next logging excludes private scene selection, review, revision and full-image URLs", () => {
  const roots = ["/studio/scene-images", "/workspaces/workspace-a/scene-images", "/api/workspaces/workspace-a/scene-images"];
  for (const root of roots) for (const suffix of ["", "?name=private-client-room", "/batch-a", "/batch-a/images/image-a/revisions/2", "/batch-a/images/image-a/revisions/2?outputChecksum=private-evidence", "/batch-a/images/image-a/revisions/2/file?download=1", "/batch-a/images/image-a/revisions/2/inspect", "/batch-a/images/image-a/revisions/2/decide", "/batch-a/images/image-a/revisions/2/retry", "/batch-a/images/image-a/revise"]) assert.equal(ignoreLoggingIncomingRequests({ url: root + suffix }, nextConfig.logging), true, root + suffix);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false); assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
