import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { register } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import type { WorkspaceActor } from "../lib/workspaces/access";
import { createInvitationService } from "../lib/workspaces/invitations";
import { createShopChecklistService } from "../lib/workspaces/shop-checklists";
import { SHOP_CHECKLIST_ITEMS, normalizeShopChecklistDetails, normalizeShopChecklistMarket, safeShopChecklistUrl, validateCompletedShopChecklistDetails } from "../lib/workspaces/shop-checklist-policy";
import { createShopRepository } from "../lib/workspaces/shops";
import { createTestDatabase } from "./helpers/database";

register(new URL("./helpers/next-server-loader.mjs", import.meta.url));
const baseURL = "http://localhost:3000";
type Identity = WorkspaceActor & { email: string; cookie: string };
type ChecklistItem = Awaited<ReturnType<ReturnType<typeof createShopChecklistService>["getItem"]>>;
type ShopChecklist = Awaited<ReturnType<ReturnType<typeof createShopChecklistService>["getShop"]>>;
const statusError = (status: number) => (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === status);
const pgError = (code: string) => (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === code);
const json = (value: unknown) => JSON.parse(JSON.stringify(value));
const ownershipDetails = {
  shopAccountOwner: "CosyHousePrints merchant owns the Etsy shop account.",
  domainOwner: "Merchant owns cosyhouseprints.example.test.",
  providerAccountOwners: "Merchant owns Etsy and supplier accounts.",
  delegatedAccess: "The named creative reviewer has no provider account login or billing access.",
};
const policyDetails = {
  deliveryPolicyApplicability: "applicable", deliveryPolicyNotApplicableReason: null,
  deliveryPolicyVersion: "UK-delivery-v1", deliveryPolicyTerms: "Merchant-proposed UK delivery wording version 1 for review.", deliveryPolicyReference: "Merchant policy register DELIVERY-UK-1",
  returnsPolicyApplicability: "applicable", returnsPolicyNotApplicableReason: null,
  returnsPolicyVersion: "UK-returns-v1", returnsPolicyTerms: "Merchant-proposed UK returns wording version 1 for review.", returnsPolicyReference: "Merchant policy register RETURNS-UK-1",
  cancellationPolicyApplicability: "applicable", cancellationPolicyNotApplicableReason: null,
  cancellationPolicyVersion: "UK-cancellation-v1", cancellationPolicyTerms: "Merchant-proposed UK cancellation wording version 1 for review.", cancellationPolicyReference: "Merchant policy register CANCEL-UK-1",
};
const completion = { disposition: "completed", completionDate: "2026-11-30", evidenceReference: "Merchant check register CH-2026-1130", notApplicableReason: null };

test("shop checklist policy separates market-specific responsibilities from credentials and incomplete policy evidence", () => {
  assert.deepEqual(SHOP_CHECKLIST_ITEMS.map((item) => item.id), ["04.01", "04.02", "04.04", "04.05", "04.07", "04.09"]);
  assert.equal(normalizeShopChecklistMarket(" uk "), "GB");
  assert.equal(normalizeShopChecklistMarket("ie"), "IE");
  for (const market of ["", "United Kingdom", "GB-extra", "ZZ", null]) assert.throws(() => normalizeShopChecklistMarket(market), statusError(400));
  const incomplete = normalizeShopChecklistDetails("04.04", { payoutRecipient: "  Merchant  " });
  assert.deepEqual(incomplete, { payoutRecipient: "Merchant", supplierBillingContact: null });
  assert.throws(() => validateCompletedShopChecklistDetails("04.04", incomplete), statusError(400));
  assert.throws(() => normalizeShopChecklistDetails("04.04", { password: "hidden" }), statusError(400));
  assert.throws(() => normalizeShopChecklistDetails("04.07", { recoveryContact: "recovery code: not-for-this-app" }), statusError(400));
  assert.throws(() => normalizeShopChecklistDetails("04.04", { payoutRecipient: "bank account number: 1234567890" }), statusError(400));
  const mixedPolicy = normalizeShopChecklistDetails("04.05", { ...policyDetails, deliveryPolicyApplicability: "not_applicable", deliveryPolicyNotApplicableReason: "Digital-only opening range", deliveryPolicyVersion: null, deliveryPolicyTerms: null });
  validateCompletedShopChecklistDetails("04.05", mixedPolicy);
  assert.throws(() => validateCompletedShopChecklistDetails("04.05", { ...mixedPolicy, deliveryPolicyNotApplicableReason: null }), statusError(400));
  assert.throws(() => validateCompletedShopChecklistDetails("04.05", { ...mixedPolicy, returnsPolicyVersion: null }), statusError(400));
  assert.equal(safeShopChecklistUrl("https://provider.example.test/settings"), "https://provider.example.test/settings");
  for (const url of ["javascript:alert(1)", "data:text/plain,secret", "/relative-provider", "https://user:password@provider.example.test/settings", "https://provider.example.test/line\nbreak", "https://provider.example.test/reset?token=not-for-this-app", "https://provider.example.test/settings#recovery-secret"]) assert.throws(() => safeShopChecklistUrl(url), statusError(400));
});

test("PP-010 preserves genuine PP-009 shop, connection, evidence and accepted brief records during additive migration", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202030000_brand_discovery_briefs" });
  t.after(() => database.close());
  await database.pool.query("INSERT INTO \"user\" (id,name,email,role,\"emailVerified\") VALUES ('legacy-shop-owner','Legacy merchant','legacy-shop-owner@example.test','seller',true),('legacy-shop-reviewer','Legacy reviewer','legacy-shop-reviewer@example.test','seller',true)");
  await database.pool.query("INSERT INTO workspaces (id,owner_id,name) VALUES ('legacy-shop-workspace','legacy-shop-owner','CosyHousePrints existing workspace')");
  await database.pool.query("INSERT INTO workspace_memberships (workspace_id,user_id,role) VALUES ('legacy-shop-workspace','legacy-shop-reviewer','reviewer')");
  await database.pool.query("INSERT INTO shops (id,owner_id,workspace_id,name,created_at,updated_at) VALUES ('legacy-shop','legacy-shop-owner','legacy-shop-workspace','CosyHousePrints','2026-11-28T09:01:02.123456Z','2026-11-29T10:02:03.654321Z')");
  await database.pool.query("INSERT INTO marketplace_connections (id,owner_id,workspace_id,shop_id,marketplace,external_shop_id,status,created_at) VALUES ('legacy-shop-connection','legacy-shop-owner','legacy-shop-workspace','legacy-shop','etsy','private-existing-provider-reference','pending','2026-11-29T10:03:00.123456Z')");
  await database.pool.query("INSERT INTO listings (id,owner_id,workspace_id,title,created_at) VALUES ('legacy-shop-draft','legacy-shop-owner','legacy-shop-workspace','Existing T-Rex nursery print','2026-11-29T10:04:00.123456Z')");
  await database.pool.query("INSERT INTO workspace_tasks (id,workspace_id,listing_id,creator_id,checklist_source_id,title,expected_evidence,evidence_required,status,version) VALUES ('legacy-shop-task','legacy-shop-workspace','legacy-shop-draft','legacy-shop-owner','01.07','Existing master artwork task','Recorded artwork reference',true,'completed',2)");
  await database.pool.query("INSERT INTO workspace_task_completions (id,task_id,task_version,evidence,actor_id,actor_name,created_at) VALUES ('legacy-shop-completion','legacy-shop-task',2,'Existing non-sensitive artwork reference','legacy-shop-owner','Legacy merchant','2026-11-29T10:05:00.123456Z')");
  await database.pool.query("INSERT INTO brand_briefs (id,workspace_id,title,content) VALUES ('legacy-shop-brief','legacy-shop-workspace','CosyHousePrints accepted direction','{\"palette\":\"Warm terracotta and cream\"}'::jsonb)");
  await database.pool.query("INSERT INTO brief_versions (brief_id,workspace_id,version,source_revision,status,scope,change_summary,snapshot,changes_since_previous,reviewer_id,reviewer_name,authorized_by_id,authorized_at,submitted_by_id,submitted_by_name,submitted_at) VALUES ('legacy-shop-brief','legacy-shop-workspace',1,1,'accepted','Visual direction only; rights remain separate','Existing submitted palette','{\"title\":\"CosyHousePrints accepted direction\",\"content\":{\"palette\":\"Warm terracotta and cream\"}}'::jsonb,'[]'::jsonb,'legacy-shop-reviewer','Legacy reviewer','legacy-shop-owner','2026-11-29T10:06:00Z','legacy-shop-owner','Legacy merchant','2026-11-29T10:07:00.123456Z')");
  await database.pool.query("INSERT INTO brief_decisions (brief_id,version,decision,actor_id,actor_name,comments,created_at) VALUES ('legacy-shop-brief',1,'accepted','legacy-shop-reviewer','Legacy reviewer','Existing accepted wording','2026-11-29T10:08:00.654321Z')");
  await database.pool.query("UPDATE brand_briefs SET current_accepted_version=1 WHERE id='legacy-shop-brief'");
  const tables = ["user", "workspaces", "workspace_memberships", "shops", "marketplace_connections", "listings", "workspace_tasks", "workspace_task_completions", "brand_briefs", "brief_versions", "brief_decisions"];
  // Compare every pre-existing column while permitting additive nullable metadata.
  const columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => row.column_name));
  async function snapshot() {
    const records: Record<string, unknown[]> = {};
    for (const table of tables) records[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => ({ data: Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]])) })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return records;
  }
  const before = await snapshot();
  await database.migrate();
  assert.deepEqual(await snapshot(), before, "Existing ownership, provider status, microseconds, task evidence and creative decisions must remain exact.");
  assert.equal(await database.prisma.shopChecklistItem.count(), 0, "Migrating a shop must not fabricate merchant completion or reviewer acceptance.");
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});

test("PP-010 shop checklists separate merchant attestations from exact, authorised reviewer decisions", async (t) => {
  const database = await createTestDatabase();
  const environment = Object.fromEntries(["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"].map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => {
    await getDatabase().$disconnect();
    await database.close();
    for (const [key, value] of Object.entries(environment)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  });
  const verificationEmails: AuthEmail[] = [];
  const invitationEmails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, trustRailwayProxy: true, sendEmail: async (email) => { verificationEmails.push(email); } });
  const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async (email) => { invitationEmails.push(email); } });
  let profile = 0;
  async function identity(name: string): Promise<Identity> {
    const email = `${name}@example.test`;
    const ip = `192.0.2.${++profile}`;
    const signup = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, { method: "POST", headers: { origin: baseURL, "x-real-ip": ip, "content-type": "application/json" }, body: JSON.stringify({ name, email, password: "Workspace1234!", callbackURL: "/dashboard" }) }));
    assert.equal(signup.status, 200);
    const { user } = await signup.json();
    const link = verificationEmails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/)?.[0];
    assert.ok(link, "Verification emails must be captured locally.");
    const verified = await auth.handler(new Request(link, { headers: { origin: baseURL, "x-real-ip": ip } }));
    assert.equal(verified.status, 302);
    const cookie = verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    assert.ok(cookie.includes("session_token="));
    return { id: user.id, email, role: "seller", emailVerified: true, cookie };
  }
  const owner = await identity("shop-check-owner");
  const operator = await identity("shop-check-operator");
  const reviewer = await identity("shop-check-reviewer");
  const otherReviewer = await identity("shop-check-other-reviewer");
  const stranger = await identity("shop-check-other-merchant");
  const admin = await identity("shop-check-platform-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner);
  const otherWorkspace = await resolvePersonalWorkspace(database.prisma, stranger);
  const reviewerWorkspace = await resolvePersonalWorkspace(database.prisma, reviewer);
  for (const [person, role] of [[operator, "operator"], [reviewer, "reviewer"], [otherReviewer, "reviewer"]] as const) {
    await invitations.invite(owner, workspace.id, person.email, role);
    const link = invitationEmails.findLast((message) => message.to === person.email)?.text.match(/https?:\/\/\S+/)?.[0];
    assert.ok(link, "Workspace invitation emails must stay local.");
    await invitations.accept(person, new URL(link).pathname.split("/").at(-1)!);
  }
  const shops = createShopRepository(database.prisma);
  const shop = await shops.create(owner, workspace.id, { name: "CosyHousePrints" });
  const secondShop = await shops.create(owner, workspace.id, { name: "Other same-workspace shop" });
  const foreignShop = await shops.create(stranger, otherWorkspace.id, { name: "Other merchant private shop" });
  const reviewerShop = await shops.create(reviewer, reviewerWorkspace.id, { name: "Reviewer's own shop" });
  await database.prisma.marketplaceConnection.create({ data: { id: "checklist-private-pending-connection", workspaceId: workspace.id, ownerId: owner.id, shopId: shop.id, marketplace: "etsy", externalShopId: "private-provider-reference-not-in-checklist", status: "pending" } });
  const providerBefore = await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: "checklist-private-pending-connection" } });
  let clock = new Date("2026-12-01T12:00:00Z");
  const checklists = createShopChecklistService({ database: database.prisma, now: () => clock });
  const collection = await import("../app/api/workspaces/[workspaceId]/shop-checklists/route");
  const checklistRoute = await import("../app/api/workspaces/[workspaceId]/shops/[shopId]/checklist/route");
  const itemRoute = await import("../app/api/workspaces/[workspaceId]/shops/[shopId]/checklist/[itemId]/route");
  function request(method: string, actor?: Identity, body?: unknown, path = `/api/workspaces/${workspace.id}/shop-checklists`, origin = baseURL) {
    return new Request(`${baseURL}${path}`, { method, headers: { origin, ...(actor ? { cookie: actor.cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  }
  async function list(actor?: Identity, workspaceId = workspace.id) {
    const response = await collection.GET(request("GET", actor, undefined, `/api/workspaces/${workspaceId}/shop-checklists`), { params: Promise.resolve({ workspaceId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/); return response;
  }
  async function initialize(actor: Identity, shopId = shop.id, market = "GB", workspaceId = workspace.id, origin = baseURL) {
    const response = await checklistRoute.POST(request("POST", actor, { market }, `/api/workspaces/${workspaceId}/shops/${shopId}/checklist`, origin), { params: Promise.resolve({ workspaceId, shopId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/); return response;
  }
  async function getShop(actor: Identity | undefined, shopId = shop.id, workspaceId = workspace.id, market?: string) {
    const response = await checklistRoute.GET(request("GET", actor, undefined, `/api/workspaces/${workspaceId}/shops/${shopId}/checklist${market ? "?market=" + market : ""}`), { params: Promise.resolve({ workspaceId, shopId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/); return response;
  }
  async function get(actor: Identity | undefined, itemId: string, shopId = shop.id, workspaceId = workspace.id, query = "") {
    const response = await itemRoute.GET(request("GET", actor, undefined, `/api/workspaces/${workspaceId}/shops/${shopId}/checklist/${itemId}${query}`), { params: Promise.resolve({ workspaceId, shopId, itemId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/); return response;
  }
  async function command(actor: Identity, itemId: string, input: unknown, shopId = shop.id, workspaceId = workspace.id, origin = baseURL) {
    const response = await itemRoute.PATCH(request("PATCH", actor, input, `/api/workspaces/${workspaceId}/shops/${shopId}/checklist/${itemId}`, origin), { params: Promise.resolve({ workspaceId, shopId, itemId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/); return response;
  }
  async function state(itemId: string, actor = owner, shopId = shop.id) { return checklists.getItem(actor, workspace.id, shopId, itemId); }
  async function apiState(itemId: string, actor = owner): Promise<ChecklistItem> {
    const response = await get(actor, itemId); assert.equal(response.status, 200); return response.json();
  }
  async function shopState(actor = owner, shopId = shop.id): Promise<ShopChecklist> {
    const response = await getShop(actor, shopId); assert.equal(response.status, 200); return response.json();
  }

  async function itemId(sourceId: string, market = "GB", shopId = shop.id) {
    const data = await checklists.getShop(owner, workspace.id, shopId, { market });
    const item = data.items.find((entry) => entry.sourceId === sourceId);
    assert.ok(item, "The requested real shop checklist item must exist."); return item.id;
  }
  async function save(itemId: string, details: Record<string, string | null>, overrides: Record<string, unknown> = {}) {
    const current = await state(itemId);
    const response = await command(owner, itemId, { action: "save", revision: current.item.revision, details, externalService: "Etsy and named merchant providers", externalUrl: "https://provider.example.test/merchant/settings", reviewerId: reviewer.id, ...overrides });
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    return state(itemId);
  }
  async function complete(itemId: string, overrides: Record<string, unknown> = {}) {
    const current = await state(itemId);
    return checklists.complete(owner, workspace.id, shop.id, itemId, { revision: current.item.revision, ...completion, ...overrides });
  }
  let ownershipId: string;
  let verificationId: string;
  let billingId: string;
  let policyId: string;
  let recoveryId: string;
  let marketId: string;

  await t.test("shop access and owner attestations do not follow from Operator, Reviewer, seller or Admin roles", async () => {
    assert.equal((await list(undefined)).status, 401);
    assert.equal((await list(owner)).status, 200);
    for (const actor of [operator, stranger, admin]) assert.equal((await list(actor)).status, 403);
    assert.equal((await initialize(operator)).status, 403);
    assert.equal((await initialize(reviewer)).status, 403);
    assert.equal((await initialize(admin)).status, 403);
    const reviewerList = await list(reviewer); assert.equal(reviewerList.status, 200);
    assert.ok(!JSON.stringify(await reviewerList.json()).includes(shop.name), "A workspace Reviewer without an item assignment must not discover the shop.");
    assert.equal(await database.prisma.shopChecklist.count(), 0);
  });

  await t.test("reopening a saved shop initializes six stable items per market without duplicating or erasing entries", async () => {
    const simultaneous = await Promise.all([initialize(owner), initialize(owner, shop.id, "UK")]);
    for (const response of simultaneous) assert.equal(response.status, 200);
    const first = await shopState();
    assert.equal(first.items.length, 6);
    assert.deepEqual(first.items.map((item) => item.sourceId).sort(), SHOP_CHECKLIST_ITEMS.map((item) => item.id).sort());
    const ids = first.items.map((item) => item.id).sort();
    assert.equal((await initialize(owner)).status, 200);
    assert.deepEqual((await shopState()).items.map((item) => item.id).sort(), ids);
    assert.equal(await database.prisma.shopChecklist.count({ where: { shopId: shop.id } }), 1);
    assert.equal((await initialize(owner, shop.id, "IE")).status, 200);
    assert.equal((await initialize(owner, secondShop.id)).status, 200);
    assert.equal((await initialize(stranger, foreignShop.id, "GB", otherWorkspace.id)).status, 200);
    assert.equal(await database.prisma.shopChecklistItem.count({ where: { shopId: shop.id } }), 12);
    [ownershipId, verificationId, billingId, policyId, recoveryId, marketId] = await Promise.all(["04.01", "04.02", "04.04", "04.05", "04.07", "04.09"].map((source) => itemId(source)));
    for (const disposition of ["completed", "not_applicable"]) {
      await assert.rejects(database.pool.query("INSERT INTO shop_checklist_versions (item_id,version,source_revision,snapshot,reviewer_id,reviewer_name,disposition,completion_date,evidence_reference,not_applicable_reason,actor_id,actor_name) VALUES ($1,1,1,'{}'::jsonb,$2,'Named reviewer',$3,'2026-11-30',NULL,NULL,$4,'Merchant')", [ownershipId, reviewer.id, disposition, owner.id]), pgError("23514"), "NULL evidence or an absent N/A reason must not bypass PostgreSQL CHECK constraints.");
    }
    assert.equal(await database.prisma.shopChecklistVersion.count(), 0);
  });

  await t.test("ownership, delegated access and supplier billing use clearly separated fields and survive refresh", async () => {
    await save(ownershipId, ownershipDetails);
    await save(billingId, { payoutRecipient: "CosyHousePrints merchant receives Etsy payouts", supplierBillingContact: "Merchant's named supplier billing contact" });
    const ownership = await apiState(ownershipId);
    assert.deepEqual(ownership.item.details, ownershipDetails);
    const billing = await apiState(billingId);
    assert.equal(billing.item.details.supplierBillingContact, "Merchant's named supplier billing contact");
    assert.equal(billing.item.details.payoutRecipient, "CosyHousePrints merchant receives Etsy payouts");
    const before = json(ownership.item);
    await initialize(owner);
    assert.deepEqual(json((await state(ownershipId)).item), before, "Reopening setup may not erase recorded responsibility or change its revision.");
    const operatorWrite = await command(operator, ownershipId, { action: "save", revision: ownership.item.revision, details: ownershipDetails, externalService: "Etsy", externalUrl: null, reviewerId: operator.id });
    assert.equal(operatorWrite.status, 403);
    assert.deepEqual(json((await state(ownershipId)).item), before);
  });

  await t.test("named reviewers see only assigned items and market scope without connection or unrelated shop details", async () => {
    const response = await get(reviewer, ownershipId); assert.equal(response.status, 200);
    const assigned = await response.json() as ChecklistItem;
    assert.equal(assigned.shop.id, shop.id);
    assert.equal(assigned.market.code, "GB");
    assert.equal(assigned.item.sourceId, "04.01");
    assert.equal(assigned.permissions.canEdit, false);
    assert.ok(!JSON.stringify(assigned).includes(providerBefore.externalShopId));
    assert.ok(!JSON.stringify(assigned).includes("supplierBillingContact"));
    assert.equal((await get(otherReviewer, ownershipId)).status, 403);
    assert.equal((await get(reviewer, recoveryId)).status, 403);
    assert.equal((await get(reviewer, await itemId("04.01", "IE"))).status, 403);
    assert.equal((await getShop(reviewer, secondShop.id)).status, 403);
    const scoped = await shopState(reviewer);
    assert.equal(scoped.items.length, 2);
    assert.ok(scoped.items.every((item) => [ownershipId, billingId].includes(item.id)));
    assert.ok(!JSON.stringify(scoped).includes(providerBefore.externalShopId));
  });

  await t.test("the merchant completes an external verification with its date and reference while review remains pending", async () => {
    await save(verificationId, { providerName: "Etsy", verificationType: "External identity/payment verification reported complete by the merchant", verificationResponsiblePerson: "CosyHousePrints merchant" }, { externalService: "Etsy merchant account", externalUrl: "https://provider.example.test/verification" });
    const current = await state(verificationId);
    assert.equal((await command(reviewer, verificationId, { action: "complete", revision: current.item.revision, ...completion })).status, 403);
    assert.equal((await command(operator, verificationId, { action: "complete", revision: current.item.revision, ...completion })).status, 403);
    const submitted = await complete(verificationId);
    assert.equal(submitted.status, "pending");
    assert.equal(submitted.merchant.disposition, "completed");
    assert.equal(submitted.merchant.completionDate, completion.completionDate);
    assert.equal(submitted.merchant.evidenceReference, completion.evidenceReference);
    assert.equal(submitted.merchant.actorId, owner.id);
    assert.equal(new Date(submitted.merchant.recordedAt).toISOString(), clock.toISOString());
    assert.equal(submitted.decision, null);
    const refreshed = await apiState(verificationId);
    assert.deepEqual(json(refreshed.selectedVersion), json(submitted));
    assert.equal(refreshed.currentAcceptedVersion, null);
    assert.equal(refreshed.selectedVersion?.snapshot.externalUrl, "https://provider.example.test/verification");
    assert.deepEqual(await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: providerBefore.id } }), providerBefore);
  });

  await t.test("repeated and concurrent submission preserves one original merchant completion rather than accepting it", async () => {
    const before = await state(verificationId);
    const payload = { action: "complete", revision: before.item.revision, ...completion };
    clock = new Date("2026-12-01T13:00:00Z");
    const responses = await Promise.all([command(owner, verificationId, payload), command(owner, verificationId, payload)]);
    assert.ok(responses.every((response) => response.status === 200));
    const after = await apiState(verificationId);
    assert.deepEqual(json(after.selectedVersion), json(before.selectedVersion));
    assert.equal(after.history.total, 1);
    assert.equal(after.selectedVersion?.decision, null);
    assert.equal(await database.prisma.shopChecklistVersion.count({ where: { itemId: verificationId } }), 1);
    assert.equal(await database.prisma.shopChecklistDecision.count({ where: { itemId: verificationId } }), 0);
  });

  await t.test("policy acceptance is bound to the exact shop, market and versions supplied by the merchant", async () => {
    await save(policyId, { ...policyDetails, returnsPolicyTerms: null });
    await assert.rejects(complete(policyId), statusError(400));
    assert.equal((await state(policyId)).selectedVersion, null);
    await save(policyId, policyDetails);
    const submitted = await complete(policyId);
    assert.equal(submitted.snapshot.shop.id, shop.id);
    assert.equal(submitted.snapshot.market.code, "GB");
    assert.equal(submitted.snapshot.sourceId, "04.05");
    assert.deepEqual(submitted.snapshot.details, policyDetails);
    const accepted = await command(reviewer, policyId, { action: "decide", version: submitted.version, decision: "accepted", comments: "Accepted this exact submitted UK policy set." });
    assert.equal(accepted.status, 200);
    const refreshed = await apiState(policyId, reviewer);
    assert.equal(refreshed.currentAcceptedVersion?.version, 1);
    assert.equal(refreshed.selectedVersion?.decision?.actorId, reviewer.id);
    assert.equal(refreshed.selectedVersion?.decision?.comments, "Accepted this exact submitted UK policy set.");
    assert.equal(refreshed.selectedVersion?.merchant.actorId, owner.id);
    assert.notEqual(refreshed.selectedVersion?.merchant.actorId, refreshed.selectedVersion?.decision?.actorId);
    await assert.rejects(database.pool.query("UPDATE shop_checklist_versions SET snapshot='{}'::jsonb WHERE item_id=$1 AND version=1", [policyId]), pgError("P0001"));
    await assert.rejects(database.pool.query("UPDATE shop_checklist_decisions SET comments='Rewritten after acceptance' WHERE item_id=$1 AND version=1", [policyId]), pgError("P0001"));
    assert.deepEqual(json((await state(policyId)).selectedVersion), json(refreshed.selectedVersion));
  });

  await t.test("a revised UK returns policy needs fresh review while the original accepted decision remains retrievable", async () => {
    const accepted = json((await state(policyId)).currentAcceptedVersion);
    const revised = { ...policyDetails, returnsPolicyVersion: "UK-returns-v2", returnsPolicyTerms: "Merchant-proposed UK returns wording version 2 with a clarified returns contact.", returnsPolicyReference: "Merchant policy register RETURNS-UK-2" };
    await save(policyId, revised);
    let current = await state(policyId);
    assert.deepEqual(json(current.currentAcceptedVersion), accepted);
    assert.equal(current.permissions.canDecide, false);
    const submitted = await complete(policyId, { evidenceReference: "Merchant policy check CH-UK-V2" });
    assert.equal(submitted.version, 2);
    assert.equal(submitted.status, "pending");
    current = await apiState(policyId, reviewer);
    assert.equal(current.permissions.canDecide, true);
    assert.equal(current.selectedVersion?.snapshot.details.returnsPolicyVersion, "UK-returns-v2");
    assert.equal(current.currentAcceptedVersion?.snapshot.details.returnsPolicyVersion, "UK-returns-v1");
    assert.equal(current.history.total, 2);
    const oldResponse = await get(reviewer, policyId, shop.id, workspace.id, "?version=1"); assert.equal(oldResponse.status, 200);
    const original = await oldResponse.json() as ChecklistItem;
    assert.deepEqual(json(original.selectedVersion), accepted);
    assert.equal(original.permissions.canDecide, false);
    assert.equal((await command(owner, policyId, { action: "decide", version: 2, decision: "accepted", comments: "Not the named reviewer" })).status, 403);
  });

  await t.test("requested policy changes require comments and retain both correction and accepted history", async () => {
    const pending = await state(policyId);
    assert.equal((await command(reviewer, policyId, { action: "decide", version: 2, decision: "changes_requested", comments: "" })).status, 400);
    assert.equal((await state(policyId)).selectedVersion?.status, "pending");
    assert.equal((await command(reviewer, policyId, { action: "decide", version: 2, decision: "changes_requested", comments: "Identify the merchant's returns contact more clearly." })).status, 200);
    let current = await state(policyId);
    assert.equal(current.currentAcceptedVersion?.version, 1);
    assert.equal(current.selectedVersion?.decision?.comments, "Identify the merchant's returns contact more clearly.");
    await save(policyId, { ...pending.item.details, returnsPolicyVersion: "UK-returns-v2.1", returnsPolicyTerms: "Revised UK returns wording identifying the named merchant returns contact." });
    await complete(policyId, { evidenceReference: "Merchant policy check CH-UK-V21" });
    assert.equal((await command(reviewer, policyId, { action: "decide", version: 3, decision: "accepted", comments: "Accepted the corrected contact wording." })).status, 200);
    current = await apiState(policyId);
    assert.equal(current.currentAcceptedVersion?.version, 3);
    assert.equal(current.history.total, 3);
    const previous = await get(owner, policyId, shop.id, workspace.id, "?version=2");
    assert.equal((await previous.json() as ChecklistItem).selectedVersion?.decision?.decision, "changes_requested");
  });

  await t.test("unchanged saves preserve review, while a material edit blocks a stale decision and retains its exact snapshot", async () => {
    await save(recoveryId, { recoveryContact: "Merchant's business recovery contact register REC-1", accessRevoker: "CosyHousePrints merchant" });
    const first = await complete(recoveryId);
    const pending = await state(recoveryId);
    await save(recoveryId, pending.item.details, { externalService: pending.item.externalService, externalUrl: pending.item.externalUrl });
    assert.deepEqual(json((await state(recoveryId)).selectedVersion), json(first));
    assert.equal((await state(recoveryId)).item.revision, pending.item.revision);
    await save(recoveryId, { ...pending.item.details, recoveryContact: "Updated merchant recovery contact register REC-2" });
    assert.equal((await command(reviewer, recoveryId, { action: "decide", version: first.version, decision: "accepted", comments: "Old browser tab" })).status, 409);
    let current = await state(recoveryId);
    assert.equal(current.selectedVersion?.status, "superseded");
    assert.deepEqual(current.selectedVersion?.snapshot, first.snapshot);
    assert.equal(current.selectedVersion?.decision, null);
    await complete(recoveryId, { evidenceReference: "Recovery register REC-2 reviewed externally" });
    current = await state(recoveryId);
    assert.equal(current.selectedVersion?.version, 2);
    assert.equal(current.selectedVersion?.status, "pending");
  });

  await t.test("whole-item and individual-policy Not applicable entries require reasons and remain merchant reports until reviewed", async () => {
    const iePolicyId = await itemId("04.05", "IE");
    const ieInitial = await state(iePolicyId);
    assert.equal((await command(owner, iePolicyId, { action: "save", revision: ieInitial.item.revision, details: {}, externalService: "Merchant provider", externalUrl: null, reviewerId: reviewer.id })).status, 200);
    const ieSaved = await state(iePolicyId);
    assert.equal((await command(owner, iePolicyId, { action: "complete", revision: ieSaved.item.revision, disposition: "not_applicable", completionDate: "2026-11-30", evidenceReference: null, notApplicableReason: "" })).status, 400);
    const na = await checklists.complete(owner, workspace.id, shop.id, iePolicyId, { revision: ieSaved.item.revision, disposition: "not_applicable", completionDate: "2026-11-30", evidenceReference: null, notApplicableReason: "Merchant confirms this market is not being opened in the current launch." });
    assert.equal(na.status, "pending");
    assert.equal(na.merchant.disposition, "not_applicable");
    assert.ok(na.merchant.notApplicableReason);
    assert.equal(na.decision, null);
    assert.equal(na.snapshot.market.code, "IE");
    assert.equal((await state(policyId)).currentAcceptedVersion?.snapshot.market.code, "GB");
    const traderDetails = { traderInformation: "Merchant trading name and business contact reference TRADER-UK-1", productInformation: "Three nursery prints; merchant's product-information register PRODUCT-UK-1", marketReviewScope: "Review the supplied trader and print information for the intended UK Etsy market." };
    await save(marketId, traderDetails, { reviewerId: null });
    await assert.rejects(complete(marketId), statusError(400));
    assert.equal((await state(marketId)).selectedVersion, null, "A market-information review needs a named responsible reviewer.");
    await save(marketId, traderDetails);
    const trader = await complete(marketId, { evidenceReference: "Merchant UK information register MARKET-UK-1" });
    assert.equal(trader.reviewer.id, reviewer.id);
    assert.equal(trader.snapshot.market.code, "GB");
    assert.ok(trader.snapshot.details.traderInformation && trader.snapshot.details.productInformation && trader.snapshot.details.marketReviewScope);
  });

  await t.test("concurrent opposing review decisions have one terminal outcome and retries preserve its original evidence", async () => {
    const submitted = await complete(billingId);
    const choices = [
      { action: "decide", version: submitted.version, decision: "accepted", comments: "Recorded responsibilities accepted." },
      { action: "decide", version: submitted.version, decision: "changes_requested", comments: "Please clarify who pays supplier charges." },
    ];
    const responses = await Promise.all(choices.map((input) => command(reviewer, billingId, input)));
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
    const decided = await state(billingId);
    const outcome = decided.selectedVersion;
    assert.ok(outcome?.decision);
    assert.equal(await database.prisma.shopChecklistDecision.count({ where: { itemId: billingId } }), 1);
    const retry = await command(reviewer, billingId, { action: "decide", version: outcome.version, decision: outcome.decision.decision, comments: "Retry must not replace original comments or actor time." });
    assert.equal(retry.status, 200);
    assert.deepEqual(json((await state(billingId)).selectedVersion), json(outcome));
  });

  await t.test("shop, market and merchant boundaries hold even when IDs and reviewer assignments are forged", async () => {
    for (const actor of [operator, stranger, admin]) assert.equal((await get(actor, policyId)).status, 403);
    assert.equal((await get(owner, policyId, secondShop.id)).status, 404);
    assert.equal((await get(owner, policyId, foreignShop.id, otherWorkspace.id)).status, 403);
    assert.equal((await get(stranger, policyId, foreignShop.id, otherWorkspace.id)).status, 404);
    assert.equal((await getShop(owner, foreignShop.id)).status, 404);
    const current = await state(ownershipId);
    const before = json(current);
    for (const reviewerId of [operator.id, stranger.id, admin.id, "nonexistent-reviewer"]) {
      const response = await command(owner, ownershipId, { action: "save", revision: current.item.revision, details: ownershipDetails, externalService: "Etsy", externalUrl: null, reviewerId });
      assert.equal(response.status, 400);
    }
    assert.deepEqual(json(await state(ownershipId)), before);
    assert.equal((await command(owner, policyId, { action: "decide", version: 1, decision: "accepted", market: "IE" })).status, 400);
  });

  await t.test("invalid, sensitive, forged or cross-origin evidence cannot change an item or provider authorisation", async () => {
    const before = json(await state(ownershipId));
    const revision = before.item.revision;
    for (const extra of [{ password: "not-allowed" }, { recoveryCodes: "not-allowed" }, { identityDocument: "not-allowed" }, { fullBankingDetails: "not-allowed" }, { actorId: stranger.id }]) {
      assert.equal((await command(owner, ownershipId, { action: "save", revision, details: ownershipDetails, externalService: "Etsy", externalUrl: null, reviewerId: reviewer.id, ...extra })).status, 400);
    }
    for (const details of [{ ...ownershipDetails, password: "not-allowed" }, { ...ownershipDetails, shopAccountOwner: "password: not-allowed" }]) {
      assert.equal((await command(owner, ownershipId, { action: "save", revision, details, externalService: "Etsy", externalUrl: null, reviewerId: reviewer.id })).status, 400);
    }
    for (const overrides of [{ completionDate: "2026-02-30" }, { completionDate: "2099-01-01" }, { completionDate: "2026-11-30T10:00:00Z" }, { evidenceReference: "" }, { evidenceReference: "x".repeat(241) }, { actorId: stranger.id }]) {
      assert.equal((await command(owner, ownershipId, { action: "complete", revision, ...completion, ...overrides })).status, 400);
    }
    assert.equal((await command(owner, ownershipId, { action: "save", revision, details: ownershipDetails, externalService: "Etsy", externalUrl: "https://user:password@provider.example.test/", reviewerId: reviewer.id })).status, 400);
    assert.equal((await command(owner, ownershipId, { action: "complete", revision, ...completion }, shop.id, workspace.id, "https://untrusted.example.test")).status, 403);
    assert.equal((await command(owner, ownershipId, { action: "save", revision, details: { shopAccountOwner: "x".repeat(66_000) } })).status, 413);
    assert.deepEqual(json(await state(ownershipId)), before);
    assert.deepEqual(await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: providerBefore.id } }), providerBefore);
  });

  await t.test("changing the named reviewer removes the old person's item and history access immediately", async () => {
    const submitted = await complete(ownershipId);
    assert.equal((await get(reviewer, ownershipId)).status, 200);
    const current = await state(ownershipId);
    await save(ownershipId, current.item.details, { reviewerId: otherReviewer.id });
    assert.equal((await get(reviewer, ownershipId)).status, 403);
    assert.equal((await get(reviewer, ownershipId, shop.id, workspace.id, "?version=1")).status, 403);
    assert.equal((await command(reviewer, ownershipId, { action: "decide", version: submitted.version, decision: "accepted", comments: "Stale assignment" })).status, 403);
    const replacement = await apiState(ownershipId, otherReviewer);
    assert.equal(replacement.permissions.canDecide, false);
    assert.equal(replacement.selectedVersion?.status, "superseded");
    await complete(ownershipId, { evidenceReference: "Merchant responsibility check reassigned for review" });
    assert.equal((await command(otherReviewer, ownershipId, { action: "decide", version: 2, decision: "accepted", comments: "Accepted the explicitly assigned ownership record." })).status, 200);
    assert.equal((await list(reviewer)).status, 200);
    assert.ok(!JSON.stringify(await (await list(reviewer)).json()).includes(ownershipId));
  });

  await t.test("explicit reopening permits evidence corrections while an old completion cannot replace the new pending review", async () => {
    const first = await state(verificationId);
    const oldVersion = json(first.selectedVersion);
    assert.equal((await command(owner, verificationId, { action: "reopen", revision: first.item.revision })).status, 200);
    const reopened = await state(verificationId);
    assert.ok(reopened.item.revision > first.item.revision);
    assert.equal((await command(owner, verificationId, { action: "complete", revision: first.item.revision, ...completion })).status, 409);
    await complete(verificationId, { evidenceReference: "Corrected short merchant reference CH-2026-1130-A" });
    const refreshed = await apiState(verificationId);
    assert.equal(refreshed.selectedVersion?.version, 2);
    assert.equal(refreshed.selectedVersion?.merchant.evidenceReference, "Corrected short merchant reference CH-2026-1130-A");
    const earlier = await get(owner, verificationId, shop.id, workspace.id, "?version=1");
    const preserved = (await earlier.json() as ChecklistItem).selectedVersion;
    assert.deepEqual(preserved?.snapshot, oldVersion.snapshot);
    assert.deepEqual(preserved?.merchant, oldVersion.merchant);
    assert.equal(preserved?.status, "superseded");
  });

  await t.test("revoking the signed-in reviewer blocks their already-open decision form and keeps their own shop available", async () => {
    const before = json(await apiState(recoveryId, reviewer));
    assert.equal(before.permissions.canDecide, true);
    await invitations.revoke(owner, workspace.id, reviewer.id);
    assert.equal((await command(reviewer, recoveryId, { action: "decide", version: before.selectedVersion.version, decision: "accepted", comments: "Form opened before revocation" })).status, 403);
    assert.equal((await get(reviewer, recoveryId)).status, 403);
    assert.equal((await getShop(reviewer)).status, 403);
    assert.equal((await list(reviewer)).status, 403);
    const ownerView = await state(recoveryId);
    assert.equal(ownerView.selectedVersion?.decision, null);
    assert.deepEqual(json(ownerView.selectedVersion), before.selectedVersion);
    const ownerName = (await database.prisma.user.findUniqueOrThrow({ where: { id: owner.id } })).name;
    assert.equal(ownerView.summary.reviewerUnavailable, true);
    assert.equal(ownerView.summary.nextActorName, ownerName);
    const queueItem = (await shopState()).items.find((item) => item.id === recoveryId);
    assert.ok(queueItem);
    assert.equal(queueItem.reviewerUnavailable, true);
    assert.equal(queueItem.nextActorName, ownerName, "The owner must see a reassignment action rather than waiting on a revoked reviewer.");
    assert.equal((await initialize(reviewer, reviewerShop.id, "GB", reviewerWorkspace.id)).status, 200);
    assert.equal((await getShop(reviewer, reviewerShop.id, reviewerWorkspace.id)).status, 200);
  });

  await t.test("checklist completion and review never authorise marketplace access or manufacture operational records", async () => {
    assert.deepEqual(await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: providerBefore.id } }), providerBefore);
    assert.equal(await database.prisma.marketplaceConnection.count(), 1);
    assert.equal(await database.prisma.listing.count(), 0);
    assert.equal(await database.prisma.workspaceTask.count(), 0);
    assert.equal(await database.prisma.approvalRequest.count(), 0);
    assert.equal(await database.prisma.shopChecklistItem.count({ where: { shopId: secondShop.id } }), 6);
    assert.equal(await database.prisma.shopChecklistVersion.count({ where: { item: { shopId: secondShop.id } } }), 0);
    assert.equal(verificationEmails.length, 6);
    assert.equal(invitationEmails.length, 3);
  });
});
