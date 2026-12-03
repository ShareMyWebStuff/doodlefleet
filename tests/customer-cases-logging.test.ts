import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";
const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");
test("PP036 customer enquiries, reply drafts, damage evidence and exact financial decisions are omitted from development logs", () => {
  for (const path of ["/api/workspaces/private-workspace/customer-cases", "/workspaces/private-workspace/customer-cases", "/customer-cases", "/api/workspaces/private-workspace/shops/private-shop/case-access", "/workspaces/private-workspace/shops/private-shop/case-access"]) {
    for (const suffix of ["", "/new", "/private-case", "/private-case/notes", "/private-case/replies", "/private-case/replies/private-reply/sent", "/private-case/evidence/private-photo", "/private-case/replacements/private-revision/decision", "/private-case/replacements/private-revision/evidence/private-photo", "/grants", "/grants/private-grant/revoke"]) assert.equal(ignoreLoggingIncomingRequests({ url: path + suffix }, nextConfig.logging), true, path + suffix);
  }
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false); assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
});
