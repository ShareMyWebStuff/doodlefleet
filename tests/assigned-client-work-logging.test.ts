import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP041 private desk filters, exports and proof grants stay out of request diagnostics", () => {
  for (const path of [
    "/service/assigned-work?merchant=PRIVATE-MERCHANT&q=PRIVATE-TASK",
    "/api/assigned-client-work?merchant=PRIVATE-MERCHANT",
    "/api/assigned-client-work/exports",
    "/api/assigned-client-work/exports/PRIVATE-EXPORT/download",
    "/workspaces/PRIVATE-MERCHANT/work/PRIVATE-TASK?deskReturnTo=PRIVATE-FILTERS",
    "/api/workspaces/PRIVATE-MERCHANT/proofs/PRIVATE-LINE/viewers",
    "/api/workspaces/PRIVATE-MERCHANT/proofs/PRIVATE-LINE/viewers/PRIVATE-GRANT/revoke",
    "/api/workspaces/PRIVATE-MERCHANT/proofs/PRIVATE-LINE/versions/PRIVATE-VERSION/preview",
  ]) assert.equal(ignoreLoggingIncomingRequests({ url: path }, nextConfig.logging), true, path);
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
  assert.equal(nextConfig.logging && nextConfig.logging.browserToTerminal, false);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
});
