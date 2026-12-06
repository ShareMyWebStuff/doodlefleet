import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import type { EtsyConfiguration } from "../lib/etsy/config";
import { createEtsyProvider } from "../lib/etsy/provider";
import { EtsyPublishError, type EtsyPublishContext } from "../lib/etsy/publish-provider";
import { createEtsySyncProvider, EtsySyncConflictError, type EtsySyncVariantPatch } from "../lib/etsy/sync-provider";

function configuration(): EtsyConfiguration { return { clientId: "fixture-sync-key", sharedSecret: "fixture-sync-secret", encryptionKey: randomBytes(32).toString("base64"), redirectUri: "https://doodlefleet.example.test/api/etsy/callback", deployment: { accessLevel: "commercial", approvalReference: "PP029 local fixture only", approvedAt: "2026-11-20", approvedScopes: ["shops_r", "listings_r", "listings_w"], allowedUserIds: [], allowedEtsyUserIds: [] } }; }
function context(): EtsyPublishContext { return { shopId: "local-shop", shopName: "CosyHousePrints", externalShopId: "10101", externalShopName: "CosyHousePrints", connectionId: randomUUID(), generation: 1 }; }
const scopes = ["shops_r", "listings_r", "listings_w"], token = "424242.private-sync-access";
const patch: EtsySyncVariantPatch = { productId: "7001", offeringId: "8001", sku: "KING-A4", field: "priceMinor", expected: 2400, value: 2500, currency: "GBP" };
function rawListing() { return { listing_id: 61001, shop_id: 10101, state: "active", type: "physical", title: "Kingfisher print", description: "Original approved description.", tags: ["Kingfisher"], quantity: 24, price: { amount: 2400, divisor: 100, currency_code: "GBP" }, taxonomy_id: 66, who_made: "i_did", when_made: "made_to_order", is_supply: false, shipping_profile_id: 991188, readiness_state_id: 771124, return_policy_id: 881122, created_timestamp: 1_796_250_000, url: "https://www.etsy.com/listing/61001/kingfisher" }; }
function remote(config = configuration()) {
  const listing = rawListing();
  const inventory = { products: ["A4", "A3", "A2"].map((size, index) => ({ product_id: 7001 + index, sku: "KING-" + size, is_deleted: false, property_values: [{ property_id: 513, property_name: "Size", values: [size], value_ids: [91001 + index], scale_id: null, scale_name: null, value_pairs: [] }], offerings: [{ offering_id: 8001 + index, quantity: [5, 8, 11][index], price: { amount: [2400, 3000, 4000][index], divisor: 100, currency_code: "GBP" }, is_enabled: true, is_deleted: false, readiness_state_id: 771124 }] })), price_on_property: [513], quantity_on_property: [513], sku_on_property: [513], readiness_state_on_property: [] as number[] };
  const requests: { method: string; path: string; body: string | null }[] = [];
  let failAfterApply = false, failReadback = false, readbackRemaining = 0, missingInventory = false, afterCopy: (() => void) | null = null, replaceIds = false;
  const transport: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input)), method = init.method ?? "GET"; requests.push({ method, path: url.pathname, body: typeof init.body === "string" ? init.body : null });
    assert.equal(url.origin, "https://api.etsy.com"); assert.equal(init.cache, "no-store"); assert.equal(init.redirect, "error"); assert.equal(new Headers(init.headers).get("x-api-key"), config.clientId + ":" + config.sharedSecret); assert.ok(!url.href.includes(token));
    if (method === "GET" && readbackRemaining-- > 0) return Response.json({ error: "private provider diagnostics" }, { status: 503 });
    if (url.pathname === "/v3/application/listings/61001") return Response.json(listing);
    if (url.pathname === "/v3/application/listings/61001/inventory" && method === "GET") return missingInventory ? Response.json({ error: "legacy inventory" }, { status: 404 }) : Response.json(inventory);
    if (method === "PATCH") {
      assert.equal(url.pathname, "/v3/application/shops/10101/listings/61001"); const form = new URLSearchParams(String(init.body)); assert.equal([...form.keys()].length, 1); const field = [...form.keys()][0]; assert.ok(["title", "description", "tags"].includes(field));
      if (field === "tags") listing.tags = form.get("tags") ? form.get("tags")!.split(",") : []; else if (field === "title") listing.title = form.get("title")!; else listing.description = form.get("description")!; afterCopy?.();
      if (failAfterApply) { if (failReadback) readbackRemaining = 1; return Response.json({ error: "private provider diagnostics" }, { status: 503 }); }
      return Response.json(listing);
    }
    if (method === "PUT") {
      assert.equal(url.pathname, "/v3/application/listings/61001/inventory"); assert.equal(new Headers(init.headers).get("content-type"), "application/json");
      const body = JSON.parse(String(init.body)) as { products: { sku: string; property_values: { property_id: number; property_name: string; values: string[]; value_ids: number[]; scale_id: null }[]; offerings: { quantity: number; price: number; is_enabled: boolean; readiness_state_id: number }[] }[]; price_on_property: number[]; quantity_on_property: number[]; sku_on_property: number[]; readiness_state_on_property: number[] };
      assert.equal(body.products.length, inventory.products.length); assert.ok(!String(init.body).includes('"product_id"') && !String(init.body).includes('"offering_id"') && !String(init.body).includes('"is_deleted"') && !String(init.body).includes('"scale_name"') && !String(init.body).includes('"value_pairs"'));
      assert.deepEqual(body.price_on_property, inventory.price_on_property); assert.deepEqual(body.quantity_on_property, inventory.quantity_on_property); assert.deepEqual(body.sku_on_property, inventory.sku_on_property); assert.deepEqual(body.readiness_state_on_property, inventory.readiness_state_on_property);
      for (const product of body.products) {
        const previous = inventory.products.find((candidate) => candidate.sku === product.sku)!; assert.ok(previous); assert.equal(product.offerings.length, previous.offerings.length); assert.deepEqual(product.property_values.map((property) => property.values), previous.property_values.map((property) => property.values)); assert.equal(typeof product.property_values[0].property_id, "number");
        for (const [index, offering] of product.offerings.entries()) { const old = previous.offerings[index]; old.quantity = offering.quantity; old.price.amount = Math.round(offering.price * 100); old.is_enabled = offering.is_enabled; old.readiness_state_id = offering.readiness_state_id; }
        if (replaceIds) previous.product_id += 10_000;
      }
      listing.quantity = inventory.products.flatMap((product) => product.offerings).reduce((total, offering) => total + offering.quantity, 0); listing.price.amount = Math.min(...inventory.products.flatMap((product) => product.offerings).map((offering) => offering.price.amount));
      if (failAfterApply) { if (failReadback) readbackRemaining = 1; return Response.json({ error: "private provider diagnostics" }, { status: 503 }); }
      return Response.json(inventory);
    }
    throw new Error("No create, activation, media, delete or supplier request is permitted in this fixture.");
  };
  return { config, listing, inventory, requests, transport, writes: () => requests.filter((request) => request.method !== "GET"), setFailure(input: { afterApply: boolean; readback?: boolean }) { failAfterApply = input.afterApply; failReadback = input.readback ?? false; }, setMissingInventory(value: boolean) { missingInventory = value; }, setAfterCopy(action: () => void) { afterCopy = action; }, setReplaceIds(value: boolean) { replaceIds = value; } };
}
function conflict(reason: string) { return (error: unknown) => error instanceof EtsySyncConflictError && error.reason === reason; }

test("PP029 a live price patch preserves fresh stock, all other variants, complete properties and grouping metadata", async () => {
  const fixture = remote(), session = createEtsySyncProvider(fixture.config, { fetch: fixture.transport }).session(token, context(), { grantedScopes: scopes });
  const original = await session.read("61001"); assert.equal(original.inventory.products[0].offerings[0].priceMinor, 2400);
  fixture.inventory.products[1].offerings[0].quantity = 37; fixture.inventory.products[2].offerings[0].price.amount = 4300;
  const before = structuredClone(fixture.inventory); const result = await session.patchVariant("61001", patch);
  assert.equal(result.inventory.products[0].offerings[0].priceMinor, 2500); assert.equal(result.inventory.products[1].offerings[0].quantity, 37); assert.equal(result.inventory.products[2].offerings[0].priceMinor, 4300); assert.deepEqual(fixture.inventory.products.slice(1), before.products.slice(1)); assert.equal(fixture.inventory.products[0].offerings[0].quantity, before.products[0].offerings[0].quantity); assert.equal(fixture.writes().length, 1); assert.equal(fixture.writes()[0].method, "PUT");
  await session.patchVariant("61001", patch); assert.equal(fixture.writes().length, 1, "An already-confirmed target is read back rather than sent again.");
});

test("PP029 description-only PATCH preserves changing remote stock and sends no inventory, media or lifecycle field", async () => {
  const fixture = remote(), session = createEtsySyncProvider(fixture.config, { fetch: fixture.transport }).session(token, context(), { grantedScopes: scopes });
  fixture.setAfterCopy(() => { fixture.inventory.products[1].offerings[0].quantity = 62; });
  const after = await session.patchCopy("61001", { field: "description", expected: fixture.listing.description, value: "New approved description only." });
  assert.equal(after.listing.description, "New approved description only."); assert.equal(after.inventory.products[1].offerings[0].quantity, 62); assert.equal(fixture.writes().length, 1); assert.equal(fixture.writes()[0].method, "PATCH"); assert.deepEqual([...new URLSearchParams(fixture.writes()[0].body!).keys()], ["description"]);
  await session.patchCopy("61001", { field: "tags", expected: ["Kingfisher"], value: [] }); assert.deepEqual(fixture.listing.tags, []);
});

test("PP029 all three variation properties and every grouping axis survive a narrow inventory update", async () => {
  const fixture = remote();
  for (const product of fixture.inventory.products) product.property_values.push(
    { property_id: 514, property_name: "Frame", values: ["Light oak"], value_ids: [92001], scale_id: null, scale_name: null, value_pairs: [] },
    { property_id: 516, property_name: "Finish", values: ["Matt"], value_ids: [93001], scale_id: null, scale_name: null, value_pairs: [] },
  );
  fixture.inventory.price_on_property = [513, 514, 516]; fixture.inventory.sku_on_property = [513, 514, 516];
  const session = createEtsySyncProvider(fixture.config, { fetch: fixture.transport }).session(token, context(), { grantedScopes: scopes });
  const updated = await session.patchVariant("61001", patch);
  assert.ok(updated.inventory.products.every((product) => product.properties.length === 3));
  const body = JSON.parse(fixture.writes()[0].body!); assert.ok(body.products.every((product: { property_values: unknown[] }) => product.property_values.length === 3)); assert.deepEqual(body.price_on_property, [513, 514, 516]);
});

test("PP029 baseline24/local25/remote26 is a conflict and missing, disabled, ambiguous or changed identities never receive a write", async () => {
  for (const mode of ["remote_changed", "missing_variant", "variant_unavailable", "multiple_offerings", "identity_mismatch", "unsupported_inventory", "shared_inventory_field"] as const) {
    const fixture = remote(), session = createEtsySyncProvider(fixture.config, { fetch: fixture.transport }).session(token, context(), { grantedScopes: scopes });
    if (mode === "remote_changed") fixture.inventory.products[0].offerings[0].price.amount = 2600;
    if (mode === "missing_variant") fixture.inventory.products.splice(0, 1);
    if (mode === "variant_unavailable") fixture.inventory.products[0].offerings[0].is_enabled = false;
    if (mode === "multiple_offerings") fixture.inventory.products[0].offerings.push({ ...structuredClone(fixture.inventory.products[0].offerings[0]), offering_id: 9999 });
    if (mode === "identity_mismatch") fixture.inventory.products[0].sku = "ANOTHER-SKU";
    if (mode === "unsupported_inventory") Object.assign(fixture.inventory, { future_writable_setting: "must not disappear" });
    if (mode === "shared_inventory_field") { fixture.inventory.price_on_property = []; for (const product of fixture.inventory.products) product.offerings[0].price.amount = 2400; }
    await assert.rejects(session.patchVariant("61001", patch), conflict(mode)); assert.equal(fixture.writes().length, 0);
  }
});

test("PP029 a lost inventory response is read back before any retry and preserves a distinct unknown-outcome state", async () => {
  for (const readbackFails of [false, true]) {
    const fixture = remote(), session = createEtsySyncProvider(fixture.config, { fetch: fixture.transport }).session(token, context(), { grantedScopes: scopes }); fixture.setFailure({ afterApply: true, readback: readbackFails });
    if (readbackFails) await assert.rejects(session.patchVariant("61001", patch), (error: unknown) => error instanceof EtsyPublishError && error.kind === "outcome_unknown" && !(error instanceof EtsySyncConflictError));
    else assert.equal((await session.patchVariant("61001", patch)).inventory.products[0].offerings[0].priceMinor, 2500);
    assert.equal(fixture.writes().length, 1); fixture.setFailure({ afterApply: false }); assert.equal((await session.patchVariant("61001", patch)).inventory.products[0].offerings[0].priceMinor, 2500); assert.equal(fixture.writes().length, 1);
  }
});

test("PP029 changed identities after an accepted PUT remain a review conflict and never retarget by SKU", async () => {
  const fixture = remote(), session = createEtsySyncProvider(fixture.config, { fetch: fixture.transport }).session(token, context(), { grantedScopes: scopes }); fixture.setReplaceIds(true);
  await assert.rejects(session.patchVariant("61001", patch), conflict("identity_mismatch")); assert.equal(fixture.writes().length, 1);
  await assert.rejects(session.patchVariant("61001", patch), conflict("missing_variant")); assert.equal(fixture.writes().length, 1);
});

test("PP029 read grants cannot write, revoked guards stop the next request, and legacy inventory still permits narrow copy edits", async () => {
  const fixture = remote(), readOnly = createEtsySyncProvider(fixture.config, { fetch: fixture.transport }).session(token, context(), { grantedScopes: ["shops_r", "listings_r"] });
  assert.equal((await readOnly.read("61001")).listing.title, fixture.listing.title);
  await assert.rejects(readOnly.patchVariant("61001", patch), (error: unknown) => error instanceof EtsyPublishError && error.kind === "permission"); assert.equal(fixture.writes().length, 0);
  const unknownGrant = createEtsySyncProvider(fixture.config, { fetch: fixture.transport }).session(token, context()); await assert.rejects(unknownGrant.patchVariant("61001", patch), (error: unknown) => error instanceof EtsyPublishError && error.kind === "permission"); assert.equal(fixture.writes().length, 0, "The low-level adapter never infers a write grant from deployment approval.");
  let guards = 0; const guarded = createEtsySyncProvider(fixture.config, { fetch: fixture.transport }).session(token, context(), { grantedScopes: scopes, beforeRequest: async () => { if (++guards === 3) throw new Error("The exact field approval was revoked."); } });
  await assert.rejects(guarded.patchVariant("61001", patch), /field approval was revoked/u); assert.equal(fixture.writes().length, 0);
  fixture.setMissingInventory(true); const writable = createEtsySyncProvider(fixture.config, { fetch: fixture.transport }).session(token, context(), { grantedScopes: scopes }); const after = await writable.patchCopy("61001", { field: "title", expected: fixture.listing.title, value: "Updated legacy Kingfisher" }); assert.equal(after.inventoryAvailable, false); assert.equal(after.listing.title, "Updated legacy Kingfisher");
  await assert.rejects(writable.patchVariant("61001", patch), conflict("missing_variant")); assert.equal(fixture.writes().length, 1);
});

test("PP029 the actual encrypted connection shares leases and consent but exposes only the narrow sync capability", async (t) => {
  const [{ createTestDatabase }, { resolvePersonalWorkspace }, { createShopRepository }, { createEtsyConnectionService }, { createEtsyCrypto }] = await Promise.all([import("./helpers/database"), import("../lib/data/workspaces"), import("../lib/workspaces/shops"), import("../lib/etsy/connections"), import("../lib/etsy/crypto")]);
  const database = await createTestDatabase(); t.after(() => database.close()); const fixture = remote(), config = fixture.config; let actualScopes = "shops_r listings_r", serial = 0, clock = new Date();
  const actor = await database.prisma.user.create({ data: { id: randomUUID(), name: "Sync merchant", email: "sync-merchant@example.test", role: "seller", emailVerified: true } }), workspace = await resolvePersonalWorkspace(database.prisma, actor), shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints" });
  const transport: typeof fetch = async (input, init = {}) => { const url = new URL(String(input));
    if (url.pathname.endsWith("/oauth/token")) return Response.json({ access_token: `424242.private-sync-access-${++serial}`, refresh_token: `424242.private-sync-refresh-${serial}`, expires_in: 3600, token_type: "Bearer", scope: actualScopes });
    if (url.pathname.endsWith("/users/me")) return Response.json({ user_id: 424242, shop_id: 10101 });
    if (url.pathname === "/v3/application/shops/10101") return Response.json({ user_id: 424242, shop_id: 10101, shop_name: "CosyHousePrints", currency_code: "GBP" });
    return fixture.transport(input, init);
  };
  const connection = createEtsyConnectionService({ database: database.prisma, configuration: config, crypto: createEtsyCrypto(config.encryptionKey), provider: createEtsyProvider(config, { fetch: transport }), syncProvider: createEtsySyncProvider(config, { fetch: transport }), now: () => clock });
  async function bind() { const started = await connection.start(actor, workspace.id, shop.id, "sync-session"), consent = new URL(started.authorizationUrl); assert.equal((await connection.callback(actor, "sync-session", { state: consent.searchParams.get("state"), code: "fixture-code" })).outcome, "confirmation_required"); assert.equal((await connection.confirm(actor, workspace.id, shop.id, "sync-session", { attemptId: started.attemptId })).connection.status, "connected"); }
  config.deployment.approvedScopes = ["shops_r", "listings_r"]; await bind(); let expected = await connection.assertSyncAllowed(actor, workspace.id, shop.id);
  assert.equal((await connection.withSyncSession(actor, workspace.id, shop.id, expected, (session) => session.read("61001"))).listing.state, "active");
  config.deployment.approvedScopes = scopes;
  await assert.rejects(connection.withSyncSession(actor, workspace.id, shop.id, expected, (session) => session.patchVariant("61001", patch)), (error: unknown) => error instanceof EtsyPublishError && error.kind === "permission"); assert.equal(fixture.writes().length, 0, "Adding app approval cannot silently upgrade existing read consent.");
  actualScopes = scopes.join(" "); await bind(); expected = await connection.assertSyncAllowed(actor, workspace.id, shop.id);
  const changed = await connection.withSyncSession(actor, workspace.id, shop.id, expected, async (session) => { assert.deepEqual(Object.keys(session).sort(), ["context", "patchCopy", "patchVariant", "read"]); return session.patchVariant("61001", patch); }, async () => undefined);
  assert.equal(changed.inventory.products[0].offerings[0].priceMinor, 2500); assert.equal(fixture.writes().length, 1);
  const abandoned = randomUUID(); await database.prisma.etsyShopConnection.update({ where: { shopId: shop.id }, data: { operationId: abandoned, operationExpiresAt: new Date(clock.getTime() - 1) } }); clock = new Date(clock.getTime() + 1000);
  await connection.withSyncSession(actor, workspace.id, shop.id, expected, (session) => session.read("61001"), async () => undefined); assert.equal(await database.prisma.etsyConnectionEvent.count({ where: { shopId: shop.id, event: "sync_lease_reclaimed" } }), 1);
  let guardCount = 0;
  await assert.rejects(connection.withSyncSession(actor, workspace.id, shop.id, expected, (session) => session.patchCopy("61001", { field: "description", expected: fixture.listing.description, value: "An already-open change after revocation" }), async () => { if (++guardCount === 4) await database.prisma.user.update({ where: { id: actor.id }, data: { banned: true } }); }), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 403)); assert.equal(fixture.writes().length, 1);
});
