import assert from "node:assert/strict";
import test from "node:test";
import { hasLocalMatch } from "next/dist/shared/lib/match-local-pattern";
import configuration from "../next.config";

test("PP061 revocable portfolio and private images cannot enter the Next image optimizer cache", () => {
  const patterns = configuration.images?.localPatterns; assert.ok(patterns?.length);
  for (const url of ["/api/portfolio/public-example/image?publication=approved-display", "/api/portfolio/public-example/image", "/api/workspaces/merchant/artworks/master/versions/v1/file", "/api/workspaces/merchant/portfolio/example/versions/1/image", "/api/buyer-proofs/private/file", "/images/logo.png?url=/api/portfolio/example/image"]) assert.equal(hasLocalMatch(patterns, url), false, "A live permission/consent URL must bypass optimizer storage.");
  for (const url of ["/doodlefleet-icon.png", "/images/services/design.png", "/_next/static/media/wordmark.abcd.svg", "/brand.svg"]) assert.equal(hasLocalMatch(patterns, url), true, "Static public brand assets retain normal image support.");
});
