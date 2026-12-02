import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP-019 installed Next logging excludes private personalisation fields, rendered previews and purchase-time lookup URLs", () => {
  for (const root of ["/studio/personalisation-templates", "/workspaces/workspace-a/personalisation-templates", "/api/workspaces/workspace-a/personalisation-templates"]) for (const suffix of ["", "?listingId=private-client-print", "/template-a", "/template-a?name=%C3%89lodie-Rose", "/template-a/preview", "/template-a/request-approval", "/template-a/revisions/2/preview-file"]) assert.equal(ignoreLoggingIncomingRequests({ url: root + suffix }, nextConfig.logging), true, root + suffix);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/api/workspaces/workspace-a/listings/private-listing/personalisation?purchaseAt=2026-12-02T10%3A00%3A00Z&importedAt=2026-12-03T12%3A00%3A00Z" }, nextConfig.logging), true); assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false); assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
