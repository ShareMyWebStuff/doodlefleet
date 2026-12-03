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

test("PP043 recipient capabilities and handover subjects stay out of request logs", () => {
  const token = "PRIVATE-RECIPIENT-CAPABILITY";
  for (const path of [
    "/handovers",
    `/handover/${token}`,
    `/api/handover/download?token=${token}`,
    "/workspaces/private-workspace/handovers/private-package/close",
    "/api/workspaces/private-workspace/handovers/private-package/closure",
    "/api/workspaces/private-workspace/handovers/restores",
  ]) assert.equal(ignoreLoggingIncomingRequests({ url: path }, nextConfig.logging), true, path);
});

test("PP044 alert subjects and preference requests are omitted from request diagnostics", () => {
  for (const path of [
    "/workspaces/private-workspace/alerts/private-alert",
    "/workspaces/private-workspace/jobs?alertType=fulfilment_hold",
    "/api/workspaces/private-workspace/alerts/private-alert/open",
    "/api/workspaces/private-workspace/notification-preferences",
    "/workspaces/private-workspace/settings/notifications",
  ]) assert.equal(ignoreLoggingIncomingRequests({ url: path }, nextConfig.logging), true, path);
});
