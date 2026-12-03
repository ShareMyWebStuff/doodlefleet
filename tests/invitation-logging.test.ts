import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import nextConfig from "../next.config";

const require = createRequire(import.meta.url);
// Exercise the installed framework's URL matcher, which receives full query strings.
const { ignoreLoggingIncomingRequests } = require("next/dist/server/dev/log-requests.js");

test("Next development logging excludes invitation tokens and auth callbacks", () => {
  const token = "a".repeat(64);
  for (const url of [
    `/invitations/${token}`,
    `/invitations/${token}?_rsc=example`,
    `/service-invitations/${token}`,
    `/service-invitations/${token}?_rsc=example`,
    `/sign-up?returnTo=${encodeURIComponent(`/invitations/${token}`)}`,
    `/sign-in?error=oauth&returnTo=${encodeURIComponent(`/invitations/${token}`)}`,
    `/verify-email?returnTo=${encodeURIComponent(`/invitations/${token}`)}`,
    `/api/auth/verify-email?token=verification-token&callbackURL=${encodeURIComponent(`/invitations/${token}`)}`,
    `/sign-up?returnTo=${encodeURIComponent(`/service-invitations/${token}`)}`,
    `/sign-in?error=oauth&returnTo=${encodeURIComponent(`/service-invitations/${token}`)}`,
    `/verify-email?returnTo=${encodeURIComponent(`/service-invitations/${token}`)}`,
    `/api/auth/verify-email?token=verification-token&callbackURL=${encodeURIComponent(`/service-invitations/${token}`)}`,
  ]) assert.equal(ignoreLoggingIncomingRequests({ url }, nextConfig.logging), true);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/dashboard" }, nextConfig.logging), false);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/service/enquiries" }, nextConfig.logging), true, "PP042 excludes private operational routes from request logs.");
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false);
});

test("Next development logging excludes Etsy state, authorisation codes and provider error descriptions", () => {
  for (const url of [
    "/api/etsy/callback?state=fixture-state&code=fixture-code",
    "/api/etsy/callback?code=fixture-code&state=fixture-state",
    "/api/etsy/callback?state=fixture-state&error=access_denied&error_description=private-provider-message",
    "/api/etsy/callback?state=fixture-state&code=fixture-code&_rsc=example",
  ]) assert.equal(ignoreLoggingIncomingRequests({ url }, nextConfig.logging), true);
  assert.equal(ignoreLoggingIncomingRequests({ url: "/workspaces/example/shops/example/connections" }, nextConfig.logging), true, "PP042 excludes private operational routes from request logs.");
  assert.equal(nextConfig.logging && nextConfig.logging.serverFunctions, false, "Server Function arguments must not log OAuth or credential material.");
});
