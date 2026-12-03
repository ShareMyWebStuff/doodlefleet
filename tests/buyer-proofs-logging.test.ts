import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP033 proof capabilities, buyer decisions and private files are excluded from development request logs", () => {
  for (const root of ["/buyer-proofs/private-line/private-version", "/api/buyer-proofs/private-line/private-version", "/workspaces/private-workspace/proofs", "/api/workspaces/private-workspace/proofs"]) {
    for (const suffix of ["", "/view", "/preview", "/decision", "/private-line", "/private-line/share", "/private-line/reopen", "/private-line/generate", "/private-line/versions/private-version/file?token=DO_NOT_LOG_PROOF_CAPABILITY"]) {
      assert.equal(ignoreLoggingIncomingRequests({ url: root + suffix }, nextConfig.logging), true, root + suffix);
    }
  }
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
});
