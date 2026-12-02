import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");
test("PP-016 installed Next logging excludes private mockup names, asset references, tests and retained previews", () => {
  for (const url of ["/studio/mockup-templates?q=private-room", "/workspaces/workspace-a/mockup-templates", "/workspaces/workspace-a/mockup-templates/template-a?version=1", "/api/workspaces/workspace-a/mockup-templates/template-a/uploads", "/api/workspaces/workspace-a/mockup-templates/template-a/test", "/api/workspaces/workspace-a/mockup-templates/template-a/assets/asset-a/file", "/api/workspaces/workspace-a/mockup-templates/template-a/preview?version=1"]) assert.equal(ignoreLoggingIncomingRequests({ url }, nextConfig.logging), true);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false); assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
