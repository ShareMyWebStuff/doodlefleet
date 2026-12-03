import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP042 history and retention subjects are omitted from development request logs", () => {
  for (const prefix of ["/api/workspaces/private-workspace", "/workspaces/private-workspace"]) {
    for (const path of [
      "/activity?subjectId=PRIVATE-BUYER-ORDER",
      "/activity/private-event",
      "/activity/grants",
      "/retention?reference=PRIVATE-ASSET",
      "/retention/previews/private-preview",
      "/retention/previews/private-preview/confirm",
      "/retention/holds",
      "/people?email=private-invite@example.test",
      "/work/private-task?evidence=PRIVATE-BUYER-NOTE",
      "/approvals/private-review",
      "/unknown-future-private?secret=PRIVATE-CREDENTIAL",
    ]) assert.equal(ignoreLoggingIncomingRequests({ url: prefix + path }, nextConfig.logging), true, prefix + path);
  }
  for (const path of ["/service/enquiries/private-enquiry", "/api/service/enquiries/private-enquiry"]) {
    assert.equal(ignoreLoggingIncomingRequests({ url: path }, nextConfig.logging), true, path);
  }
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
  assert.equal(nextConfig.logging && nextConfig.logging.browserToTerminal, false);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
});
