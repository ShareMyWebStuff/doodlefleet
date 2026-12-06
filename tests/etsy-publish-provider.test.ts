import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import type { EtsyConfiguration } from "../lib/etsy/config";
import { createEtsyProvider } from "../lib/etsy/provider";
import { createEtsyPublishProvider, EtsyPublishError, type EtsyDraftListingInput, type EtsyInventoryInput, type EtsyPublishContext } from "../lib/etsy/publish-provider";

const accessToken = "424242.fixture-private-publication-access";
function configuration(): EtsyConfiguration { return { clientId: "fixture-publication-key", sharedSecret: "fixture-publication-secret", encryptionKey: randomBytes(32).toString("base64"), redirectUri: "https://doodlefleet.example.test/api/etsy/callback", deployment: { accessLevel: "commercial", approvalReference: "PP028 fixture, no live approval", approvedAt: "2026-11-20", approvedScopes: ["shops_r", "listings_r", "listings_w"], allowedUserIds: [], allowedEtsyUserIds: [] } }; }
function context(): EtsyPublishContext { return { shopId: "local-shop", shopName: "CosyHousePrints", externalShopId: "10101", externalShopName: "CosyHousePrints", connectionId: randomUUID(), generation: 1 }; }
const approved: EtsyDraftListingInput = { title: "Kingfisher botanical wall print", description: "Approved wording, unchanged after publication.", tags: ["Kingfisher", "botanical print"], quantity: 10, priceMinor: 2200, currency: "GBP", taxonomyId: "66", whoMade: "i_did", whenMade: "made_to_order", isSupply: false, type: "physical", shippingProfileId: "991188", readinessStateId: "771124", returnPolicyId: "881122" };
function rawListing(id = 61001) { return { listing_id: id, shop_id: 10101, state: "draft", type: "physical", title: approved.title, description: approved.description, tags: approved.tags, quantity: approved.quantity, price: { amount: approved.priceMinor, divisor: 100, currency_code: "GBP" }, taxonomy_id: 66, who_made: approved.whoMade, when_made: approved.whenMade, is_supply: approved.isSupply, shipping_profile_id: 991188, readiness_state_id: 771124, return_policy_id: 881122, created_timestamp: 1_796_250_000, url: `https://www.etsy.com/listing/${id}/kingfisher` }; }
const inventory: EtsyInventoryInput = { currency: "GBP", products: [
  { sku: "KING-A4-UNFRAMED", properties: [{ propertyId: "513", propertyName: "Size", values: ["A4"] }, { propertyId: "514", propertyName: "Frame", values: ["Unframed"] }], offerings: [{ quantity: 5, priceMinor: 2200, enabled: true, readinessStateId: "771124" }] },
  { sku: "KING-A3-OAK", properties: [{ propertyId: "513", propertyName: "Size", values: ["A3"] }, { propertyId: "514", propertyName: "Frame", values: ["Light oak"] }], offerings: [{ quantity: 5, priceMinor: 3000, enabled: true, readinessStateId: "771124" }] },
], priceOnProperty: ["513", "514"], quantityOnProperty: [], skuOnProperty: ["513", "514"], readinessStateOnProperty: [] };
const errorKind = (kind: string) => (error: unknown) => error instanceof EtsyPublishError && error.kind === kind && !JSON.stringify(error).includes(accessToken) && !error.message.includes("private-provider-body");

test("PP028 provider sends exact approved form, inventory and private image bytes before a separate activation and GET verification", async () => {
  const config = configuration(), current = rawListing(); const methods: string[] = [], paths: string[] = []; let guardCalls = 0, inventoryPayload: Record<string, unknown> = {}, imageSerial = 81000;
  const images = new Map<number, Record<string, unknown>>(), properties: Record<string, unknown>[] = [];
  const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  const transport: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input)), method = init.method ?? "GET"; methods.push(method); paths.push(url.pathname);
    assert.equal(url.origin, "https://api.etsy.com"); assert.equal(init.cache, "no-store"); assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + accessToken); assert.equal(new Headers(init.headers).get("x-api-key"), config.clientId + ":" + config.sharedSecret);
    assert.ok(!url.href.includes(accessToken));
    if (url.pathname === "/v3/application/shops/10101") return Response.json({ shop_id: 10101, shop_name: "CosyHousePrints", currency_code: "GBP" });
    if (url.pathname.endsWith("/seller-taxonomy/nodes/66/properties")) return Response.json({ count: 1, results: [{ property_id: 200, name: "Colour", is_required: true, supports_variations: false, possible_values: [{ value_id: 1001, name: "Blue" }], scales: [] }] });
    if (url.pathname.endsWith("/listings") && method === "POST") {
      const form = new URLSearchParams(String(init.body)); assert.equal(form.get("title"), approved.title); assert.equal(form.get("description"), approved.description); assert.equal(form.get("tags"), approved.tags.join(",")); assert.equal(form.get("price"), "22.00"); assert.equal(form.get("quantity"), "10"); assert.equal(form.get("shipping_profile_id"), approved.shippingProfileId); assert.equal(form.get("readiness_state_id"), approved.readinessStateId); assert.equal(form.get("return_policy_id"), approved.returnPolicyId); assert.equal(form.get("should_auto_renew"), "false"); assert.equal(form.has("state"), false); assert.equal(form.has("currency"), false); assert.equal(url.searchParams.get("legacy"), "false"); return Response.json(current, { status: 201 });
    }
    if (url.pathname.endsWith("/properties/200") && method === "PUT") { const form = new URLSearchParams(String(init.body)); assert.equal(form.get("values"), "Blue"); assert.equal(form.get("value_ids"), "1001"); const property = { property_id: 200, property_name: "Colour", values: ["Blue"], value_ids: [1001], scale_id: null }; properties.push(property); return Response.json(property); }
    if (url.pathname.endsWith("/properties")) return Response.json({ count: properties.length, results: properties });
    if (url.pathname.endsWith("/inventory")) {
      if (method === "PUT") { assert.equal(new Headers(init.headers).get("content-type"), "application/json"); inventoryPayload = JSON.parse(String(init.body)); const body = inventoryPayload as { products: { sku: string; offerings: { price: number; quantity: number; is_enabled: boolean; readiness_state_id: number | string }[]; property_values: { property_id: number }[] }[]; sku_on_property: number[] }; assert.equal(body.products.length, 2); assert.equal(body.products[0].offerings[0].price, 22); assert.equal(body.products[1].offerings[0].price, 30); assert.equal(body.products.flatMap((product) => product.offerings).reduce((total, offering) => total + offering.quantity, 0), approved.quantity); assert.equal(typeof body.products[0].property_values[0].property_id, "number"); assert.equal(typeof body.products[0].offerings[0].readiness_state_id, "number"); assert.ok(body.sku_on_property.every((id) => typeof id === "number")); }
      const body = inventoryPayload as { products: { sku: string; offerings: { price: number; quantity: number; is_enabled: boolean; readiness_state_id: number | string }[]; property_values: unknown[] }[] };
      return Response.json({ ...body, products: body.products.map((product, index) => ({ ...product, product_id: 90000 + index, is_deleted: false, offerings: product.offerings.map((offering) => ({ ...offering, offering_id: 92000 + index, is_deleted: false, price: { amount: Math.round(offering.price * 100), divisor: 100, currency_code: "GBP" } })) })) });
    }
    if (url.pathname.endsWith("/images") && method === "POST") {
      assert.ok(init.body instanceof FormData); const form = init.body; assert.equal(form.get("overwrite"), "true"); assert.equal(form.get("is_watermarked"), "false"); assert.equal(new Headers(init.headers).has("content-type"), false);
      const image = form.get("image"); let id = Number(form.get("listing_image_id"));
      if (image instanceof File) { assert.equal(image.name, "approved-hero.png"); assert.equal(image.type, "image/png"); assert.deepEqual(Buffer.from(await image.arrayBuffer()), bytes); id = ++imageSerial; }
      else assert.ok(images.has(id));
      const result = { listing_id: 61001, listing_image_id: id, rank: Number(form.get("rank")), alt_text: form.get("alt_text"), full_width: 2400, full_height: 3000, url_fullxfull: `https://i.etsystatic.com/fixture/${id}.jpg` };
      for (const [key, old] of images) if (old.rank === result.rank) images.delete(key); images.set(id, result); return Response.json(result, { status: 201 });
    }
    if (url.pathname.endsWith("/images") && method === "GET") return Response.json({ count: images.size, results: [...images.values()] });
    if (/\/images\/\d+$/u.test(url.pathname) && method === "DELETE") { images.delete(Number(url.pathname.split("/").at(-1))); return new Response(null, { status: 204 }); }
    if (method === "PATCH") { const form = new URLSearchParams(String(init.body)); if (form.get("state") === "active") { assert.equal(form.get("should_auto_renew"), "false"); current.state = "active"; } else assert.equal(form.get("title"), approved.title); return Response.json(current); }
    if (url.pathname === "/v3/application/listings/61001") return Response.json(current);
    throw new Error("Unexpected intercepted provider operation.");
  };
  const session = createEtsyPublishProvider(config, { fetch: transport }).session(accessToken, context(), { beforeRequest: async () => { guardCalls++; } });
  assert.equal((await session.getTaxonomyProperties("66"))[0].required, true);
  const created = await session.createDraft(approved); assert.equal(created.listingId, "61001"); assert.equal(created.state, "draft");
  await session.updateDraft(created.listingId, approved); await session.setProperty(created.listingId, { propertyId: "200", values: ["Blue"], valueIds: ["1001"] });
  assert.deepEqual((await session.getProperties(created.listingId))[0].values, ["Blue"]);
  const remoteInventory = await session.replaceInventory(created.listingId, inventory); assert.deepEqual(remoteInventory.products.map((product) => product.sku), inventory.products.map((product) => product.sku));
  assert.deepEqual(await session.getInventory(created.listingId), remoteInventory);
  const uploaded = await session.uploadImage(created.listingId, { bytes, contentType: "image/png", filename: "approved-hero.png", rank: 1, altText: "Kingfisher framed print" });
  const reused = await session.uploadImage(created.listingId, { existingImageId: uploaded.imageId, rank: 1, altText: "Kingfisher framed print" }); assert.equal(reused.imageId, uploaded.imageId); assert.equal(images.size, 1);
  const temporary = await session.uploadImage(created.listingId, { bytes, contentType: "image/png", filename: "approved-hero.png", rank: 2, altText: "Temporary detail" }); await session.deleteImage(created.listingId, temporary.imageId); assert.equal((await session.getImages(created.listingId)).length, 1);
  await session.activate(created.listingId); assert.equal((await session.getListing(created.listingId)).state, "active");
  const before = methods.filter((method) => method === "PATCH").length; await session.activate(created.listingId); assert.equal(methods.filter((method) => method === "PATCH").length, before, "An already-active listing cannot be renewed by a repeated activation.");
  await assert.rejects(session.updateDraft(created.listingId, approved), (error: unknown) => errorKind("validation")(error) && (error as EtsyPublishError).field === "state");
  assert.equal(guardCalls, methods.length); assert.equal(paths.filter((path, index) => path.endsWith("/listings") && methods[index] === "POST").length, 1);
});

test("PP028 create ambiguity never causes an automatic second write and preserves safe same-shop ID evidence", async () => {
  for (const mode of ["lost_response", "server_error", "malformed_success", "wrong_shop", "validation", "permission", "rate_limit", "stalled_body"] as const) {
    let writes = 0;
    const session = createEtsyPublishProvider(configuration(), { timeoutMs: 20, fetch: async (input, init = {}) => {
      const path = new URL(String(input)).pathname; if (path === "/v3/application/shops/10101") return Response.json({ shop_id: 10101, shop_name: "CosyHousePrints", currency_code: "GBP" });
      assert.equal(init.method, "POST"); writes++;
      if (mode === "lost_response") throw new TypeError("private-provider-body credential-like diagnostics");
      if (mode === "server_error") return Response.json({ error: "private-provider-body" }, { status: 503 });
      if (mode === "malformed_success") return Response.json({ listing_id: 61001, shop_id: 10101 }, { status: 201 });
      if (mode === "wrong_shop") return Response.json({ ...rawListing(), shop_id: 99999 }, { status: 201 });
      if (mode === "stalled_body") return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('{"listing_id":')); } }), { status: 201 });
      return Response.json({ error: "private-provider-body" }, { status: mode === "validation" ? 400 : mode === "permission" ? 403 : 429, headers: { "retry-after": "3" } });
    } }).session(accessToken, context());
    await assert.rejects(session.createDraft(approved), (error: unknown) => {
      const expected = mode === "validation" ? "validation" : mode === "permission" ? "permission" : mode === "rate_limit" ? "retryable" : "outcome_unknown";
      assert.ok(errorKind(expected)(error)); const failure = error as EtsyPublishError;
      assert.equal(failure.remoteListingId, mode === "malformed_success" ? "61001" : null); if (mode === "rate_limit") assert.equal(failure.retryAfterSeconds, 3); return true;
    });
    assert.equal(writes, 1);
  }
});

test("PP028 validation, currency, authority and current app approval fail before an outbound write", async () => {
  let writes = 0, reads = 0; const config = configuration();
  const session = createEtsyPublishProvider(config, { fetch: async (_input, init = {}) => { if (init.method === "GET") reads++; else writes++; return Response.json({ shop_id: 10101, shop_name: "CosyHousePrints", currency_code: "USD" }); } }).session(accessToken, context());
  await assert.rejects(session.createDraft(approved), (error: unknown) => errorKind("validation")(error) && (error as EtsyPublishError).field === "currency"); assert.equal(reads, 1); assert.equal(writes, 0);
  await assert.rejects(session.createDraft({ ...approved, type: "digital" } as unknown as EtsyDraftListingInput), (error: unknown) => errorKind("validation")(error) && (error as EtsyPublishError).field === "type"); assert.equal(reads, 1);
  await assert.rejects(session.replaceInventory("61001", { ...inventory, skuOnProperty: ["999999"] }), errorKind("validation")); assert.equal(reads, 1);
  await assert.rejects(session.replaceInventory("61001", { ...inventory, products: inventory.products.map((product) => ({ ...product, offerings: product.offerings.map((offering) => ({ ...offering, readinessStateId: "9007199254740993" })) })) }), errorKind("validation")); assert.equal(reads, 1, "An int64 JSON ID beyond exact numeric representation is blocked, rather than rounded into another provider record.");
  const guarded = createEtsyPublishProvider(config, { fetch: async () => { reads++; throw new Error("No request expected."); } }).session(accessToken, context(), { beforeRequest: async () => { throw new Error("The exact approval is no longer current."); } });
  await assert.rejects(guarded.createDraft(approved), /approval is no longer current/u); assert.equal(reads, 1);
  config.deployment.approvedScopes = ["shops_r", "listings_r"]; await assert.rejects(session.createDraft(approved), errorKind("permission")); assert.equal(reads, 1); assert.equal(writes, 0);
});

test("PP028 read-only reconciliation traverses every draft page and reports exact multi-field evidence without claiming title-based identity", async () => {
  const listings = Array.from({ length: 105 }, (_, index) => ({ ...rawListing(61001 + index), description: index === 101 ? approved.description : "Different draft wording" }));
  const requests: URL[] = [];
  const session = createEtsyPublishProvider(configuration(), { fetch: async (input, init = {}) => { const url = new URL(String(input)); requests.push(url); assert.equal(init.method, "GET"); assert.equal(url.searchParams.get("state"), "draft"); const offset = Number(url.searchParams.get("offset")); return Response.json({ count: listings.length, results: listings.slice(offset, offset + 100) }); } }).session(accessToken, context());
  const evidence = await session.findDraftCandidates({ createdAfter: 1_796_249_999, excludedListingIds: ["61001"], expected: approved });
  assert.equal(evidence.complete, true); assert.equal(evidence.automaticIdentityProven, false); assert.equal(evidence.candidates.length, 104); assert.equal(evidence.candidates.filter((candidate) => candidate.exactContent).length, 1); assert.equal(evidence.candidates.find((candidate) => candidate.exactContent)?.listing.listingId, "61102"); assert.ok(evidence.candidates.every((candidate) => candidate.exactContent || candidate.mismatches.includes("description"))); assert.deepEqual(requests.map((url) => url.searchParams.get("offset")), ["0", "100"]);
  assert.equal((await session.findDraftCandidates({ createdAfter: 0, excludedListingIds: [], expected: approved })).candidates.length, 105, "The worker can enumerate an entire pre-create baseline from the Unix epoch.");
});

test("PP028 deployment write approval cannot expand an old pending consent or refreshed read-only token", async () => {
  const config = configuration(), returned: { scope: string | undefined } = { scope: undefined };
  const provider = createEtsyProvider(config, { fetch: async () => Response.json({ access_token: accessToken, refresh_token: "424242.fixture-private-refresh", expires_in: 3600, token_type: "Bearer", ...(returned.scope === undefined ? {} : { scope: returned.scope }) }) });
  const verifier = randomBytes(48).toString("base64url"), state = randomBytes(32).toString("base64url");
  assert.equal(new URL(provider.authorizationUrl({ state, codeVerifier: verifier })).searchParams.get("scope"), "shops_r listings_r listings_w");
  assert.deepEqual((await provider.exchange({ code: "old-pending-read-consent", codeVerifier: verifier, scopes: ["shops_r", "listings_r"] })).scopes, ["shops_r", "listings_r"]);
  assert.deepEqual((await provider.refresh("424242.fixture-read-refresh", ["shops_r", "listings_r"])).scopes, ["shops_r", "listings_r"]);
  returned.scope = "shops_r listings_r listings_w";
  await assert.rejects(provider.refresh("424242.fixture-read-refresh", ["shops_r", "listings_r"]));
  config.deployment.approvedScopes = ["shops_r", "listings_r"];
  assert.equal(new URL(provider.authorizationUrl({ state, codeVerifier: verifier })).searchParams.get("scope"), "shops_r listings_r");
});

test("PP028 write consent, refreshed grants, current owner authority and publication leases use the encrypted verified connection", async (t) => {
  const [{ createTestDatabase }, { resolvePersonalWorkspace }, { createShopRepository }, { createEtsyConnectionService }, { createEtsyCrypto }] = await Promise.all([import("./helpers/database"), import("../lib/data/workspaces"), import("../lib/workspaces/shops"), import("../lib/etsy/connections"), import("../lib/etsy/crypto")]);
  const database = await createTestDatabase(); t.after(() => database.close()); const config = configuration(), crypto = createEtsyCrypto(config.encryptionKey); let clock = new Date(), serial = 0, grantedScope = "shops_r listings_r listings_w", writes = 0, requests = 0, guards = 0;
  const actor = await database.prisma.user.create({ data: { id: randomUUID(), name: "Publishing owner", email: "publishing-owner@example.test", role: "seller", emailVerified: true } }); const workspace = await resolvePersonalWorkspace(database.prisma, actor), shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints" });
  const transport: typeof fetch = async (input, init = {}) => { requests++; const path = new URL(String(input)).pathname;
    if (path.endsWith("/oauth/token")) return Response.json({ access_token: `424242.private-publishing-access-${++serial}`, refresh_token: `424242.private-publishing-refresh-${serial}`, expires_in: 3600, token_type: "Bearer", scope: grantedScope });
    if (path.endsWith("/users/me")) return Response.json({ user_id: 424242, shop_id: 10101 });
    if (path === "/v3/application/shops/10101") return Response.json({ user_id: 424242, shop_id: 10101, shop_name: "CosyHousePrints", currency_code: "GBP" });
    if (init.method === "POST" && path.endsWith("/listings")) { writes++; return Response.json(rawListing(), { status: 201 }); }
    throw new Error("Unexpected private fixture endpoint."); };
  const connection = createEtsyConnectionService({ database: database.prisma, configuration: config, crypto, provider: createEtsyProvider(config, { fetch: transport }), publishingProvider: createEtsyPublishProvider(config, { fetch: transport }), now: () => clock });
  async function bind() { const started = await connection.start(actor, workspace.id, shop.id, "bound-publication-session"), consent = new URL(started.authorizationUrl); assert.equal(consent.searchParams.get("scope"), "shops_r listings_r listings_w"); assert.equal((await connection.callback(actor, "bound-publication-session", { state: consent.searchParams.get("state"), code: "fixture-code" })).outcome, "confirmation_required"); assert.equal((await connection.confirm(actor, workspace.id, shop.id, "bound-publication-session", { attemptId: started.attemptId })).connection.status, "connected"); }
  await bind(); let expected = await connection.assertPublishAllowed(actor, workspace.id, shop.id); const originalRequests = requests;
  await assert.rejects(connection.withPublishSession(actor, workspace.id, shop.id, { ...expected, generation: expected.generation + 1 }, async () => undefined), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 409)); assert.equal(requests, originalRequests);
  const result = await connection.withPublishSession(actor, workspace.id, shop.id, expected, async (session) => { for (let i = 0; i < 5; i++) { await session.getShop(); clock = new Date(clock.getTime() + 45_000); } return session.createDraft(approved); }, async () => { guards++; });
  assert.equal(result.listingId, "61001"); assert.equal(writes, 1); assert.equal(guards, 8); assert.equal((await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: shop.id } })).operationId, null);
  const abandonedOperation = randomUUID();
  await database.prisma.etsyShopConnection.update({ where: { shopId: shop.id }, data: { operationId: abandonedOperation, operationExpiresAt: new Date(clock.getTime() - 1) } });
  const beforeRecovery = requests;
  await assert.rejects(connection.withPublishSession(actor, workspace.id, shop.id, expected, async () => undefined), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 409));
  assert.equal(requests, beforeRecovery, "An expired operation cannot be reclaimed without the independent current durable-job guard.");
  let recoveryGuards = 0;
  assert.equal((await connection.withPublishSession(actor, workspace.id, shop.id, expected, (session) => session.getShop(), async () => { recoveryGuards++; })).shopId, "10101");
  assert.equal(recoveryGuards, 2); assert.equal(writes, 1); assert.equal((await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: shop.id } })).operationId, null);
  const recovery = await database.prisma.etsyConnectionEvent.findFirstOrThrow({ where: { shopId: shop.id, event: "publication_lease_reclaimed" } });
  assert.equal((recovery.details as { previousOperationId: string }).previousOperationId, abandonedOperation);
  class WorkerDecisionRequired extends Error { readonly kind = "uncertain_create"; }
  const domainError = new WorkerDecisionRequired("The worker requires the owner's explicit remote identity decision.");
  await assert.rejects(connection.withPublishSession(actor, workspace.id, shop.id, expected, async () => { throw domainError; }), (error: unknown) => error === domainError, "Trusted worker domain errors retain their identity so an uncertain create stays held rather than being retried automatically.");
  assert.equal(writes, 1); assert.equal((await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: shop.id } })).operationId, null, "The current connection lease is finalized before the worker classifies its held outcome.");
  const row = await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: shop.id } }), aad = JSON.stringify(["etsy", "tokens", workspace.id, shop.id]); const tokens = JSON.parse(crypto.decrypt(row.encryptedTokens!, aad)); tokens.expiresAt = new Date(clock.getTime() - 1).toISOString(); await database.prisma.etsyShopConnection.update({ where: { shopId: shop.id }, data: { encryptedTokens: crypto.encrypt(JSON.stringify(tokens), aad) } });
  grantedScope = "shops_r listings_r"; let entered = false;
  await assert.rejects(connection.withPublishSession(actor, workspace.id, shop.id, expected, async () => { entered = true; }), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 409)); assert.equal(entered, false); assert.equal(writes, 1);
  const reduced = await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: shop.id } }); assert.deepEqual(JSON.parse(crypto.decrypt(reduced.encryptedTokens!, aad)).scopes, ["shops_r", "listings_r"]); assert.equal(reduced.operationId, null);
  await assert.rejects(connection.assertPublishAllowed(actor, workspace.id, shop.id));
  grantedScope = "shops_r listings_r listings_w"; await bind(); expected = await connection.assertPublishAllowed(actor, workspace.id, shop.id); let guardCount = 0;
  await assert.rejects(connection.withPublishSession(actor, workspace.id, shop.id, expected, (session) => session.createDraft(approved), async () => { if (++guardCount === 3) await database.prisma.user.update({ where: { id: actor.id }, data: { banned: true } }); }), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 403)); assert.equal(writes, 1, "Losing current authority immediately before POST prevents the already-open publication from writing.");
});
