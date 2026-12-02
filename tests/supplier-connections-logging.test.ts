import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP-064 installed Next logging excludes supplier credentials, routing evidence and private release decisions", () => {
  for (const path of [
    "/connections", "/workspaces/workspace-a/connections",
    "/workspaces/workspace-a/shops/shop-a/connections/printshrimp",
    "/workspaces/workspace-a/shops/shop-a/connections/printshrimp?account=private-account&apiKey=private-credential",
    "/api/workspaces/workspace-a/shops/shop-a/supplier-connection",
    "/api/workspaces/workspace-a/shops/shop-a/supplier-connection?apiKey=private-credential&account=private-account",
    "/api/workspaces/workspace-a/shops/shop-a/supplier-connection/release",
  ]) assert.equal(ignoreLoggingIncomingRequests({ url: path }, nextConfig.logging), true, path);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
