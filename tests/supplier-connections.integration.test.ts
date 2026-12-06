import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { getDatabase } from "../lib/db";
import { createResourceRepository } from "../lib/data/resources";
import { createSupplierConnectionService } from "../lib/supplier-connections/service";
import { createPrintShrimpCrypto } from "../lib/supplier-connections/crypto";
import { createPrintShrimpProvider, PRINTSHRIMP_CHECK_URL, type PrintShrimpProvider, type PrintShrimpFunding } from "../lib/supplier-connections/provider";
import type { SupplierConnectionView, SupplierShopConfiguration } from "../lib/supplier-connections/policy";
import { createTestDatabase } from "./helpers/database";
import { supplierConnectionActors, type SupplierConnectionIdentity } from "./helpers/supplier-connection-fixtures";
import { setFixtureSupplierConnectionService } from "./helpers/supplier-connection-runtime";

register(new URL("./helpers/supplier-connection-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
const denied = (status: number, field?: string) => (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === status && (field === undefined || "field" in error && error.field === field));
const configFields = (value: SupplierShopConfiguration) => ({ expectedVersion: value.version, connectionId: value.connectionId, submissionOwner: value.submissionOwner, paymentOwner: value.paymentOwner, paymentMode: value.paymentMode, fallbackOwnerId: value.fallbackOwnerId, submissionRoute: value.submissionRoute, directForwarding: value.directForwarding });

test("PP-064 one private supplier account has independent shop ownership and fresh, composable release holds", async (t) => {
  const database = await createTestDatabase();
  const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const fixture = await supplierConnectionActors(database, baseURL, secret);
  const { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, shopA, shopB, foreignShop, personalShop, personalWorkspace, invitations } = fixture;
  const drafts = createResourceRepository(database.prisma), draft = await drafts.create(owner, "listings", { title: "T-Rex draft retained through supplier checks" });
  let clock = new Date("2026-12-02T10:00:00Z"); const now = () => clock;
  const apiKey = "psk_live_" + "a".repeat(32), replacementKey = "psk_live_" + "b".repeat(32);
  const providerCalls: { method: string; url: string }[] = [];
  let failure: "none" | "unauthorized" | "forbidden" | "transient" = "none", missingPermission = false;
  let reportedFunding: PrintShrimpFunding | null = null;
  const documented = createPrintShrimpProvider({ fetch: async (input, init = {}) => {
    const url = String(input); assert.equal(url, PRINTSHRIMP_CHECK_URL, "Fixtures forbid live supplier traffic and every order or payment endpoint.");
    assert.equal(init.method, "GET"); assert.ok([apiKey, replacementKey].includes(new Headers(init.headers).get("x-api-key") ?? ""));
    providerCalls.push({ method: init.method!, url });
    if (failure === "unauthorized") return Response.json({ error: apiKey + " private supplier detail must not escape" }, { status: 401 });
    if (failure === "forbidden") return Response.json({ error: apiKey + " private supplier detail must not escape" }, { status: 403 });
    if (failure === "transient") throw new Error(apiKey + " transport failure must not escape");
    return Response.json({ success: true, country: "United Kingdom", currency: "GBP", sizes: [], balance: 999999, account_id: "untrusted-invented-account", orders_permission: true });
  } });
  // Unsupported production capabilities stay unsupported. Explicit provider-
  // verified funding is injected only to exercise the future release boundary.
  const provider: PrintShrimpProvider = { verify: async (credential) => {
    const verified = await documented.verify(credential);
    return { ...verified, permissions: missingPermission ? verified.permissions.filter((permission) => permission.action !== "orders:create") : verified.permissions, ...(reportedFunding ? { funding: reportedFunding, capabilities: { ...verified.capabilities, walletBalance: true, paymentState: true } } : {}) };
  } };
  const service = createSupplierConnectionService({ database: database.prisma, provider, crypto: createPrintShrimpCrypto(randomBytes(32).toString("base64")), now });
  setFixtureSupplierConnectionService(service);
  const route = await import("../app/api/workspaces/[workspaceId]/shops/[shopId]/supplier-connection/route");
  const releaseRoute = await import("../app/api/workspaces/[workspaceId]/shops/[shopId]/supplier-connection/release/route");
  const context = (shopId: string, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, shopId }) });
  const request = (person: SupplierConnectionIdentity | null, shopId: string, method = "GET", body?: unknown, origin = baseURL, wid = workspace.id) => new Request(baseURL + `/api/workspaces/${wid}/shops/${shopId}/supplier-connection`, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method !== "GET" ? { origin, "content-type": "application/json" } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const post = async (person: SupplierConnectionIdentity, shopId: string, action: string, body: Record<string, unknown> = {}) => route.POST(request(person, shopId, "POST", { action, ...body }), context(shopId));
  const view = (shopId = shopB.id) => service.get(owner, workspace.id, shopId);
  const fundingInput = (configuration: SupplierShopConfiguration, status: "confirmed" | "failed" = "confirmed", autoPayment: "on" | "off" = "on") => ({ expectedVersion: configuration.version, status, reference: status === "confirmed" ? "Merchant checked the supplier website and recorded the selected payment process; no payment was made by this test." : "Merchant reports supplier funding is unavailable; use the named fallback.", checkedAt: now().toISOString(), expiresAt: new Date(now().getTime() + 60 * 60_000).toISOString(), autoPayment });
  async function confirm(shopId: string) { const current = await view(shopId); return service.confirmRouting(owner, workspace.id, shopId, { expectedVersion: current.configuration.version, checkedAt: now().toISOString(), reference: "Merchant checked Etsy's supplier integration and PrintShrimp's account settings for this exact shop." }); }
  let a!: SupplierConnectionView, b!: SupplierConnectionView;

  await t.test("one server-verified credential is encrypted once for the workspace and connecting does not silently assign either shop", async () => {
    const input = { accountReference: "CosyHousePrints supplier account reference", apiKey, requestKey: randomUUID() };
    const response = await post(owner, shopA.id, "connect", input); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); a = await response.json();
    assert.equal(a.account?.status, "connected"); assert.equal(a.account?.accountReference, input.accountReference); assert.equal(a.account?.accountIdentityVerified, false);
    assert.deepEqual(a.account?.permissions, [{ action: "pricing:read", basis: "checked" }, { action: "orders:create", basis: "documented_full_key" }]);
    assert.equal(a.account?.providerFunding.status, "unverified"); assert.equal(a.account?.capabilities?.walletBalance, false);
    assert.equal(a.configuration.connectionId, null); assert.equal((await view(shopB.id)).configuration.connectionId, null);
    const duplicates = await Promise.all([service.connect(owner, workspace.id, shopA.id, input), service.connect(owner, workspace.id, shopA.id, input)]);
    assert.equal(duplicates[0].account?.id, a.account?.id); assert.equal(duplicates[1].account?.id, a.account?.id); assert.equal(await database.prisma.supplierAccountConnection.count({ where: { workspaceId: workspace.id } }), 1);
    const stored = await database.prisma.supplierAccountConnection.findFirstOrThrow({ where: { workspaceId: workspace.id } }); assert.ok(stored.encryptedCredential?.startsWith("ps1.")); assert.ok(!stored.encryptedCredential?.includes(apiKey));
    assert.ok(!JSON.stringify(a).includes(apiKey)); assert.ok(!JSON.stringify(a).includes("encryptedCredential"));
    assert.equal((await database.prisma.listing.findUniqueOrThrow({ where: { id: draft.id } })).title, draft.title);
  });

  await t.test("two shops sharing the account retain different submission ownership and no UI route selection clears a routing hold", async () => {
    assert.ok(a.account); const accountId = a.account.id;
    a = await service.saveShop(owner, workspace.id, shopA.id, { expectedVersion: 0, connectionId: accountId, submissionOwner: "Etsy direct forwarding", paymentOwner: "Merchant supplier wallet", paymentMode: "wallet", fallbackOwnerId: owner.id, submissionRoute: "etsy_direct", directForwarding: "active" });
    a = await confirm(shopA.id); a = await service.recordFunding(owner, workspace.id, shopA.id, fundingInput(a.configuration));
    const response = await post(owner, shopB.id, "save", { expectedVersion: 0, connectionId: accountId, submissionOwner: "DoodleFleet under merchant authority", paymentOwner: "Merchant supplier wallet", paymentMode: "wallet", fallbackOwnerId: operator.id, submissionRoute: "peppypress", directForwarding: "inactive" }); assert.equal(response.status, 200); b = await response.json();
    assert.equal(b.release.eligible, false); assert.ok(b.release.holds.some((hold) => /routing|confirm/iu.test(hold.code + hold.reason)));
    b = await confirm(shopB.id); assert.equal(b.release.fundingSource, "unverified"); assert.ok(b.release.holds.some((hold) => hold.code === "funding_unverified")); b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration));
    assert.equal(b.release.eligible, true); assert.equal(b.release.fallback?.id, operator.id); assert.equal(b.release.providerFundingVerified, false); assert.equal(b.release.fundingSource, "merchant_external_confirmation");
    const direct = await service.release(owner, workspace.id, shopA.id); assert.equal(direct.eligible, false); assert.ok(direct.holds.some((hold) => /direct|owner|routing/iu.test(hold.code + hold.reason))); assert.equal(direct.fallback?.id, owner.id);
    assert.equal((await view(shopA.id)).configuration.submissionRoute, "etsy_direct"); assert.equal((await view(shopA.id)).configuration.directForwarding, "active"); assert.equal((await view()).configuration.submissionRoute, "peppypress");
    const released = await releaseRoute.GET(request(owner, shopB.id), context(shopB.id)); assert.equal(released.status, 200); assert.equal((await released.json()).eligible, true);
  });

  await t.test("a credential failure and failed funding are independent holds and clearing either cannot clear the other", async () => {
    b = await view(); const successful = b.account?.lastSuccessfulCheck; assert.ok(successful);
    clock = new Date("2026-12-02T10:05:00Z"); failure = "unauthorized";
    const response = await post(owner, shopB.id, "check"); assert.equal(response.status, 200); b = await response.json();
    assert.equal(b.account?.status, "reconnect_required"); assert.equal(new Date(b.account!.lastSuccessfulCheck!).toISOString(), new Date(successful).toISOString()); assert.equal(new Date(b.account!.lastCheckAt!).toISOString(), now().toISOString()); assert.equal(b.release.eligible, false); assert.equal(b.release.fallback?.id, operator.id);
    const credentialHolds = b.release.holds.map((hold) => hold.code); assert.ok(credentialHolds.length);
    b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration, "failed"));
    assert.ok(b.release.holds.length > credentialHolds.length); const fundingHolds = b.release.holds.filter((hold) => !credentialHolds.includes(hold.code)).map((hold) => hold.code); assert.ok(fundingHolds.length);
    const failedConfiguration = b.configuration, failedCodes = b.release.holds.map((hold) => hold.code), failedEvents = await database.prisma.supplierConnectionEvent.count({ where: { workspaceId: workspace.id, shopId: shopB.id } });
    b = await service.saveShop(owner, workspace.id, shopB.id, configFields(b.configuration));
    assert.deepEqual(b.configuration, failedConfiguration); assert.deepEqual(b.release.holds.map((hold) => hold.code), failedCodes); assert.equal(await database.prisma.supplierConnectionEvent.count({ where: { workspaceId: workspace.id, shopId: shopB.id } }), failedEvents, "An unchanged save preserves the known funding failure, its original proof and routing confirmation.");
    failure = "none"; clock = new Date("2026-12-02T10:06:00Z"); b = await service.check(owner, workspace.id, shopB.id);
    assert.equal(b.account?.status, "connected"); assert.equal(b.release.eligible, false); assert.ok(fundingHolds.every((code) => b.release.holds.some((hold) => hold.code === code))); assert.equal(b.release.fallback?.id, operator.id);
    failure = "unauthorized"; b = await service.check(owner, workspace.id, shopB.id); b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration));
    assert.equal(b.release.eligible, false); assert.ok(b.release.holds.some((hold) => credentialHolds.includes(hold.code))); assert.ok(!b.release.holds.some((hold) => fundingHolds.includes(hold.code)));
    failure = "none"; b = await service.check(owner, workspace.id, shopB.id); assert.equal(b.release.eligible, true);
  });

  await t.test("a transient failed check remains visible beside the last success and required permissions are re-evaluated", async () => {
    const successful = (await view()).account?.lastSuccessfulCheck; assert.ok(successful);
    clock = new Date("2026-12-02T10:07:00Z"); failure = "transient"; b = await service.check(owner, workspace.id, shopB.id); assert.equal(new Date(b.account!.lastSuccessfulCheck!).toISOString(), new Date(successful).toISOString()); assert.equal(b.release.eligible, false); assert.ok(b.account?.checkOutcome);
    const refreshed = await route.GET(request(owner, shopB.id), context(shopB.id)); assert.equal(refreshed.status, 200); assert.equal((await refreshed.json()).account.checkOutcome, b.account?.checkOutcome);
    failure = "none"; missingPermission = true; b = await service.check(owner, workspace.id, shopB.id); assert.equal(b.release.eligible, false); assert.ok(b.release.holds.some((hold) => /permission/iu.test(hold.code + hold.reason)));
    missingPermission = false; b = await service.check(owner, workspace.id, shopB.id); assert.equal(b.release.eligible, true);
  });

  await t.test("documented missing wallet capability remains unverified, while real provider funding failure cannot be hidden by a manual record", async () => {
    reportedFunding = { status: "failed", reason: "insufficient_funds" }; b = await service.check(owner, workspace.id, shopB.id); assert.equal(b.release.eligible, false); assert.ok(b.release.holds.some((hold) => /fund/iu.test(hold.code + hold.reason))); assert.equal(b.release.fallback?.id, operator.id);
    b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration)); assert.equal(b.release.eligible, false, "A merchant declaration cannot override a confirmed supplier funding failure.");
    const generation = b.account!.generation;
    b = await service.connect(owner, workspace.id, shopB.id, { accountReference: b.account!.accountReference, apiKey: replacementKey, requestKey: randomUUID() });
    assert.ok(b.account!.generation > generation); assert.equal(b.account?.providerFunding.status, "failed"); assert.ok(b.release.holds.some((hold) => hold.code === "provider_funding_failed"), "Credential rotation cannot clear a known supplier funding failure.");
    b = await confirm(shopB.id); b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration)); assert.equal(b.release.eligible, false);
    reportedFunding = null; b = await service.check(owner, workspace.id, shopB.id); assert.equal(b.account?.providerFunding.status, "failed"); assert.equal(b.release.eligible, false, "An unsupported balance response cannot erase the last known provider funding failure.");
    reportedFunding = { status: "confirmed", reason: "verified_by_provider" }; b = await service.check(owner, workspace.id, shopB.id); assert.equal(b.release.eligible, true); assert.equal(b.release.providerFundingVerified, true); assert.equal(b.release.fundingSource, "provider");
    reportedFunding = null; b = await service.check(owner, workspace.id, shopB.id); assert.equal(b.account?.providerFunding.status, "unverified"); assert.equal(b.account?.capabilities?.walletBalance, false); assert.equal(b.release.providerFundingVerified, false); assert.equal(b.release.fundingSource, "merchant_external_confirmation");
  });

  await t.test("manual payment needs its own checked process and wallet expiry produces a fresh hold without changing the other shop", async () => {
    const other = (await view(shopA.id)).configuration;
    clock = new Date(now().getTime() + 1);
    b = await view(); b = await service.saveShop(owner, workspace.id, shopB.id, { ...configFields(b.configuration), paymentMode: "manual", paymentOwner: "Merchant pays the supplier manually before fulfilment" });
    assert.equal(b.release.eligible, false); b = await confirm(shopB.id);
    await assert.rejects(service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration, "confirmed", "on")), denied(400));
    b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration, "confirmed", "off")); assert.equal(b.release.eligible, true); assert.equal(b.configuration.paymentMode, "manual"); assert.equal(b.configuration.fundingResolution?.autoPayment, "off");
    clock = new Date(now().getTime() + 60 * 60_000 + 1); const expired = await service.release(owner, workspace.id, shopB.id); assert.equal(expired.eligible, false); assert.ok(expired.holds.some((hold) => /expir|fund/iu.test(hold.code + hold.reason))); assert.equal(expired.fallback?.id, operator.id);
    b = await view(); b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration, "confirmed", "off")); assert.equal(b.release.eligible, true); assert.deepEqual((await view(shopA.id)).configuration, other);
  });

  await t.test("account-wide auto-payment observations survive shop edits, reject same-time conflicts and never fall back after expiry", async () => {
    b = await view(); const originalB = b.configuration;
    a = await view(shopA.id); a = await service.recordFunding(owner, workspace.id, shopA.id, fundingInput(a.configuration, "confirmed", "on"));
    let release = await service.release(owner, workspace.id, shopB.id);
    assert.equal(release.eligible, false); assert.equal(release.accountAutoPayment.status, "conflicting"); assert.ok(release.holds.some((hold) => hold.code === "account_auto_payment_conflict"));
    assert.deepEqual((await view()).configuration, originalB, "A second shop observation changes the account fact, not this shop's saved ownership.");
    clock = new Date(now().getTime() + 1); a = await service.recordFunding(owner, workspace.id, shopA.id, fundingInput(a.configuration, "confirmed", "on"));
    release = await service.release(owner, workspace.id, shopB.id); assert.equal(release.accountAutoPayment.status, "on"); assert.ok(release.holds.some((hold) => hold.code === "account_auto_payment_mismatch"));
    clock = new Date(now().getTime() + 1); b = await view(); b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration, "confirmed", "off")); assert.equal(b.release.eligible, true);
    const accountId = b.configuration.connectionId; assert.ok(accountId);
    b = await service.saveShop(owner, workspace.id, shopB.id, { ...configFields(b.configuration), connectionId: null });
    const other = await service.release(owner, workspace.id, shopA.id); assert.equal(other.accountAutoPayment.status, "off", "Unassigning the shop cannot erase the newest account-wide observation and reveal an older on state.");
    b = await service.saveShop(owner, workspace.id, shopB.id, { ...configFields(b.configuration), connectionId: accountId }); b = await confirm(shopB.id);
    clock = new Date(now().getTime() + 1); b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration, "confirmed", "off"));
    const latestOff = b.configuration.fundingResolution!;
    a = await view(shopA.id); a = await service.recordFunding(owner, workspace.id, shopA.id, { ...fundingInput(a.configuration, "confirmed", "on"), checkedAt: new Date(now().getTime() - 60_000).toISOString(), expiresAt: new Date(now().getTime() + 2 * 60 * 60_000).toISOString() });
    release = await service.release(owner, workspace.id, shopB.id); assert.equal(release.accountAutoPayment.status, "off"); assert.equal(release.eligible, true);
    clock = new Date(new Date(latestOff.expiresAt).getTime() + 1);
    release = await service.release(owner, workspace.id, shopB.id); assert.equal(release.eligible, false); assert.equal(release.accountAutoPayment.status, "off"); assert.ok(release.holds.some((hold) => hold.code === "account_auto_payment_unverified"));
    assert.equal(new Date(release.accountAutoPayment.checkedAt!).toISOString(), latestOff.checkedAt, "The expired newest observation remains authoritative history rather than falling back to the older, still-unexpired on observation.");
    b = await view(); b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration, "confirmed", "off")); assert.equal(b.release.eligible, true);
  });

  await t.test("an active or conflicting direct route blocks DoodleFleet until a fresh exact ownership confirmation is recorded", async () => {
    b = await view(); b = await service.saveShop(owner, workspace.id, shopB.id, { ...configFields(b.configuration), directForwarding: "conflicting" }); assert.equal(b.release.eligible, false);
    await assert.rejects(confirm(shopB.id), denied(400));
    b = await service.saveShop(owner, workspace.id, shopB.id, { ...configFields(b.configuration), submissionRoute: "peppypress", directForwarding: "active" }); assert.equal(b.release.eligible, false); await assert.rejects(confirm(shopB.id), denied(400));
    const staleVersion = b.configuration.version;
    b = await service.saveShop(owner, workspace.id, shopB.id, { ...configFields(b.configuration), directForwarding: "inactive" }); assert.equal(b.release.eligible, false); assert.ok(b.configuration.routingConfirmation && b.configuration.routingConfirmation.settingsVersion !== b.configuration.settingsVersion); assert.ok(b.release.holds.some((hold) => hold.code === "routing_confirmation_required"));
    await assert.rejects(service.confirmRouting(owner, workspace.id, shopB.id, { expectedVersion: staleVersion, checkedAt: now().toISOString(), reference: "An already-open confirmation cannot resolve newer settings." }), denied(409));
    b = await confirm(shopB.id); b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration, "confirmed", "off")); assert.equal(b.release.eligible, true);
  });

  await t.test("confirmation retries preserve one actor, timestamp and audit event and stale competing settings cannot overwrite the winner", async () => {
    b = await view(); const input = fundingInput(b.configuration, "confirmed", "off"), before = await database.prisma.supplierConnectionEvent.count({ where: { workspaceId: workspace.id, shopId: shopB.id } });
    const results = await Promise.all([service.recordFunding(owner, workspace.id, shopB.id, input), service.recordFunding(owner, workspace.id, shopB.id, input)]);
    assert.equal(results[0].configuration.version, results[1].configuration.version); assert.deepEqual(results[0].configuration.fundingResolution, results[1].configuration.fundingResolution); assert.equal(results[0].configuration.fundingResolution?.actorId, owner.id); assert.equal(await database.prisma.supplierConnectionEvent.count({ where: { workspaceId: workspace.id, shopId: shopB.id } }), before + 1);
    b = results[0]; const version = b.configuration.version;
    const writes = await Promise.allSettled([service.saveShop(owner, workspace.id, shopB.id, { ...configFields(b.configuration), submissionOwner: "Confirmed operator A" }), service.saveShop(owner, workspace.id, shopB.id, { ...configFields(b.configuration), submissionOwner: "Confirmed operator B" })]);
    assert.equal(writes.filter((result) => result.status === "fulfilled").length, 1); const rejected = writes.find((result) => result.status === "rejected"); assert.ok(rejected && rejected.status === "rejected" && denied(409)(rejected.reason)); b = await view(); assert.equal(b.configuration.version, version + 1);
    b = await confirm(shopB.id); b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration, "confirmed", "off"));
  });

  await t.test("direct requests cannot forge verification, assignment, actors, provider funding or another merchant's fallback", async () => {
    b = await view(); const before = b.configuration;
    for (const extra of [{ status: "connected" }, { providerFunding: { status: "confirmed" } }, { actorId: stranger.id }, { routingConfirmation: { confirmedAt: now().toISOString() } }]) {
      const response = await post(owner, shopB.id, "save", { ...configFields(before), ...extra }); assert.equal(response.status, 400);
    }
    const sensitiveAttempts: [string, Record<string, unknown>][] = [
      ["connect", { accountReference: apiKey, apiKey, requestKey: randomUUID() }],
      ["save", { ...configFields(before), submissionOwner: apiKey }],
      ["confirm_routing", { expectedVersion: before.version, checkedAt: now().toISOString(), reference: "API key: " + apiKey }],
      ["record_funding", { ...fundingInput(before, "confirmed", "off"), reference: apiKey }],
    ];
    for (const [action, body] of sensitiveAttempts) { const response = await post(owner, shopB.id, action, body); assert.equal(response.status, 400); assert.ok(!JSON.stringify(await response.json()).includes(apiKey)); }
    await assert.rejects(service.saveShop(owner, workspace.id, shopB.id, { ...configFields(before), fallbackOwnerId: stranger.id }), denied(400));
    await assert.rejects(service.saveShop(owner, workspace.id, shopB.id, { ...configFields(before), fallbackOwnerId: reviewer.id }), denied(400));
    const foreign = await service.connect(stranger, foreignWorkspace.id, foreignShop.id, { accountReference: "Other merchant supplier account", apiKey: replacementKey, requestKey: randomUUID() }); assert.ok(foreign.account);
    await assert.rejects(service.saveShop(owner, workspace.id, shopB.id, { ...configFields(before), connectionId: foreign.account.id }), denied(400));
    const forged = await post(owner, shopB.id, "record_funding", { ...fundingInput(before, "confirmed", "off"), source: "verified_by_provider" }); assert.equal(forged.status, 400);
    assert.deepEqual((await view()).configuration, before);
  });

  await t.test("another seller, ordinary members and platform Admin cannot inspect, assign, change ownership or clear a release hold", async () => {
    assert.equal((await route.GET(request(null, shopB.id), context(shopB.id))).status, 401);
    for (const person of [stranger, operator, reviewer, admin]) {
      assert.equal((await route.GET(request(person, shopB.id), context(shopB.id))).status, 403);
      assert.equal((await releaseRoute.GET(request(person, shopB.id), context(shopB.id))).status, 403);
      const current = (await view()).configuration;
      const attempts: [string, Record<string, unknown>][] = [["connect", { accountReference: "Attempted stolen supplier access", apiKey, requestKey: randomUUID() }], ["save", configFields(current)], ["check", {}], ["disconnect", {}], ["confirm_routing", { expectedVersion: current.version, checkedAt: now().toISOString(), reference: "An unauthorised actor cannot confirm a shop routing decision." }], ["record_funding", fundingInput(current, "confirmed", "off")]];
      for (const [action, body] of attempts) assert.equal((await post(person, shopB.id, action, body)).status, 403);
    }
    assert.equal((await route.GET(request(owner, foreignShop.id), context(foreignShop.id))).status, 404);
    const wrongOrigin = await route.POST(request(owner, shopB.id, "POST", { action: "disconnect" }, "https://attacker.example.test"), context(shopB.id)); assert.equal(wrongOrigin.status, 403);
    assert.equal((await drafts.get(owner, "listings", draft.id)).title, draft.title);
  });

  await t.test("disconnect and replacement credentials preserve history and require fresh connection-bound routing and funding evidence", async () => {
    const before = await view(); const successful = before.account?.lastSuccessfulCheck; assert.ok(successful);
    const oldStored = await database.prisma.supplierAccountConnection.findFirstOrThrow({ where: { workspaceId: workspace.id } }); assert.ok(oldStored.lastConnectRequestKey);
    const oldConnect = { accountReference: before.account!.accountReference, apiKey: replacementKey, requestKey: oldStored.lastConnectRequestKey };
    b = await service.disconnect(owner, workspace.id, shopB.id); assert.equal(b.account?.status, "disconnected"); assert.equal(b.release.eligible, false); assert.equal(b.release.fallback?.id, operator.id); assert.equal((await database.prisma.supplierAccountConnection.findFirstOrThrow({ where: { workspaceId: workspace.id } })).encryptedCredential, null);
    const disconnectedGeneration = b.account!.generation, callsBeforeReplay = providerCalls.length;
    await assert.rejects(service.connect(owner, workspace.id, shopB.id, oldConnect), denied(409, "requestKey"));
    let retained = await database.prisma.supplierAccountConnection.findFirstOrThrow({ where: { workspaceId: workspace.id } }); assert.equal(retained.status, "disconnected"); assert.equal(retained.generation, disconnectedGeneration); assert.equal(retained.encryptedCredential, null); assert.equal(providerCalls.length, callsBeforeReplay, "An old successful request cannot reactivate a disconnected credential or call the supplier.");
    clock = new Date(now().getTime() + 60_000); const reconnectInput = { accountReference: before.account!.accountReference, apiKey: replacementKey, requestKey: randomUUID() }; b = await service.connect(owner, workspace.id, shopB.id, reconnectInput); assert.equal(b.account?.status, "connected"); assert.equal(b.account?.id, before.account?.id); assert.equal(b.release.eligible, false); assert.ok(b.release.holds.some((hold) => /routing|confirm/iu.test(hold.code + hold.reason)));
    const connected = await database.prisma.supplierAccountConnection.findFirstOrThrow({ where: { workspaceId: workspace.id } }), callsAfterReconnect = providerCalls.length;
    await assert.rejects(service.connect(owner, workspace.id, shopB.id, oldConnect), denied(409, "requestKey"));
    assert.equal((await post(owner, shopB.id, "connect", oldConnect)).status, 409);
    await assert.rejects(service.connect(owner, workspace.id, shopB.id, { ...reconnectInput, accountReference: "A different attempted account reference" }), denied(409, "requestKey"));
    const retry = await service.connect(owner, workspace.id, shopB.id, reconnectInput); assert.equal(retry.account?.generation, connected.generation);
    retained = await database.prisma.supplierAccountConnection.findFirstOrThrow({ where: { workspaceId: workspace.id } }); assert.equal(retained.generation, connected.generation); assert.equal(retained.encryptedCredential, connected.encryptedCredential); assert.equal(providerCalls.length, callsAfterReconnect, "Historical or mismatched retries cannot replace the newer credential, and an exact retry needs no new supplier check.");
    const publicEvents = (await view()).events.filter((event) => event.event === "connect_started"); assert.ok(publicEvents.length);
    for (const event of publicEvents) for (const key of ["requestKey", "requestFingerprint", "credentialDigest", "digest"]) assert.ok(!Object.hasOwn(event.details as object, key), key);
    const publicText = JSON.stringify(publicEvents); for (const internal of [oldConnect.requestKey, reconnectInput.requestKey, connected.lastConnectFingerprint!]) assert.ok(!publicText.includes(internal), "Private connection receipt identifiers and fingerprints stay server-side.");
    b = await confirm(shopB.id); b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration, "confirmed", "off")); assert.equal(b.release.eligible, true);
    assert.equal((await drafts.get(owner, "listings", draft.id)).title, draft.title); assert.ok((await view()).events.some((event) => /disconnect/iu.test(event.event)));
  });

  await t.test("release rechecks the exact health age boundary independently of a current funding confirmation", async () => {
    b = await view(); const successful = b.account?.lastSuccessfulCheck; assert.ok(successful);
    clock = new Date(new Date(successful).getTime() + 24 * 60 * 60_000);
    b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration, "confirmed", "off")); assert.equal(b.release.eligible, true, "A successful check remains current at the documented inclusive 24-hour boundary.");
    clock = new Date(now().getTime() + 1);
    const stale = await service.release(owner, workspace.id, shopB.id); assert.equal(stale.eligible, false); assert.ok(stale.holds.some((hold) => hold.code === "connection_check_stale")); assert.ok(!stale.holds.some((hold) => /fund/iu.test(hold.code)));
    b = await service.check(owner, workspace.id, shopB.id); assert.equal(b.release.eligible, true);
  });

  await t.test("revoking the named fallback adds a fresh operational hold and no private response, event or error exposes a credential", async () => {
    await invitations.revoke(owner, workspace.id, operator.id);
    b = await view(); assert.equal(b.release.eligible, false); assert.equal(b.release.fallback?.id, operator.id); assert.equal(b.release.fallback?.active, false); assert.ok(b.release.holds.some((hold) => /fallback/iu.test(hold.code + hold.reason)));
    assert.equal((await service.get(operator, personalWorkspace.id, personalShop.id)).shop.id, personalShop.id);
    b = await service.saveShop(owner, workspace.id, shopB.id, { ...configFields(b.configuration), fallbackOwnerId: owner.id }); b = await confirm(shopB.id); b = await service.recordFunding(owner, workspace.id, shopB.id, fundingInput(b.configuration, "confirmed", "off")); assert.equal(b.release.eligible, true);
    const opened = b.configuration;
    await database.prisma.user.update({ where: { id: owner.id }, data: { role: "admin" } });
    const deniedSave = await post(owner, shopB.id, "save", configFields(opened)); assert.equal(deniedSave.status, 403);
    await database.prisma.user.update({ where: { id: owner.id }, data: { role: "seller" } });
    assert.deepEqual((await view()).configuration, opened, "The old signed-in session cannot retain owner authority after a platform-role change.");
    failure = "forbidden"; const failed = await post(owner, shopB.id, "check"); assert.equal(failed.status, 200); const safe = await failed.json();
    const events = await database.prisma.supplierConnectionEvent.findMany({ where: { workspaceId: workspace.id } });
    const text = JSON.stringify({ safe, events }); for (const value of [apiKey, replacementKey, "transport failure must not escape", "untrusted-invented-account"]) assert.ok(!text.includes(value), value);
    assert.ok(providerCalls.length > 0); assert.ok(providerCalls.every((call) => call.method === "GET" && call.url === PRINTSHRIMP_CHECK_URL));
    assert.equal(await database.prisma.order.count({ where: { workspaceId: workspace.id } }), 0, "Release checks never place orders or move funds.");
  });
});
