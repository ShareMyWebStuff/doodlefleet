import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import { createResourceRepository } from "../lib/data/resources";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import type { WorkspaceActor } from "../lib/workspaces/access";
import { createInvitationService } from "../lib/workspaces/invitations";
import { createShopRepository } from "../lib/workspaces/shops";
import { createShopSetupService } from "../lib/workspaces/shop-setup";
import { emptyShopSetupContent } from "../lib/workspaces/shop-setup-policy";
import { createEtsyConnectionService } from "../lib/etsy/connections";
import { createEtsyCrypto } from "../lib/etsy/crypto";
import { createEtsyProvider } from "../lib/etsy/provider";
import type { EtsyConfiguration } from "../lib/etsy/config";
import { createTestDatabase } from "./helpers/database";

register(new URL("./helpers/next-server-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
type Identity = WorkspaceActor & { email: string; cookie: string; sessionId: string };
const statusError = (status: number) => (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === status);
const pgError = (code: string) => (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === code);
const json = (value: unknown) => JSON.parse(JSON.stringify(value));

test("PP-012 preserves genuine PP-011 shop settings, pending connection hints and buyer evidence during additive migration", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202060000_shop_setup_configuration" });
  t.after(() => database.close());
  await database.pool.query("INSERT INTO \"user\" (id,name,email,role,\"emailVerified\") VALUES ('legacy-etsy-owner','Legacy Etsy merchant','legacy-etsy-owner@example.test','seller',true)");
  await database.pool.query("INSERT INTO workspaces (id,owner_id,name) VALUES ('legacy-etsy-workspace','legacy-etsy-owner','CosyHousePrints existing workspace')");
  await database.pool.query("INSERT INTO shops (id,owner_id,workspace_id,name,created_at,updated_at) VALUES ('legacy-etsy-shop','legacy-etsy-owner','legacy-etsy-workspace','CosyHousePrints','2026-11-28T09:01:02.123456Z','2026-11-29T10:02:03.654321Z')");
  await database.pool.query("INSERT INTO marketplace_connections (id,owner_id,workspace_id,shop_id,marketplace,external_shop_id,status,created_at) VALUES ('legacy-etsy-pending','legacy-etsy-owner','legacy-etsy-workspace','legacy-etsy-shop','etsy','merchant-entered-hint','pending','2026-11-29T10:03:00.123456Z')");
  await database.pool.query("INSERT INTO listings (id,owner_id,workspace_id,title) VALUES ('legacy-etsy-draft','legacy-etsy-owner','legacy-etsy-workspace','Existing T-Rex nursery print')");
  const content = { ...emptyShopSetupContent(), sections: [{ id: "11111111-1111-4111-8111-111111111111", title: "Nursery Prints" }], branding: { logoReference: "Existing logo asset", bannerReference: "Existing banner asset" } };
  const groups = { sections: 2, branding: 2, about: 1, policies: 1, delivery: 1, product_options: 1 };
  await database.pool.query("INSERT INTO shop_configurations (shop_id,workspace_id,channel,revision,content,group_revisions,created_at,updated_at) VALUES ('legacy-etsy-shop','legacy-etsy-workspace','etsy',2,$1::jsonb,$2::jsonb,'2026-11-29T10:04:00.123456Z','2026-11-29T10:05:00.654321Z')", [JSON.stringify(content), JSON.stringify(groups)]);
  await database.pool.query("INSERT INTO shop_channel_confirmations (id,shop_id,workspace_id,request_key,\"group\",channel,fingerprint,configuration_revision,confirmation_date,reference,actor_id,actor_name,recorded_at) VALUES ('legacy-etsy-confirmation','legacy-etsy-shop','legacy-etsy-workspace','22222222-2222-4222-8222-222222222222','branding','etsy',$1,2,'2026-11-29','Existing external banner check','legacy-etsy-owner','Legacy Etsy merchant','2026-11-29T10:06:00.123456Z')", ["a".repeat(64)]);
  await database.pool.query("INSERT INTO shop_buyer_reviews (id,shop_id,workspace_id,request_key,device,channel,shop_url,review_date,outcome,issues,next_action,configuration_revision,fingerprint,actor_id,actor_name,recorded_at) VALUES ('legacy-etsy-mobile-issue','legacy-etsy-shop','legacy-etsy-workspace','33333333-3333-4333-8333-333333333333','mobile','etsy','https://shop.example.test/CosyHousePrints','2026-11-29','issues','Original mobile crop issue','Adjust the banner',2,$1,'legacy-etsy-owner','Legacy Etsy merchant','2026-11-29T10:07:00.123456Z')", ["b".repeat(64)]);
  await database.pool.query("INSERT INTO shop_buyer_reviews (id,shop_id,workspace_id,request_key,device,channel,shop_url,review_date,outcome,issues,configuration_revision,fingerprint,follow_up_to_id,actor_id,actor_name,recorded_at) VALUES ('legacy-etsy-mobile-pass','legacy-etsy-shop','legacy-etsy-workspace','44444444-4444-4444-8444-444444444444','mobile','etsy','https://shop.example.test/CosyHousePrints','2026-11-30','passed','Existing crop resolution',2,$1,'legacy-etsy-mobile-issue','legacy-etsy-owner','Legacy Etsy merchant','2026-11-30T10:07:00.654321Z')", ["b".repeat(64)]);
  await database.pool.query("INSERT INTO shop_setup_events (id,shop_id,workspace_id,event,actor_id,actor_name,details,created_at) VALUES ('legacy-etsy-event','legacy-etsy-shop','legacy-etsy-workspace','buyer_reviewed','legacy-etsy-owner','Legacy Etsy merchant','{\"device\":\"mobile\",\"outcome\":\"passed\"}'::jsonb,'2026-11-30T10:07:00.654321Z')");
  const tables = ["user", "workspaces", "shops", "marketplace_connections", "listings", "shop_configurations", "shop_channel_confirmations", "shop_buyer_reviews", "shop_setup_events"];
  const columns = new Map<string, Set<string>>();
  for (const table of tables) columns.set(table, new Set((await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1", [table])).rows.map((row) => row.column_name)));
  async function records() {
    const result: Record<string, unknown[]> = {};
    for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(Object.entries(row.data).filter(([key]) => columns.get(table)!.has(key)))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return result;
  }
  const before = await records();
  await database.migrate();
  assert.deepEqual(await records(), before, "Existing hints, shop content, microsecond timestamps, drafts and immutable buyer evidence must remain unchanged.");
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});

test("PP-012 Etsy consent binds a verified shop and health evidence without exposing credentials or losing local work", async (t) => {
  const database = await createTestDatabase();
  const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY", "ETSY_CLIENT_ID", "ETSY_SHARED_SECRET", "ETSY_REDIRECT_URI", "ETSY_TOKEN_ENCRYPTION_KEY", "ETSY_APP_ACCESS_LEVEL", "ETSY_APP_APPROVAL_REFERENCE", "ETSY_APP_APPROVED_AT", "ETSY_APP_APPROVED_SCOPES", "ETSY_ALLOWED_USER_IDS", "ETSY_ALLOWED_ETSY_USER_IDS"];
  const savedEnvironment = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const savedFetch = globalThis.fetch;
  const authSecret = randomBytes(48).toString("hex");
  const configuration: EtsyConfiguration = {
    clientId: "fixture-etsy-keystring", sharedSecret: "fixture-etsy-shared-secret", redirectUri: baseURL + "/api/etsy/callback", encryptionKey: randomBytes(32).toString("base64"),
    deployment: { accessLevel: "commercial", approvalReference: "Mock fixture approval only; not live verification", approvedAt: "2026-11-20", approvedScopes: ["shops_r"], allowedUserIds: [], allowedEtsyUserIds: [] },
  };
  Object.assign(process.env, {
    DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: authSecret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false",
    ETSY_CLIENT_ID: configuration.clientId, ETSY_SHARED_SECRET: configuration.sharedSecret, ETSY_REDIRECT_URI: configuration.redirectUri, ETSY_TOKEN_ENCRYPTION_KEY: configuration.encryptionKey,
    ETSY_APP_ACCESS_LEVEL: "commercial", ETSY_APP_APPROVAL_REFERENCE: configuration.deployment.approvalReference, ETSY_APP_APPROVED_AT: configuration.deployment.approvedAt, ETSY_APP_APPROVED_SCOPES: "shops_r", ETSY_ALLOWED_USER_IDS: "", ETSY_ALLOWED_ETSY_USER_IDS: "",
  });
  t.after(async () => {
    globalThis.fetch = savedFetch;
    await getDatabase().$disconnect();
    await database.close();
    for (const [key, value] of Object.entries(savedEnvironment)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  });
  const verificationEmails: AuthEmail[] = []; const invitationEmails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret: authSecret, trustRailwayProxy: true, sendEmail: async (message) => { verificationEmails.push(message); } });
  const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async (message) => { invitationEmails.push(message); } });
  let accountNumber = 0;
  async function identity(name: string): Promise<Identity> {
    const email = name + "@example.test"; const ip = "192.0.2." + (++accountNumber);
    const signup = await auth.handler(new Request(baseURL + "/api/auth/sign-up/email", { method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify({ name, email, password: "EtsyFixture1234!", callbackURL: "/dashboard" }) }));
    assert.equal(signup.status, 200); const { user } = await signup.json();
    const link = verificationEmails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link, "Verification mail must be captured locally.");
    const verified = await auth.handler(new Request(link, { headers: { origin: baseURL, "x-real-ip": ip } })); assert.equal(verified.status, 302);
    const cookie = verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; "); assert.ok(cookie.includes("session_token="));
    const session = await auth.api.getSession({ headers: new Headers({ cookie }), query: { disableCookieCache: true } }); assert.ok(session);
    return { id: user.id, email, role: "seller", emailVerified: true, cookie, sessionId: session.session.id };
  }
  const owner = await identity("etsy-fixture-owner"); const operator = await identity("etsy-fixture-operator"); const reviewer = await identity("etsy-fixture-reviewer"); const stranger = await identity("etsy-fixture-stranger"); const admin = await identity("etsy-fixture-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner); const otherWorkspace = await resolvePersonalWorkspace(database.prisma, stranger); const operatorWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  for (const [person, role] of [[operator, "operator"], [reviewer, "reviewer"]] as const) {
    await invitations.invite(owner, workspace.id, person.email, role);
    const link = invitationEmails.findLast((message) => message.to === person.email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link, "Invitation delivery must remain local.");
    await invitations.accept(person, new URL(link).pathname.split("/").at(-1)!);
  }
  const shops = createShopRepository(database.prisma); const generic = createResourceRepository(database.prisma);
  const shop = await shops.create(owner, workspace.id, { name: "CosyHousePrints" }); const secondShop = await shops.create(owner, workspace.id, { name: "Second Etsy fixture shop" }); const foreignShop = await shops.create(stranger, otherWorkspace.id, { name: "Other merchant Etsy shop" }); const operatorShop = await shops.create(operator, operatorWorkspace.id, { name: "Operator's own shop" });
  const draft = await generic.create(owner, "listings", { title: "T-Rex nursery wall art" });
  const hint = await generic.create(owner, "connections", { shopId: shop.id, marketplace: "etsy", externalShopId: "unverified-merchant-hint" });
  const setup = createShopSetupService({ database: database.prisma });
  await setup.save(owner, workspace.id, shop.id, { revision: 0, channel: "etsy", content: { ...emptyShopSetupContent(), branding: { logoReference: "Existing CosyHousePrints logo", bannerReference: "Existing banner" } } });
  const originalLocal = { draft: await database.prisma.listing.findUniqueOrThrow({ where: { id: draft.id } }), setup: await database.prisma.shopConfiguration.findUniqueOrThrow({ where: { shopId: shop.id } }) };

  type ProviderIdentity = { userId: string; shopId: string; shopName: string };
  const cosy = { userId: "424242", shopId: "10101", shopName: "CosyHousePrints" };
  const wrong = { userId: "999999", shopId: "20202", shopName: "An entirely different Etsy shop" };
  const codes = new Map<string, { identity: ProviderIdentity; challenge: string }>(); const accessTokens = new Map<string, ProviderIdentity>(); const refreshTokens = new Map<string, { identity: ProviderIdentity; valid: boolean }>();
  const requests: { path: string; grant: string | null; access: string | null; refresh: string | null }[] = [];
  let serial = 0; let healthFailure: "none" | "rate_limit" | "timeout" | "unauthorized" | "forbidden" = "none"; let refreshRevoked = false; let healthFailureAfterRefresh = false;
  let blockedRefresh: { started: Promise<void>; entered: () => void; released: Promise<void>; release: () => void } | null = null;
  function blockRefresh() {
    let entered!: () => void; let release!: () => void;
    blockedRefresh = { started: new Promise<void>((resolve) => { entered = resolve; }), entered: () => entered(), released: new Promise<void>((resolve) => { release = resolve; }), release: () => { clearTimeout(timeout); release(); } };
    const timeout = setTimeout(() => release(), 5000);
    return blockedRefresh;
  }
  function tokens(person: ProviderIdentity) {
    const count = ++serial; const access = `${person.userId}.fixture-access-${count}`; const refresh = `${person.userId}.fixture-refresh-${count}`;
    accessTokens.set(access, person); refreshTokens.set(refresh, { identity: person, valid: true });
    return { access_token: access, refresh_token: refresh, expires_in: 3600, token_type: "Bearer", scope: "shops_r" };
  }
  const transport: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(url.origin, "https://api.etsy.com", "Every provider request is intercepted; live Etsy traffic is forbidden in this fixture.");
    const fields = new URLSearchParams(typeof init.body === "string" ? init.body : ""); const access = new Headers(init.headers).get("authorization")?.replace(/^Bearer /u, "") ?? null;
    requests.push({ path: url.pathname, grant: fields.get("grant_type"), access, refresh: fields.get("refresh_token") });
    if (url.pathname.endsWith("/oauth/token")) {
      assert.equal(fields.get("client_id"), configuration.clientId);
      if (fields.get("grant_type") === "authorization_code") {
        const accepted = codes.get(fields.get("code") ?? "");
        if (!accepted) return Response.json({ error: "invalid_grant", error_description: "fixture-code-must-not-leak" }, { status: 400 });
        assert.equal(createHash("sha256").update(fields.get("code_verifier") ?? "").digest("base64url"), accepted.challenge, "The exact persisted PKCE verifier must reach the server-side exchange.");
        assert.equal(fields.get("redirect_uri"), configuration.redirectUri);
        codes.delete(fields.get("code")!);
        return Response.json(tokens(accepted.identity));
      }
      const token = refreshTokens.get(fields.get("refresh_token") ?? "");
      if (blockedRefresh) { const gate = blockedRefresh; gate.entered(); await gate.released; }
      if (refreshRevoked || !token?.valid) return Response.json({ error: "invalid_grant", error_description: "fixture-refresh-must-not-leak" }, { status: 400 });
      token.valid = false;
      if (healthFailureAfterRefresh) { healthFailure = "rate_limit"; healthFailureAfterRefresh = false; }
      return Response.json(tokens(token.identity));
    }
    if (healthFailure === "timeout") throw new DOMException("fixture-provider-body-must-not-leak", "AbortError");
    if (healthFailure === "rate_limit") return Response.json({ error: "fixture-provider-body-must-not-leak" }, { status: 429, headers: { "retry-after": "3" } });
    if (healthFailure === "unauthorized") return Response.json({ error: "fixture-provider-body-must-not-leak" }, { status: 401 });
    if (healthFailure === "forbidden") return Response.json({ error: "fixture-provider-body-must-not-leak" }, { status: 403 });
    const person = access ? accessTokens.get(access) : null;
    if (!person) return Response.json({ error: "invalid_token" }, { status: 401 });
    if (url.pathname.endsWith("/users/me")) return Response.json({ user_id: Number(person.userId), shop_id: Number(person.shopId) });
    if (url.pathname === "/v3/application/shops/" + person.shopId) return Response.json({ user_id: Number(person.userId), shop_id: Number(person.shopId), shop_name: person.shopName });
    throw new Error("Unexpected fixture endpoint.");
  };
  globalThis.fetch = transport;
  let clock = new Date();
  const service = createEtsyConnectionService({ database: database.prisma, provider: createEtsyProvider(configuration, { fetch: transport }), crypto: createEtsyCrypto(configuration.encryptionKey), configuration, now: () => clock });
  const route = await import("../app/api/workspaces/[workspaceId]/shops/[shopId]/connections/etsy/route");
  const callbackRoute = await import("../app/api/etsy/callback/route");
  function request(method: string, actor?: Identity, body?: unknown, shopId = shop.id, workspaceId = workspace.id, origin = baseURL) { return new Request(`${baseURL}/api/workspaces/${workspaceId}/shops/${shopId}/connections/etsy`, { method, headers: { origin, ...(actor ? { cookie: actor.cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }); }
  async function apiGet(actor: Identity | undefined, shopId = shop.id, workspaceId = workspace.id) { const result = await route.GET(request("GET", actor, undefined, shopId, workspaceId), { params: Promise.resolve({ workspaceId, shopId }) }); assert.match(result.headers.get("cache-control") ?? "", /no-store/); return result; }
  async function apiCommand(actor: Identity, body: unknown, shopId = shop.id, workspaceId = workspace.id, origin = baseURL) { const result = await route.PATCH(request("PATCH", actor, body, shopId, workspaceId, origin), { params: Promise.resolve({ workspaceId, shopId }) }); assert.match(result.headers.get("cache-control") ?? "", /no-store/); return result; }
  async function begin(person = cosy, shopId = shop.id, actor = owner, workspaceId = workspace.id) {
    const started = await service.start(actor, workspaceId, shopId, actor.sessionId);
    const url = new URL(started.authorizationUrl); const state = url.searchParams.get("state"); const challenge = url.searchParams.get("code_challenge"); assert.ok(state && challenge);
    const code = "fixture-code-" + randomUUID(); codes.set(code, { identity: person, challenge });
    return { ...started, state, code };
  }
  async function consent(person = cosy, shopId = shop.id, actor = owner, workspaceId = workspace.id) { const started = await begin(person, shopId, actor, workspaceId); const result = await service.callback(actor, actor.sessionId, { state: started.state, code: started.code }); return { ...started, callback: result }; }
  async function bind(person = cosy, shopId = shop.id, actor = owner, workspaceId = workspace.id) { const candidate = await consent(person, shopId, actor, workspaceId); await service.confirm(actor, workspaceId, shopId, actor.sessionId, { attemptId: candidate.attemptId }); return candidate; }
  async function proof(shopId = shop.id) { return database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId } }); }
  async function localWorkSurvives() { assert.deepEqual(await database.prisma.listing.findUniqueOrThrow({ where: { id: draft.id } }), originalLocal.draft); assert.deepEqual(await database.prisma.shopConfiguration.findUniqueOrThrow({ where: { shopId: shop.id } }), originalLocal.setup); }
  function refreshCount() { return requests.filter((entry) => entry.grant === "refresh_token").length; }

  await t.test("only the verified workspace owner can start or change a shop link through real signed-in requests", async () => {
    assert.equal((await apiGet(undefined)).status, 401);
    assert.equal((await apiGet(owner)).status, 200);
    for (const person of [operator, reviewer, stranger, admin]) {
      assert.equal((await apiGet(person)).status, 403);
      assert.equal((await apiCommand(person, { action: "start" })).status, 403);
    }
    assert.equal((await apiGet(stranger, foreignShop.id, otherWorkspace.id)).status, 200);
    assert.equal((await apiGet(operator, operatorShop.id, operatorWorkspace.id)).status, 200);
    assert.equal((await apiGet(owner, foreignShop.id)).status, 404);
    assert.equal((await apiGet(owner, foreignShop.id, otherWorkspace.id)).status, 403);
    assert.equal((await apiCommand(owner, { action: "start" }, shop.id, workspace.id, "https://untrusted.example.test")).status, 403);
    assert.equal((await apiCommand(owner, { action: "confirm", attemptId: randomUUID(), shopId: secondShop.id })).status, 400);
    assert.equal(invitationEmails.length, 2);
    assert.equal(requests.length, 0, "Rejected requests must never exchange credentials with the provider.");
    await localWorkSurvives();
  });

  await t.test("a pending metadata hint is not authorisation and OAuth persists only hashed state plus encrypted PKCE", async () => {
    const initialResponse = await apiGet(owner); const initial = await initialResponse.json();
    assert.equal(initial.connection.status, "pending"); assert.equal(initial.connection.verifiedShop, null); assert.equal(initial.connection.lastSuccessfulCheck, null);
    assert.ok(initial.pendingHints.some((entry: { id: string }) => entry.id === hint.id));
    const attempt = await begin();
    const stored = await database.prisma.etsyOAuthAttempt.findUniqueOrThrow({ where: { id: attempt.attemptId } });
    assert.equal(stored.actorId, owner.id); assert.equal(stored.workspaceId, workspace.id); assert.equal(stored.shopId, shop.id);
    assert.equal(stored.stateHash, createHash("sha256").update(attempt.state).digest("hex")); assert.equal(stored.sessionHash, createHash("sha256").update(owner.sessionId).digest("hex"));
    assert.ok(stored.encryptedVerifier); assert.ok(!stored.encryptedVerifier.includes(attempt.state)); assert.ok(stored.expiresAt > clock && stored.expiresAt.getTime() <= clock.getTime() + 10 * 60_000);
    assert.equal(stored.encryptedCandidateTokens, null); assert.equal(stored.consumedAt, null);
    await assert.rejects(generic.update(owner, "connections", hint.id, { externalShopId: "changed-during-consent" }), statusError(409));
    await assert.rejects(generic.delete(owner, "connections", hint.id), statusError(409));
    await localWorkSurvives();
  });

  await t.test("callback state is single-use and bound to the same actor, sign-in session and local shop context", async () => {
    const attempt = await begin(); const beforeRequests = requests.length;
    await assert.rejects(service.callback(stranger, stranger.sessionId, { state: attempt.state, code: attempt.code }), statusError(403));
    await assert.rejects(service.callback(owner, "another-sign-in-session", { state: attempt.state, code: attempt.code }), statusError(403));
    const signIn = await auth.handler(new Request(baseURL + "/api/auth/sign-in/email", { method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": "192.0.2.77" }, body: JSON.stringify({ email: owner.email, password: "EtsyFixture1234!" }) }));
    assert.equal(signIn.status, 200); const newCookie = signIn.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    const newSessionCallback = await callbackRoute.GET(new Request(`${configuration.redirectUri}?state=${attempt.state}&code=${attempt.code}`, { headers: { cookie: newCookie } })); assert.equal(newSessionCallback.status, 403);
    assert.equal(requests.length, beforeRequests);
    const result = await service.callback(owner, owner.sessionId, { state: attempt.state, code: attempt.code }); assert.equal(result.outcome, "confirmation_required");
    const beforeReplay = requests.length;
    await assert.rejects(service.callback(owner, owner.sessionId, { state: attempt.state, code: attempt.code }), statusError(409));
    assert.equal(requests.length, beforeReplay, "A replay must not reach the code exchange again.");
    await assert.rejects(service.confirm(owner, workspace.id, secondShop.id, owner.sessionId, { attemptId: attempt.attemptId }), statusError(403));
    await assert.rejects(service.confirm(owner, workspace.id, shop.id, "another-sign-in-session", { attemptId: attempt.attemptId }), statusError(403));
    const candidate = await service.get(owner, workspace.id, shop.id, owner.sessionId); assert.equal(candidate.connection.status, "pending"); assert.equal(candidate.connection.verifiedShop, null); assert.equal(candidate.candidate?.shopId, cosy.shopId);
    await localWorkSurvives();
  });

  await t.test("expired, superseded and denied callbacks cannot bind a shop or erase existing local data", async () => {
    const expiredService = createEtsyConnectionService({ database: database.prisma, provider: createEtsyProvider(configuration, { fetch: transport }), crypto: createEtsyCrypto(configuration.encryptionKey), configuration, now: () => new Date(clock.getTime() + 10 * 60_000 + 1) });
    const expired = await begin();
    const beforeExpiry = requests.length; assert.equal((await expiredService.callback(owner, owner.sessionId, { state: expired.state, code: expired.code })).messageCode, "expired"); assert.equal(requests.length, beforeExpiry);
    const superseded = await begin(); await begin();
    await assert.rejects(service.callback(owner, owner.sessionId, { state: superseded.state, code: superseded.code }), statusError(409));
    const denied = await begin(); assert.equal((await service.callback(owner, owner.sessionId, { state: denied.state, error: "access_denied" })).messageCode, "consent_denied");
    assert.equal((await proof()).verifiedShopId, null); assert.equal((await proof()).encryptedTokens, null);
    const candidate = await consent();
    await assert.rejects(expiredService.confirm(owner, workspace.id, shop.id, owner.sessionId, { attemptId: candidate.attemptId }), statusError(409));
    assert.equal((await expiredService.get(owner, workspace.id, shop.id, owner.sessionId)).candidate, null);
    await localWorkSurvives();
  });

  await t.test("the actual callback removes code and state from navigation and first binding requires explicit owner confirmation", async () => {
    const attempt = await begin();
    const callbackUrl = new URL(configuration.redirectUri); callbackUrl.searchParams.set("state", attempt.state); callbackUrl.searchParams.set("code", attempt.code); callbackUrl.searchParams.set("iss", "https://openapi.etsy.com");
    const response = await callbackRoute.GET(new Request(callbackUrl, { headers: { cookie: owner.cookie } }));
    assert.equal(response.status, 303); assert.equal(response.headers.get("referrer-policy"), "no-referrer"); assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    const destination = response.headers.get("location"); assert.ok(destination); assert.ok(!destination.includes(attempt.state) && !destination.includes(attempt.code));
    assert.equal(new URL(destination).origin, baseURL); assert.ok(new URL(destination).pathname.includes(shop.id));
    const discovered = await service.get(owner, workspace.id, shop.id, owner.sessionId);
    assert.equal(discovered.connection.status, "pending"); assert.equal(discovered.connection.verifiedShop, null); assert.equal(discovered.candidate?.shopId, cosy.shopId); assert.equal(discovered.candidate?.shopName, cosy.shopName);
    const privateAttempt = await database.prisma.etsyOAuthAttempt.findUniqueOrThrow({ where: { id: attempt.attemptId } });
    assert.equal(privateAttempt.encryptedVerifier, null); assert.ok(privateAttempt.encryptedCandidateTokens); assert.doesNotMatch(privateAttempt.encryptedCandidateTokens, /fixture-access|fixture-refresh/);
    await service.confirm(owner, workspace.id, shop.id, owner.sessionId, { attemptId: attempt.attemptId });
    assert.equal((await apiCommand(owner, { action: "confirm", attemptId: attempt.attemptId })).status, 200);
    const linked = await proof(); const refreshedResponse = await apiGet(owner); const refreshed = await refreshedResponse.json();
    assert.equal(linked.status, "connected"); assert.equal(linked.verifiedShopId, cosy.shopId); assert.equal(linked.etsyUserId, cosy.userId); assert.ok(linked.lastSuccessfulCheck && linked.encryptedTokens && linked.connectionId);
    assert.equal(refreshed.connection.status, "connected"); assert.deepEqual(refreshed.connection.verifiedShop, { id: cosy.shopId, name: cosy.shopName, userId: cosy.userId }); assert.equal(refreshed.connection.lastSuccessfulCheck, linked.lastSuccessfulCheck.toISOString());
    assert.equal((await setup.get(owner, workspace.id, shop.id)).connection.status, "connected", "The verified connection controls setup status while an unmatched hint remains pending.");
    const secondRefresh = await (await apiGet(owner)).json(); assert.equal(secondRefresh.connection.lastSuccessfulCheck, refreshed.connection.lastSuccessfulCheck);
    assert.equal((await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: hint.id } })).status, "pending", "The existing user-entered hint remains a separate pending record.");
    clock = new Date();
    await localWorkSurvives();
  });

  await t.test("callback input errors, safe responses and audits expose no authorisation codes, raw state or token credentials", async () => {
    const attempt = await begin();
    const callbackUrl = `${configuration.redirectUri}?state=${attempt.state}&code=${attempt.code}`;
    const beforeRequests = requests.length;
    for (const badUrl of [
      callbackUrl + "&code=duplicate-code",
      callbackUrl + "&state=duplicate-state",
      callbackUrl + "&error=access_denied",
      callbackUrl + "&iss=",
      callbackUrl + "&iss=https%3A%2F%2Funtrusted.example.test",
      callbackUrl + "&iss=https%3A%2F%2Fopenapi.etsy.com%2F",
      callbackUrl + "&iss=https%3A%2F%2Fopenapi.etsy.com&iss=https%3A%2F%2Fopenapi.etsy.com",
      callbackUrl + "&unexpected=fixture-value",
      `${configuration.redirectUri}?code=${attempt.code}`,
      `${configuration.redirectUri}?state=${attempt.state}`,
      configuration.redirectUri,
    ]) {
      const response = await callbackRoute.GET(new Request(badUrl, { headers: { cookie: owner.cookie } }));
      assert.equal(response.status, 400); assert.equal(response.headers.get("referrer-policy"), "no-referrer"); assert.match(response.headers.get("cache-control") ?? "", /no-store/);
      const body = await response.text(); assert.ok(!body.includes(attempt.code) && !body.includes(attempt.state));
    }
    assert.equal(requests.length, beforeRequests, "Rejected callbacks must not contact Etsy.");
    const untouched = await database.prisma.etsyOAuthAttempt.findUniqueOrThrow({ where: { id: attempt.attemptId } });
    assert.equal(untouched.status, "pending"); assert.equal(untouched.consumedAt, null, "Rejected callback input must preserve the pending consent attempt.");
    const anonymous = await callbackRoute.GET(new Request(`${configuration.redirectUri}?state=${attempt.state}&code=${attempt.code}`)); assert.equal(anonymous.status, 401); assert.ok(!(await anonymous.text()).includes(attempt.state));
    const withoutIssuer = await callbackRoute.GET(new Request(callbackUrl, { headers: { cookie: owner.cookie } }));
    assert.equal(withoutIssuer.status, 303, "Earlier Etsy callbacks without an issuer must remain supported.");
    const audit = await database.prisma.etsyConnectionEvent.findMany({ where: { shopId: shop.id } }); const visible = await service.get(owner, workspace.id, shop.id, owner.sessionId);
    const serialized = JSON.stringify({ audit, visible });
    for (const forbidden of [attempt.state, attempt.code, owner.sessionId, configuration.sharedSecret, configuration.encryptionKey, ...accessTokens.keys(), ...refreshTokens.keys()]) assert.ok(!serialized.includes(forbidden), "Audit and client projections must omit credentials and session material.");
    assert.doesNotMatch(serialized, /encryptedTokens|encryptedCandidateTokens|encryptedVerifier|stateHash|sessionHash/);
    await localWorkSurvives();
  });

  await t.test("generic connection CRUD cannot forge verification or move, rename or delete provider-managed metadata", async () => {
    await assert.rejects(generic.create(owner, "connections", { shopId: secondShop.id, marketplace: "etsy", externalShopId: "entered-number", status: "connected" }), statusError(400));
    const linked = await proof(); assert.ok(linked.connectionId);
    for (const update of [{ shopId: secondShop.id }, { externalShopId: wrong.shopId }, { marketplace: "etsy" }]) await assert.rejects(generic.update(owner, "connections", linked.connectionId, update), statusError(409));
    await assert.rejects(generic.delete(owner, "connections", linked.connectionId), statusError(409));
    await assert.rejects(generic.update(owner, "connections", linked.connectionId, { status: "connected", verifiedShopId: wrong.shopId }), statusError(400));
    assert.equal((await setup.get(owner, workspace.id, shop.id)).connection.status, "connected");
    await localWorkSurvives();
  });

  await t.test("the same verified Etsy shop cannot bind to another local shop and failed confirmation leaves a recoverable attempt", async () => {
    const before = await proof(); const duplicate = await consent(cosy, secondShop.id);
    const result = await service.confirm(owner, workspace.id, secondShop.id, owner.sessionId, { attemptId: duplicate.attemptId });
    assert.equal(result.connection.status, "pending"); assert.equal(result.connection.verifiedShop, null);
    const failed = await database.prisma.etsyOAuthAttempt.findUniqueOrThrow({ where: { id: duplicate.attemptId } }); assert.equal(failed.status, "failed"); assert.equal(failed.failureReason, "shop_mismatch"); assert.equal(failed.encryptedCandidateTokens, null);
    await bind(wrong, secondShop.id); assert.equal((await proof(secondShop.id)).verifiedShopId, wrong.shopId);
    const after = await proof(); assert.equal(after.encryptedTokens, before.encryptedTokens); assert.deepEqual(after.lastSuccessfulCheck, before.lastSuccessfulCheck); assert.equal(after.verifiedShopId, cosy.shopId);
    await localWorkSurvives();
  });

  await t.test("wrong-shop consent, denied consent and a failed provider attempt leave the working connection intact", async () => {
    const before = await proof();
    const mismatch = await consent(wrong); assert.equal(mismatch.callback.outcome, "failed"); assert.equal(mismatch.callback.messageCode, "shop_mismatch");
    const denied = await begin(); assert.equal((await service.callback(owner, owner.sessionId, { state: denied.state, error: "access_denied" })).outcome, "failed");
    healthFailure = "timeout";
    try { const failed = await consent(); assert.equal(failed.callback.outcome, "failed"); assert.equal(failed.callback.messageCode, "provider_unavailable"); }
    finally { healthFailure = "none"; }
    const after = await proof();
    assert.equal(after.status, "connected"); assert.equal(after.verifiedShopId, before.verifiedShopId); assert.equal(after.encryptedTokens, before.encryptedTokens); assert.deepEqual(after.lastSuccessfulCheck, before.lastSuccessfulCheck);
    await localWorkSurvives();
  });

  await t.test("concurrent callbacks exchange once and duplicate explicit confirmation has one binding and audit outcome", async () => {
    const attempt = await begin(); const exchanges = requests.filter((entry) => entry.grant === "authorization_code").length; const connectedEvents = await database.prisma.etsyConnectionEvent.count({ where: { shopId: shop.id, event: "connected" } });
    const callbacks = await Promise.allSettled([service.callback(owner, owner.sessionId, { state: attempt.state, code: attempt.code }), service.callback(owner, owner.sessionId, { state: attempt.state, code: attempt.code })]);
    assert.equal(callbacks.filter((result) => result.status === "fulfilled" && result.value.outcome === "confirmation_required").length, 1);
    assert.equal(requests.filter((entry) => entry.grant === "authorization_code").length, exchanges + 1);
    const confirmations = await Promise.allSettled([service.confirm(owner, workspace.id, shop.id, owner.sessionId, { attemptId: attempt.attemptId }), service.confirm(owner, workspace.id, shop.id, owner.sessionId, { attemptId: attempt.attemptId })]);
    assert.ok(confirmations.some((result) => result.status === "fulfilled"));
    await service.confirm(owner, workspace.id, shop.id, owner.sessionId, { attemptId: attempt.attemptId });
    assert.equal(await database.prisma.etsyConnectionEvent.count({ where: { shopId: shop.id, event: "connected" } }), connectedEvents + 1);
    assert.equal(await database.prisma.etsyShopConnection.count({ where: { shopId: shop.id } }), 1); assert.equal((await proof()).status, "connected");
    await localWorkSurvives();
  });

  await t.test("timeout, rate limiting and forbidden checks retain credentials and the last successful verification for retry", async () => {
    for (const failure of ["rate_limit", "timeout", "forbidden"] as const) {
      const before = await proof(); healthFailure = failure;
      try { await service.check(owner, workspace.id, shop.id); }
      finally { healthFailure = "none"; }
      const after = await proof(); assert.equal(after.status, "connected"); assert.equal(after.encryptedTokens, before.encryptedTokens); assert.deepEqual(after.lastSuccessfulCheck, before.lastSuccessfulCheck);
      assert.ok(["provider_unavailable", "provider_forbidden"].includes(after.checkOutcome ?? "")); assert.equal((await service.get(owner, workspace.id, shop.id)).actions.canCheck, true);
      clock = new Date(clock.getTime() + 1000); await service.check(owner, workspace.id, shop.id); assert.equal((await proof()).checkOutcome, "ok");
    }
    await localWorkSurvives();
  });

  await t.test("concurrent expiry checks refresh once and persist the rotated pair before a retryable health failure", async () => {
    clock = new Date(clock.getTime() + 3_601_000); const refreshes = refreshCount(); const gate = blockRefresh();
    const checking = service.check(owner, workspace.id, shop.id); await gate.started;
    await assert.rejects(service.start(owner, workspace.id, shop.id, owner.sessionId), statusError(409));
    const concurrent = service.check(owner, workspace.id, shop.id); gate.release(); blockedRefresh = null;
    await Promise.all([checking, concurrent]); assert.equal(refreshCount(), refreshes + 1); assert.equal((await proof()).status, "connected");
    const before = await proof(); clock = new Date(clock.getTime() + 3_601_000); healthFailureAfterRefresh = true;
    await service.check(owner, workspace.id, shop.id);
    const retryable = await proof(); assert.equal(retryable.status, "connected"); assert.notEqual(retryable.encryptedTokens, before.encryptedTokens); assert.equal(retryable.credentialVersion, before.credentialVersion + 1); assert.deepEqual(retryable.lastSuccessfulCheck, before.lastSuccessfulCheck); assert.equal(retryable.checkOutcome, "provider_unavailable");
    const rotatedRefreshes = refreshCount(); healthFailure = "none"; await service.check(owner, workspace.id, shop.id); assert.equal(refreshCount(), rotatedRefreshes, "The retry uses the newly stored access token rather than the now-invalid previous refresh credential."); assert.equal((await proof()).checkOutcome, "ok");
    clock = new Date(clock.getTime() + 3_601_000); await service.check(owner, workspace.id, shop.id); assert.equal((await proof()).status, "connected", "The rotated refresh token remains usable on the next expiry.");
    await localWorkSurvives();
  });

  await t.test("confirmed invalid refresh credentials pause Etsy use and reconnection is restricted to the original verified shop", async () => {
    const before = await proof(); clock = new Date(clock.getTime() + 3_601_000); refreshRevoked = true;
    try { await service.check(owner, workspace.id, shop.id); }
    finally { refreshRevoked = false; }
    const paused = await proof(); assert.equal(paused.status, "reconnect_required"); assert.equal(paused.encryptedTokens, null); assert.equal(paused.verifiedShopId, cosy.shopId); assert.deepEqual(paused.lastSuccessfulCheck, before.lastSuccessfulCheck);
    assert.equal((await service.get(owner, workspace.id, shop.id)).connection.status, "reconnect_required"); assert.equal((await setup.get(owner, workspace.id, shop.id)).connection.status, "reconnect_required");
    await assert.rejects(service.check(owner, workspace.id, shop.id), statusError(409));
    const mismatch = await consent(wrong); assert.equal(mismatch.callback.messageCode, "shop_mismatch"); assert.equal((await proof()).status, "reconnect_required");
    await bind(); assert.equal((await proof()).status, "connected"); assert.equal((await proof()).verifiedShopId, cosy.shopId);
    await localWorkSurvives();
  });

  await t.test("disconnect wins against an in-flight token refresh and preserves the original verified identity and local drafts", async () => {
    clock = new Date(clock.getTime() + 3_601_000); const gate = blockRefresh(); const checking = service.check(owner, workspace.id, shop.id); await gate.started;
    const startedAt = Date.now(); const disconnected = await service.disconnect(owner, workspace.id, shop.id); assert.ok(Date.now() - startedAt < 2000, "Local disconnect must not wait for Etsy's in-flight refresh response."); assert.equal(disconnected.connection.status, "disconnected");
    gate.release(); blockedRefresh = null; await checking;
    const after = await proof(); assert.equal(after.status, "disconnected"); assert.equal(after.encryptedTokens, null); assert.equal(after.verifiedShopId, cosy.shopId); assert.equal(after.operationId, null);
    assert.equal((await setup.get(owner, workspace.id, shop.id)).connection.status, "disconnected");
    assert.equal(await database.prisma.etsyOAuthAttempt.count({ where: { shopId: shop.id, status: { in: ["pending", "processing", "candidate", "confirming"] } } }), 0);
    const events = await database.prisma.etsyConnectionEvent.findMany({ where: { shopId: shop.id, event: "disconnected" } }); assert.ok(events.length); assert.equal(events.at(-1)!.actorId, owner.id);
    await localWorkSurvives(); await bind();
  });

  await t.test("deployment own-shop approval permits only the named merchant and Etsy identity without affecting a working link", async () => {
    const personal = { ...configuration, deployment: { ...configuration.deployment, accessLevel: "personal" as const, allowedUserIds: [owner.id], allowedEtsyUserIds: [cosy.userId] } };
    const ownOnly = createEtsyConnectionService({ database: database.prisma, provider: createEtsyProvider(personal, { fetch: transport }), crypto: createEtsyCrypto(personal.encryptionKey), configuration: personal, now: () => clock });
    const before = await proof(); const beforeRequests = requests.length;
    await assert.rejects(ownOnly.start(stranger, otherWorkspace.id, foreignShop.id, stranger.sessionId), statusError(403)); assert.equal(requests.length, beforeRequests);
    const started = await ownOnly.start(owner, workspace.id, shop.id, owner.sessionId); const url = new URL(started.authorizationUrl); const code = "personal-code-" + randomUUID(); codes.set(code, { identity: wrong, challenge: url.searchParams.get("code_challenge")! });
    const result = await ownOnly.callback(owner, owner.sessionId, { state: url.searchParams.get("state")!, code }); assert.equal(result.outcome, "failed"); assert.equal(result.messageCode, "app_not_permitted");
    const after = await proof(); assert.equal(after.status, "connected"); assert.equal(after.encryptedTokens, before.encryptedTokens); assert.equal(after.verifiedShopId, before.verifiedShopId);
    await localWorkSurvives();
  });

  await t.test("removing an already verified Etsy account from deployment approval blocks stored credential use before any provider request", async () => {
    const restrictedConfiguration = { ...configuration, deployment: { ...configuration.deployment, accessLevel: "personal" as const, allowedUserIds: [owner.id], allowedEtsyUserIds: [wrong.userId] } };
    const restricted = createEtsyConnectionService({ database: database.prisma, provider: createEtsyProvider(restrictedConfiguration, { fetch: transport }), crypto: createEtsyCrypto(configuration.encryptionKey), configuration: restrictedConfiguration, now: () => clock });
    const savedApproval = { level: process.env.ETSY_APP_ACCESS_LEVEL, users: process.env.ETSY_ALLOWED_USER_IDS, etsyUsers: process.env.ETSY_ALLOWED_ETSY_USER_IDS };
    const before = await proof(); const beforeRequests = requests.length;
    Object.assign(process.env, { ETSY_APP_ACCESS_LEVEL: "personal", ETSY_ALLOWED_USER_IDS: owner.id, ETSY_ALLOWED_ETSY_USER_IDS: wrong.userId });
    try {
      const state = await restricted.get(owner, workspace.id, shop.id, owner.sessionId);
      assert.equal(state.connection.status, "reconnect_required"); assert.equal(state.actions.canCheck, false);
      assert.equal((await (await apiGet(owner)).json()).connection.status, "reconnect_required");
      assert.equal((await setup.get(owner, workspace.id, shop.id)).connection.status, "reconnect_required");
      assert.equal((await generic.get(owner, "connections", before.connectionId!)).status, "reconnect_required");
      await assert.rejects(restricted.check(owner, workspace.id, shop.id), statusError(403));
      assert.equal((await apiCommand(owner, { action: "check" })).status, 403);
      assert.equal(requests.length, beforeRequests, "The deployment must reject use of a known disallowed account before sending its saved credential to Etsy.");
      const blocked = await proof(); assert.equal(blocked.encryptedTokens, before.encryptedTokens); assert.deepEqual(blocked.lastSuccessfulCheck, before.lastSuccessfulCheck); assert.equal(blocked.verifiedShopId, cosy.shopId);
      const started = await restricted.start(owner, workspace.id, shop.id, owner.sessionId); const url = new URL(started.authorizationUrl); const code = "restricted-original-code-" + randomUUID(); codes.set(code, { identity: cosy, challenge: url.searchParams.get("code_challenge")! });
      const beforeConsentRequests = requests.length;
      const refused = await restricted.callback(owner, owner.sessionId, { state: url.searchParams.get("state")!, code });
      assert.equal(refused.outcome, "failed"); assert.equal(refused.messageCode, "app_not_permitted");
      assert.deepEqual(requests.slice(beforeConsentRequests).map((entry) => entry.grant), ["authorization_code"], "Once token exchange identifies the excluded account, no private health endpoint may receive its token.");
      await assert.rejects(restricted.confirm(owner, workspace.id, shop.id, owner.sessionId, { attemptId: started.attemptId }), statusError(409));
      const unchanged = await proof(); assert.equal(unchanged.encryptedTokens, before.encryptedTokens); assert.deepEqual(unchanged.lastSuccessfulCheck, before.lastSuccessfulCheck); assert.equal(unchanged.verifiedShopId, cosy.shopId);
      await localWorkSurvives();
    } finally {
      for (const [key, value] of [["ETSY_APP_ACCESS_LEVEL", savedApproval.level], ["ETSY_ALLOWED_USER_IDS", savedApproval.users], ["ETSY_ALLOWED_ETSY_USER_IDS", savedApproval.etsyUsers]] as const) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    }
    await service.check(owner, workspace.id, shop.id); assert.equal((await service.get(owner, workspace.id, shop.id)).connection.status, "connected");
    await localWorkSurvives();
  });

  await t.test("a discovered candidate that loses account approval cannot be confirmed or checked with Etsy until approval is restored", async () => {
    const replacement = { ...cosy, userId: "737373" };
    const candidate = await consent(replacement);
    assert.equal(candidate.callback.outcome, "confirmation_required");
    const configurationWithoutCandidate = { ...configuration, deployment: { ...configuration.deployment, accessLevel: "personal" as const, allowedUserIds: [owner.id], allowedEtsyUserIds: [cosy.userId] } };
    const restricted = createEtsyConnectionService({ database: database.prisma, provider: createEtsyProvider(configurationWithoutCandidate, { fetch: transport }), crypto: createEtsyCrypto(configuration.encryptionKey), configuration: configurationWithoutCandidate, now: () => clock });
    const savedApproval = { level: process.env.ETSY_APP_ACCESS_LEVEL, users: process.env.ETSY_ALLOWED_USER_IDS, etsyUsers: process.env.ETSY_ALLOWED_ETSY_USER_IDS };
    const before = await proof(); const attemptBefore = await database.prisma.etsyOAuthAttempt.findUniqueOrThrow({ where: { id: candidate.attemptId } }); const beforeRequests = requests.length;
    Object.assign(process.env, { ETSY_APP_ACCESS_LEVEL: "personal", ETSY_ALLOWED_USER_IDS: owner.id, ETSY_ALLOWED_ETSY_USER_IDS: cosy.userId });
    try {
      const visible = await restricted.get(owner, workspace.id, shop.id, owner.sessionId);
      assert.equal(visible.connection.status, "connected", "The permitted existing working connection remains intact while only the replacement candidate is restricted.");
      assert.equal(visible.actions.canCheck, true); assert.equal(visible.actions.canConfirm, false); assert.equal(visible.candidate?.accessIssue, "app_not_permitted");
      const apiVisible = await (await apiGet(owner)).json(); assert.equal(apiVisible.actions.canConfirm, false); assert.equal(apiVisible.candidate.accessIssue, "app_not_permitted");
      await assert.rejects(restricted.confirm(owner, workspace.id, shop.id, owner.sessionId, { attemptId: candidate.attemptId }), statusError(403));
      assert.equal((await apiCommand(owner, { action: "confirm", attemptId: candidate.attemptId })).status, 403);
      assert.equal(requests.length, beforeRequests, "A known disallowed candidate must be rejected before its credential reaches a health or refresh endpoint.");
      assert.deepEqual(await database.prisma.etsyOAuthAttempt.findUniqueOrThrow({ where: { id: candidate.attemptId } }), attemptBefore);
      const unchanged = await proof(); assert.equal(unchanged.encryptedTokens, before.encryptedTokens); assert.deepEqual(unchanged.lastSuccessfulCheck, before.lastSuccessfulCheck);
      process.env.ETSY_ALLOWED_ETSY_USER_IDS = cosy.userId + "," + replacement.userId;
      assert.equal((await apiCommand(owner, { action: "confirm", attemptId: candidate.attemptId })).status, 200);
      const restored = await proof(); assert.equal(restored.status, "connected"); assert.equal(restored.verifiedShopId, cosy.shopId); assert.equal(restored.etsyUserId, replacement.userId);
      await localWorkSurvives();
    } finally {
      for (const [key, value] of [["ETSY_APP_ACCESS_LEVEL", savedApproval.level], ["ETSY_ALLOWED_USER_IDS", savedApproval.users], ["ETSY_ALLOWED_ETSY_USER_IDS", savedApproval.etsyUsers]] as const) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    }
  });

  await t.test("changing the deployment app identity requires fresh original-shop consent and cannot reuse prior credentials", async () => {
    const oldAttempt = await begin(); const changedConfiguration = { ...configuration, clientId: "a-different-fixture-app" };
    const changed = createEtsyConnectionService({ database: database.prisma, provider: createEtsyProvider(changedConfiguration, { fetch: transport }), crypto: createEtsyCrypto(configuration.encryptionKey), configuration: changedConfiguration, now: () => clock });
    const beforeRequests = requests.length; assert.equal((await changed.get(owner, workspace.id, shop.id, owner.sessionId)).connection.status, "reconnect_required");
    assert.equal((await changed.callback(owner, owner.sessionId, { state: oldAttempt.state, code: oldAttempt.code })).messageCode, "superseded");
    await changed.check(owner, workspace.id, shop.id); assert.equal((await proof()).status, "reconnect_required"); assert.equal((await proof()).encryptedTokens, null); assert.equal(requests.length, beforeRequests, "Credentials issued to another app must never be sent to Etsy.");
    await bind(); assert.equal((await proof()).status, "connected"); assert.equal((await proof()).verifiedShopId, cosy.shopId);
    await localWorkSurvives();
  });

  await t.test("lost verification or owner authority is rechecked at callback, confirmation, health checks and disconnect", async () => {
    const attempt = await begin(); const beforeRequests = requests.length;
    await database.prisma.user.update({ where: { id: owner.id }, data: { banned: true } });
    try {
      await assert.rejects(service.callback(owner, owner.sessionId, { state: attempt.state, code: attempt.code }), statusError(403));
      assert.equal((await apiGet(owner)).status, 403); assert.equal((await apiCommand(owner, { action: "check" })).status, 403);
      await assert.rejects(service.disconnect(owner, workspace.id, shop.id), statusError(403)); assert.equal(requests.length, beforeRequests);
    } finally { await database.prisma.user.update({ where: { id: owner.id }, data: { banned: false } }); }
    const candidate = await consent();
    await database.prisma.user.update({ where: { id: owner.id }, data: { role: "admin" } });
    try { await assert.rejects(service.confirm(owner, workspace.id, shop.id, owner.sessionId, { attemptId: candidate.attemptId }), statusError(403)); }
    finally { await database.prisma.user.update({ where: { id: owner.id }, data: { role: "seller" } }); }
    await assert.rejects(service.callback(operator, operator.sessionId, { state: candidate.state, code: candidate.code }), statusError(403));
    assert.equal((await service.get(operator, operatorWorkspace.id, operatorShop.id)).connection.status, "not_connected");
    await localWorkSurvives();
  });

  await t.test("all encrypted storage and audit histories remain safe after failures and no connection operation fabricates local work", async () => {
    const attemptRows = await database.prisma.etsyOAuthAttempt.findMany(); const connectionRows = await database.prisma.etsyShopConnection.findMany(); const auditRows = await database.prisma.etsyConnectionEvent.findMany();
    const storage = JSON.stringify({ attemptRows, connectionRows }); const audit = JSON.stringify(auditRows); const view = JSON.stringify(await service.get(owner, workspace.id, shop.id, owner.sessionId));
    for (const token of [...accessTokens.keys(), ...refreshTokens.keys()]) { assert.ok(!storage.includes(token)); assert.ok(!audit.includes(token)); assert.ok(!view.includes(token)); }
    assert.doesNotMatch(audit + view, /fixture-provider-body-must-not-leak|fixture-refresh-must-not-leak|fixture-code-must-not-leak/);
    assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), 1); assert.equal(await database.prisma.workspaceTask.count({ where: { workspaceId: workspace.id } }), 0);
    assert.equal(await database.prisma.shopConfiguration.count({ where: { workspaceId: workspace.id } }), 1); assert.equal((await proof()).verifiedShopId, cosy.shopId);
    await localWorkSurvives();
    const immutable = auditRows[0]; assert.ok(immutable);
    await assert.rejects(database.pool.query("UPDATE etsy_connection_events SET actor_name='forged' WHERE id=$1", [immutable.id]), pgError("P0001"));
    assert.equal(json(originalLocal.draft).title, "T-Rex nursery wall art");
  });
});
