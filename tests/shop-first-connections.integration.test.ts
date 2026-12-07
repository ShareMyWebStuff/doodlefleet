import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { createTestDatabase } from "./helpers/database";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createEtsyConnectionService } from "../lib/etsy/connections";
import { createEtsyCrypto } from "../lib/etsy/crypto";
import { createEtsyProvider } from "../lib/etsy/provider";
import type { EtsyConfiguration } from "../lib/etsy/config";

test("shop-first OAuth reuses exact local identities, names only its placeholder, and preserves separately granted permissions", async (t) => {
  const database = await createTestDatabase();
  t.after(() => database.close());
  const owner = await database.prisma.user.create({ data: { id: randomUUID(), name: "Shop-first owner", email: "shop-first-owner@example.test", emailVerified: true, role: "seller" } });
  const other = await database.prisma.user.create({ data: { id: randomUUID(), name: "Another owner", email: "shop-first-other@example.test", emailVerified: true, role: "seller" } });
  const workspace = await resolvePersonalWorkspace(database.prisma, owner);
  const otherWorkspace = await resolvePersonalWorkspace(database.prisma, other);
  const configuration: EtsyConfiguration = {
    clientId: "shop-first-fixture-key", sharedSecret: "shop-first-fixture-secret", redirectUri: "https://fixture.example.test/api/etsy/callback", encryptionKey: randomBytes(32).toString("base64"),
    deployment: { accessLevel: "seller", approvalReference: "Fixture approval only", approvedAt: "2026-12-01", approvedScopes: ["shops_r", "listings_r", "listings_w", "listings_d"], allowedUserIds: [owner.id, other.id], allowedEtsyUserIds: ["100001"] },
  };
  let grantedScopes = ["shops_r", "listings_r"];
  let tokenCount = 0;
  const marketplaceWrites: string[] = [];
  const provider = createEtsyProvider(configuration, { fetch: async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname.endsWith("/oauth/token")) return Response.json({ access_token: `100001.fixture-access-${++tokenCount}`, refresh_token: `100001.fixture-refresh-${tokenCount}`, expires_in: 3600, token_type: "Bearer", scope: grantedScopes.join(" ") });
    if (init.method !== "GET") marketplaceWrites.push(String(init.method));
    if (url.pathname === "/v3/application/users/me") return Response.json({ user_id: 100001, shop_id: 200001 });
    if (url.pathname === "/v3/application/shops/200001") return Response.json({ shop_id: 200001, user_id: 100001, shop_name: "FixtureExistingEtsyShop" });
    throw new Error("Unexpected fixture provider endpoint");
  } });
  const service = createEtsyConnectionService({ database: database.prisma, configuration, provider, crypto: createEtsyCrypto(configuration.encryptionKey) });
  async function finish(started: { authorizationUrl: string; shopId?: string }, shopId: string) {
    const authorization = new URL(started.authorizationUrl);
    grantedScopes = authorization.searchParams.get("scope")!.split(" ");
    await service.callback(owner, "same-fixture-session", { state: authorization.searchParams.get("state"), code: "fixture-authorization-code" });
    const attempt = await database.prisma.etsyOAuthAttempt.findFirstOrThrow({ where: { shopId, status: "candidate" } });
    return service.confirm(owner, workspace.id, shopId, "same-fixture-session", { attemptId: attempt.id });
  }

  const first = await service.startOnboarding(owner, workspace.id, "same-fixture-session");
  const repeated = await service.startOnboarding(owner, workspace.id, "same-fixture-session");
  assert.equal(repeated.shopId, first.shopId);
  assert.equal(await database.prisma.shop.count({ where: { workspaceId: workspace.id } }), 1);
  assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), 0);
  assert.equal(await database.prisma.product.count({ where: { workspaceId: workspace.id } }), 0);
  assert.deepEqual(new URL(repeated.authorizationUrl).searchParams.get("scope")!.split(" "), ["shops_r", "listings_r"]);
  const connected = await finish(repeated, first.shopId);
  assert.equal(connected.connection.verifiedShop?.name, "FixtureExistingEtsyShop");
  assert.equal(connected.listingAccess.canRead, true);
  assert.equal(connected.listingAccess.canState, false);
  assert.equal(connected.listingAccess.canDelete, false);
  const local = await database.prisma.shop.findUniqueOrThrow({ where: { id: first.shopId } });
  assert.equal(local.name, "FixtureExistingEtsyShop");
  assert.equal(local.etsyOnboarding, false);
  assert.equal((await service.startOnboarding(owner, workspace.id, "same-fixture-session")).shopId, first.shopId);
  assert.equal(await database.prisma.shop.count({ where: { workspaceId: workspace.id } }), 1);

  const writing = await service.startListingWriteConsent(owner, workspace.id, first.shopId, "same-fixture-session");
  assert.deepEqual(new Set(new URL(writing.authorizationUrl).searchParams.get("scope")!.split(" ")), new Set(["shops_r", "listings_r", "listings_w"]));
  assert.equal((await finish(writing, first.shopId)).listingAccess.canState, true);
  const deletion = await service.startListingDeleteConsent(owner, workspace.id, first.shopId, "same-fixture-session");
  assert.deepEqual(new Set(new URL(deletion.authorizationUrl).searchParams.get("scope")!.split(" ")), new Set(["shops_r", "listings_r", "listings_w", "listings_d"]));
  const deletionReady = await finish(deletion, first.shopId);
  assert.equal(deletionReady.listingAccess.canState, true);
  assert.equal(deletionReady.listingAccess.canDelete, true);

  await assert.rejects(service.startOnboarding(other, workspace.id, "other-fixture-session", first.shopId), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 403));
  const existing = await createShopRepository(database.prisma).create(other, otherWorkspace.id, { name: "Merchant's own local name" });
  const existingStart = await service.startOnboarding(other, otherWorkspace.id, "other-fixture-session", existing.id);
  assert.equal(existingStart.shopId, existing.id);
  assert.equal(await database.prisma.shop.count({ where: { workspaceId: otherWorkspace.id } }), 1);
  assert.equal((await database.prisma.shop.findUniqueOrThrow({ where: { id: existing.id } })).name, "Merchant's own local name");
  assert.deepEqual(marketplaceWrites, [], "Connecting and consenting must not mutate a marketplace listing.");
});
