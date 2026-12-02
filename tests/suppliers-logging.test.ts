import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("PP-021 installed Next logging excludes private supplier quotes, sample evidence and production mapping queries", () => {
  for (const root of ["/suppliers", "/workspaces/workspace-a/suppliers", "/api/workspaces/workspace-a/suppliers"]) for (const suffix of ["", "/options?reference=private-quote", "/options/option-a", "/options/option-a/samples/sample-a", "/options/option-a/samples/sample-a/spend-approval", "/options/option-a/samples/sample-a/inspections", "/options/option-a/samples/sample-a/quality-approval", "/options/option-a/samples/sample-a/photos/photo-a"]) assert.equal(ignoreLoggingIncomingRequests({ url: root + suffix }, nextConfig.logging), true, root + suffix);
  for (const target of ["supplier-mapping", "production-eligibility"]) assert.equal(ignoreLoggingIncomingRequests({ url: `/api/workspaces/workspace-a/products/product-a/variants/variant-a/${target}?market=GB&optionId=private-option&printApprovalId=private-file` }, nextConfig.logging), true);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false); assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});
