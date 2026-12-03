import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP030 development logging excludes pilot and private order/recovery evidence routes", () => {
  for (const root of ["/workspaces/fixture/launch-checklists", "/api/workspaces/fixture/launch-checklists"]) {
    for (const suffix of ["", "/private-pilot", "/private-pilot/inspection", "/private-pilot/spend", "/private-pilot/order", "/private-pilot/tracking", "/private-pilot/defects", "/private-pilot/defects/private-defect", "/private-pilot/signoff", "/private-pilot/eligibility?reference=private-order", "/private-pilot/runs", "/private-pilot/runs/private-run", "/private-pilot/runs/private-run/journeys", "/private-pilot/runs/private-run/scenarios", "/private-pilot/runs/private-run/complete?reference=private-line"]) {
      assert.equal(ignoreLoggingIncomingRequests({ url: root + suffix }, nextConfig.logging), true);
    }
  }
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
