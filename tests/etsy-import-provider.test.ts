import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { ETSY_SCOPES, type EtsyConfiguration } from "../lib/etsy/config";
import { createEtsyProvider, EtsyProviderError } from "../lib/etsy/provider";
import { createEtsyImportProvider, ETSY_IMPORT_STATES, type EtsyImportReadProgress } from "../lib/etsy/import-provider";

function configuration(): EtsyConfiguration { return { clientId: "import-fixture-key", sharedSecret: "import-fixture-shared-secret", encryptionKey: randomBytes(32).toString("base64"), redirectUri: "https://doodlefleet.example.test/api/etsy/callback", deployment: { accessLevel: "commercial", approvalReference: "Read-only import fixture approval", approvedAt: "2026-11-20", approvedScopes: ["shops_r", "listings_r"], allowedUserIds: [], allowedEtsyUserIds: [] } }; }
const token = "424242.private-import-access-token";
function listing(listingId: number, state = "active") { return { listing_id: listingId, shop_id: 10101, title: "Kingfisher " + listingId, state, type: "physical", description: "Original Etsy wording", tags: ["Kingfisher"] }; }
function product(productId: number, sku: string) { return { product_id: productId, sku, is_deleted: false, property_values: [{ property_name: "Size", values: ["A4"] }], offerings: [{ offering_id: productId + 1_000_000 }] }; }
function safeError(kind: string) { return (error: unknown) => error instanceof EtsyProviderError && error.kind === kind && !error.message.includes("private-import") && !error.message.includes("provider-secret"); }

test("PP027 provider traverses every listing state/page and retains exact product IDs and SKUs through GET-only inventory reads", async () => {
  const config = configuration(), requests: URL[] = []; let guards = 0;
  const transport: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input)); requests.push(url);
    assert.equal(url.origin, "https://api.etsy.com"); assert.equal(init.method, "GET"); assert.equal(init.cache, "no-store"); assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + token); assert.equal(new Headers(init.headers).get("x-api-key"), config.clientId + ":" + config.sharedSecret);
    assert.ok(!url.href.includes(token) && !url.href.includes(config.sharedSecret));
    if (url.pathname.endsWith("/listings")) {
      const state = url.searchParams.get("state")!; const rows = state === "active" ? [listing(1), listing(2), listing(3)] : state === "draft" ? [listing(4,"draft")] : state === "expired" ? [listing(5,"expired")] : [];
      const offset = Number(url.searchParams.get("offset")); assert.equal(url.searchParams.get("limit"), "2");
      return Response.json({ count: rows.length, results: rows.slice(offset, offset + 2) });
    }
    if (url.pathname.endsWith("/5/inventory")) return Response.json({ error: "Legacy without inventory" }, { status: 404 });
    return Response.json({ products: [product(80001, " KING-A4 "), product(80002,"king-A3"), { ...product(80003,"DELETED"), is_deleted: true }] });
  };
  const rows = await createEtsyImportProvider(config, { fetch: transport, pageSize: 2 }).read(token, "10101", { beforeRequest: async () => { guards++; } });
  assert.equal(rows.length, 5); assert.equal(guards, requests.length);
  assert.deepEqual(new Set(requests.filter((url) => url.pathname.endsWith("/listings")).map((url) => url.searchParams.get("state"))), new Set(ETSY_IMPORT_STATES));
  assert.ok(requests.some((url) => url.searchParams.get("offset") === "2"));
  assert.deepEqual(rows[0].variations.map((item) => [item.variationId,item.sku]), [["80001"," KING-A4 "],["80002","king-A3"]]);
  assert.deepEqual(rows[0].variations[0].properties,[{ name:"Size",value:"A4" }]);
  assert.equal(rows.at(-1)!.inventoryAvailable, false); assert.deepEqual(rows.at(-1)!.variations, []);
  assert.equal(rows[0].description,"Original Etsy wording"); assert.deepEqual(rows[0].tags,["Kingfisher"]);
  assert.doesNotMatch(JSON.stringify(rows), /private-import-access-token|import-fixture-shared-secret/u);
});

test("shop catalogue retains optional Etsy links and thumbnails and reports bounded read progress", async () => {
  const progress: EtsyImportReadProgress[] = [];
  const rows = [
    { ...listing(1), url: "https://www.etsy.com/listing/1/nursery-print", images: [{ url_170x135: "https://i.etsystatic.com/fixture/il_170x135.jpg" }] },
    { ...listing(2), url: "https://untrusted.example.test/listing/2", images: [{ url_170x135: "javascript:unsafe" }] },
  ];
  const provider = createEtsyImportProvider(configuration(), { fetch: async (input, init) => {
    const url = new URL(String(input)); assert.equal(init?.method, "GET");
    if (url.pathname.endsWith("/listings")) {
      assert.equal(url.searchParams.get("includes"), "Images");
      const entries = url.searchParams.get("state") === "active" ? rows : [];
      return Response.json({ count: entries.length, results: entries });
    }
    return Response.json({ products: [] });
  } });
  const result = await provider.read(token, "10101", { onProgress: async (value) => { progress.push(value); } });
  assert.equal(result[0].url, rows[0].url); assert.equal(result[0].thumbnailUrl, "https://i.etsystatic.com/fixture/il_170x135.jpg");
  assert.equal(result[1].url, undefined); assert.equal(result[1].thumbnailUrl, undefined);
  assert.deepEqual(progress[0], { phase: "listings", fetched: 0, checked: 0, total: null });
  assert.deepEqual(progress.at(-1), { phase: "inventory", fetched: 2, checked: 2, total: 2 });
  assert.ok(progress.every((entry) => entry.checked <= entry.fetched));
});

test("PP027 provider fetches past the first 100 rows without paginating the complete inventory products array", async () => {
  const seen: URL[] = [];
  const rows = Array.from({ length: 105 }, (_, index) => listing(index+1));
  const reader = createEtsyImportProvider(configuration(), { fetch: async (input) => {
    const url = new URL(String(input)); seen.push(url);
    if (url.pathname.endsWith("/listings")) { const filtered = url.searchParams.get("state") === "active" ? rows : []; const offset = Number(url.searchParams.get("offset")); return Response.json({ count:filtered.length,results:filtered.slice(offset,offset+100) }); }
    return Response.json({ products: [] });
  } });
  assert.equal((await reader.read(token,"10101")).length,105);
  assert.deepEqual(seen.filter((url) => url.searchParams.get("state") === "active").map((url) => url.searchParams.get("offset")),["0","100"]);
  assert.equal(seen.filter((url) => url.pathname.endsWith("/inventory")).length,105);
  assert.ok(seen.filter((url) => url.pathname.endsWith("/inventory")).every((url) => !url.searchParams.has("offset")));
});

test("PP027 shifting or duplicate pages fail without returning a misleading partial snapshot", async () => {
  for (const mode of ["changed_count","cross_state_duplicate","empty_page","too_large"] as const) {
    const reader = createEtsyImportProvider(configuration(),{ pageSize:1, maximumListings:5, fetch:async (input) => {
      const url = new URL(String(input)); const state = url.searchParams.get("state"), offset = Number(url.searchParams.get("offset"));
      if (mode === "too_large") return Response.json({ count:6,results:[] });
      if (mode === "cross_state_duplicate") return Response.json({ count:1,results:[listing(1,state!)] });
      if (state !== "active") return Response.json({ count:0,results:[] });
      return Response.json({ count:mode === "changed_count" && offset ? 3 : 2,results:offset ? [] : [listing(1)] });
    } });
    await assert.rejects(reader.read(token,"10101"),(error:unknown) => error instanceof EtsyProviderError && ["transient","invalid_response"].includes(error.kind));
  }
  let requests = 0;
  await assert.rejects(createEtsyImportProvider(configuration(), { fetch: async () => { requests++; return Response.json({ count: 20_001, results: [] }); } }).read(token, "10101"), /safe listing or response-size limit/u);
  assert.equal(requests, 1, "The app's complete-snapshot limit is rejected before fetching any inventory.");
});

test("PP027 provider rejects wrong-shop, unsafe identifier and conflicting inventory identities rather than matching them", async () => {
  for (const mode of ["foreign_shop","unsafe_id","duplicate_product"] as const) {
    const reader = createEtsyImportProvider(configuration(), { fetch:async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/listings")) { const first = url.searchParams.get("state") === "active"; return Response.json({ count:first?1:0,results:first?[{ ...listing(1), ...(mode === "foreign_shop" ? { shop_id:90909 } : mode === "unsafe_id" ? { listing_id:Number.MAX_SAFE_INTEGER+1 } : {}) }]:[] }); }
      return Response.json({ products:[product(1,"KING-A4"),product(1,"KING-A3")] });
    } });
    await assert.rejects(reader.read(token,"10101"),safeError("invalid_response"));
  }
});

test("PP027 provider reports retryable/credential failures safely and bounds stalled headers and body streams", async () => {
  for (const [status,kind] of [[429,"transient"],[503,"transient"],[401,"unauthorized"],[403,"forbidden"]] as const) {
    const reader = createEtsyImportProvider(configuration(),{ fetch:async()=>Response.json({ error:"provider-secret-body" },{ status,headers:{"retry-after":"2"} }) });
    await assert.rejects(reader.read(token,"10101"),(error:unknown) => safeError(kind)(error) && (status !== 429 || (error as EtsyProviderError).retryAfterSeconds === 2));
  }
  for (const body of [false,true]) {
    const reader = createEtsyImportProvider(configuration(),{ timeoutMs:15, fetch:async()=>body ? new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('{"count":')); } })) : new Promise<Response>(()=>{}) });
    await assert.rejects(reader.read(token,"10101"),safeError("transient"));
  }
  let network = 0;
  await assert.rejects(createEtsyImportProvider(configuration(),{ fetch:async()=>{ network++;return Response.json({}); } }).read(token,"10101",{ beforeRequest:async()=>{ throw new Error("The current workspace grant was revoked."); } }),/workspace grant was revoked/u);
  assert.equal(network,0);
});

test("PP027 read consent is explicit, bound at start and cannot expand through a changed deployment or refresh", async () => {
  assert.deepEqual(ETSY_SCOPES,["shops_r"]);
  const config = configuration(), verifier = randomBytes(48).toString("base64url"), state = randomBytes(32).toString("base64url");
  let returnedScope: string | undefined; let requests = 0;
  const provider = createEtsyProvider(config,{ fetch:async()=>{ requests++;return Response.json({ access_token:token,refresh_token:"424242.private-import-refresh",token_type:"Bearer",expires_in:3600,...(returnedScope === undefined?{}:{scope:returnedScope}) }); } });
  assert.equal(new URL(provider.authorizationUrl({state,codeVerifier:verifier})).searchParams.get("scope"),"shops_r listings_r");
  // The caller's encrypted consent envelope, not today's config, defines the grant.
  assert.deepEqual((await provider.exchange({code:"old-pending-code",codeVerifier:verifier,scopes:["shops_r"]})).scopes,["shops_r"]);
  assert.deepEqual((await provider.exchange({code:"new-pending-code",codeVerifier:verifier,scopes:["shops_r","listings_r"]})).scopes,["shops_r","listings_r"]);
  assert.deepEqual((await provider.refresh("424242.private-refresh",["shops_r"])).scopes,["shops_r"]);
  returnedScope="shops_r";
  assert.deepEqual((await provider.refresh("424242.private-refresh",["shops_r","listings_r"])).scopes,["shops_r"]);
  returnedScope="shops_r listings_r";
  await assert.rejects(provider.refresh("424242.private-refresh",["shops_r"]),safeError("forbidden"));
  config.deployment.approvedScopes=["shops_r"]; const before=requests;
  assert.throws(()=>provider.exchange({code:"approval-revoked-code",codeVerifier:verifier,scopes:["shops_r","listings_r"]}),safeError("forbidden"));
  assert.equal(requests,before);
  let reads=0;
  await assert.rejects(createEtsyImportProvider(config,{fetch:async()=>{reads++;return Response.json({});}}).read(token,"10101"),safeError("forbidden"));
  assert.equal(reads,0);
});

test("PP027 encrypted consent and refresh retain actual grants while a long listing read renews its owned lease", async (t) => {
  const [{ createTestDatabase }, { resolvePersonalWorkspace }, { createShopRepository }, { createEtsyConnectionService }, { createEtsyCrypto }] = await Promise.all([
    import("./helpers/database"), import("../lib/data/workspaces"), import("../lib/workspaces/shops"), import("../lib/etsy/connections"), import("../lib/etsy/crypto"),
  ]);
  const database = await createTestDatabase(); t.after(() => database.close());
  const config = configuration(), crypto = createEtsyCrypto(config.encryptionKey);
  const actor = await database.prisma.user.create({ data: { id: randomUUID(), name: "Import grant fixture", email: "import-grant@example.test", role: "seller", emailVerified: true } });
  const workspace = await resolvePersonalWorkspace(database.prisma, actor), shops = createShopRepository(database.prisma), session = "fixture-bound-session";
  let clock = new Date(), serial = 0, returnedScope: string | undefined, advanceReads = false, listingReads = 0, refreshes = 0;
  let expectedVerifier = "";
  const transport: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input)); assert.equal(url.origin, "https://api.etsy.com");
    if (url.pathname.endsWith("/oauth/token")) {
      const fields = new URLSearchParams(String(init.body));
      if (fields.get("grant_type") === "authorization_code") assert.equal(fields.get("code_verifier"), expectedVerifier);
      else { assert.equal(fields.get("grant_type"), "refresh_token"); refreshes++; }
      return Response.json({ access_token: `424242.private-import-access-${++serial}`, refresh_token: `424242.private-import-refresh-${serial}`, token_type: "Bearer", expires_in: 3600, ...(returnedScope === undefined ? {} : { scope: returnedScope }) });
    }
    assert.equal(init.method, "GET");
    if (url.pathname.endsWith("/users/me")) return Response.json({ user_id: 424242, shop_id: 10101 });
    if (url.pathname === "/v3/application/shops/10101") return Response.json({ user_id: 424242, shop_id: 10101, shop_name: "CosyHousePrints" });
    listingReads++;
    if (advanceReads) {
      const lease = await database.prisma.etsyShopConnection.findFirstOrThrow({ where: { operationId: { not: null } } });
      assert.ok(lease.operationExpiresAt && lease.operationExpiresAt > clock, "Each outbound read retains an owned current lease.");
      clock = new Date(clock.getTime() + 45_000);
    }
    if (url.pathname.endsWith("/listings")) return Response.json({ count: 0, results: [] });
    throw new Error("Unexpected local grant fixture endpoint.");
  };
  const service = createEtsyConnectionService({ database: database.prisma, configuration: config, crypto, provider: createEtsyProvider(config, { fetch: transport }), listingReader: createEtsyImportProvider(config, { fetch: transport }), now: () => clock });
  const aad = (kind: string, shopId: string, attemptId?: string) => JSON.stringify(["etsy", kind, workspace.id, shopId, ...(attemptId ? [attemptId] : [])]);
  const denied = (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 409);
  async function begin(shopId: string, legacy = false) {
    const started = await service.start(actor, workspace.id, shopId, session), url = new URL(started.authorizationUrl);
    const attempt = await database.prisma.etsyOAuthAttempt.findUniqueOrThrow({ where: { id: started.attemptId } });
    const envelope = JSON.parse(crypto.decrypt(attempt.encryptedVerifier!, aad("verifier", shopId, attempt.id))) as { verifier: string; scopes: string[] };
    expectedVerifier = envelope.verifier;
    assert.equal(createHash("sha256").update(expectedVerifier).digest("base64url"), url.searchParams.get("code_challenge"));
    if (legacy) await database.prisma.etsyOAuthAttempt.update({ where: { id: attempt.id }, data: { encryptedVerifier: crypto.encrypt(expectedVerifier, aad("verifier", shopId, attempt.id)) } });
    return { ...started, state: url.searchParams.get("state")!, scopes: envelope.scopes };
  }
  async function finish(shopId: string, attempt: Awaited<ReturnType<typeof begin>>) {
    assert.equal((await service.callback(actor, session, { state: attempt.state, code: "fixture-code" })).outcome, "confirmation_required");
    assert.equal((await service.confirm(actor, workspace.id, shopId, session, { attemptId: attempt.attemptId })).connection.status, "connected");
  }
  function stored(value: string, shopId: string) { return JSON.parse(crypto.decrypt(value, aad("tokens", shopId))) as { accessToken: string; scopes: string[]; expiresAt: string }; }
  const readable = await shops.create(actor, workspace.id, { name: "One Etsy shop with explicit listing grant history" });

  await t.test("a config upgrade during consent cannot add an unrequested listing grant when Etsy omits scope", async () => {
    const shop = readable;
    config.deployment.approvedScopes = ["shops_r"]; const attempt = await begin(shop.id); assert.deepEqual(attempt.scopes, ["shops_r"]);
    config.deployment.approvedScopes = ["shops_r", "listings_r"]; await finish(shop.id, attempt);
    const link = await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: shop.id } });
    assert.deepEqual(stored(link.encryptedTokens!, shop.id).scopes, ["shops_r"]);
    await assert.rejects(service.assertReadListingsAllowed(actor, workspace.id, shop.id), denied);
  });
  await t.test("a genuinely legacy encrypted verifier remains a shops-only grant after deployment upgrade", async () => {
    const shop = readable;
    config.deployment.approvedScopes = ["shops_r"]; const attempt = await begin(shop.id, true);
    config.deployment.approvedScopes = ["shops_r", "listings_r"]; await finish(shop.id, attempt);
    const link = await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: shop.id } });
    assert.deepEqual(stored(link.encryptedTokens!, shop.id).scopes, ["shops_r"]);
    await assert.rejects(service.readListings(actor, workspace.id, shop.id), denied);
  });
  await finish(readable.id, await begin(readable.id));
  await t.test("pagination lasting longer than the initial operation lifetime renews the same owned lease", async () => {
    const startedAt = clock.getTime(); advanceReads = true;
    const result = await service.readListings(actor, workspace.id, readable.id); advanceReads = false;
    assert.deepEqual(result.listings, []); assert.ok(clock.getTime() - startedAt > 120_000); assert.equal(listingReads, 5);
    const link = await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: readable.id } });
    assert.equal(link.operationId, null); assert.equal(link.status, "connected");
  });
  await t.test("a reduced refreshed grant is retained securely and requires reconnect before another import", async () => {
    const before = await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: readable.id } });
    const previous = stored(before.encryptedTokens!, readable.id); previous.expiresAt = new Date(clock.getTime() - 1).toISOString();
    await database.prisma.etsyShopConnection.update({ where: { shopId: readable.id }, data: { encryptedTokens: crypto.encrypt(JSON.stringify(previous), aad("tokens", readable.id)) } });
    returnedScope = "shops_r"; const reads = listingReads;
    await assert.rejects(service.readListings(actor, workspace.id, readable.id), denied);
    const after = await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: readable.id } });
    assert.deepEqual(stored(after.encryptedTokens!, readable.id).scopes, ["shops_r"]); assert.notEqual(stored(after.encryptedTokens!, readable.id).accessToken, previous.accessToken);
    assert.equal(refreshes, 1); assert.equal(listingReads, reads); assert.equal(after.operationId, null);
    await assert.rejects(service.assertReadListingsAllowed(actor, workspace.id, readable.id), denied);
    assert.doesNotMatch(JSON.stringify(await service.get(actor, workspace.id, readable.id)), /private-import-access|private-import-refresh|encryptedTokens/u);
  });
});
