import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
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
import { createShopRepository } from "../lib/workspaces/shops";
import { createShopSetupService } from "../lib/workspaces/shop-setup";
import { emptyShopSetupContent, normalizeShopSetupChannel, normalizeShopSetupContent, safeShopSetupUrl } from "../lib/workspaces/shop-setup-policy";
import { createTestDatabase } from "./helpers/database";

register(new URL("./helpers/next-server-loader.mjs", import.meta.url));
const baseURL = "http://localhost:3000";
type Identity = WorkspaceActor & { email: string; cookie: string };
const statusError = (status: number) => (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === status);
const pgError = (code: string) => (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === code);
const json = (value: unknown) => JSON.parse(JSON.stringify(value));
type Setup = Awaited<ReturnType<ReturnType<typeof createShopSetupService>["get"]>>;
const nurseryId = randomUUID();
const botanicalId = randomUUID();
const frameFaqId = randomUUID();
const sizeOptionId = randomUUID();
const frameOptionId = randomUUID();
const cosyContent = {
  sections: [{ id: nurseryId, title: "Nursery Prints" }, { id: botanicalId, title: "Botanical Prints" }],
  branding: { logoReference: "Asset register CH-LOGO-1", bannerReference: "Asset register CH-BANNER-1" },
  about: { text: "CosyHousePrints creates nursery and botanical prints for welcoming family homes.", faqs: [{ id: frameFaqId, question: "Are frames included?", answer: "Choose unframed or the oak-framed option shown for the print." }] },
  delivery: { destinations: "United Kingdom (GB)", processingEstimate: "Merchant estimate: 3 to 5 working days." },
  productOptions: [{ id: sizeOptionId, name: "Print size", values: ["A3"] }, { id: frameOptionId, name: "Frame", values: ["Unframed", "Oak-framed"] }],
};
const policyDetails = {
  deliveryPolicyApplicability: "applicable", deliveryPolicyNotApplicableReason: null,
  deliveryPolicyVersion: "UK-delivery-v1", deliveryPolicyTerms: "Merchant's submitted UK delivery wording for CosyHousePrints.", deliveryPolicyReference: "Merchant policy register DELIVERY-UK-1",
  returnsPolicyApplicability: "applicable", returnsPolicyNotApplicableReason: null,
  returnsPolicyVersion: "UK-returns-v1", returnsPolicyTerms: "Merchant's submitted UK returns wording, version 1.", returnsPolicyReference: "Merchant policy register RETURNS-UK-1",
  cancellationPolicyApplicability: "applicable", cancellationPolicyNotApplicableReason: null,
  cancellationPolicyVersion: "UK-cancellation-v1", cancellationPolicyTerms: "Merchant's submitted UK cancellation wording, version 1.", cancellationPolicyReference: "Merchant policy register CANCEL-UK-1",
};

test("shop setup validates ordered buyer-facing content without admitting policy copies or account credentials", () => {
  assert.equal(normalizeShopSetupChannel(" Etsy "), "etsy");
  assert.deepEqual(normalizeShopSetupContent({}), emptyShopSetupContent());
  assert.deepEqual(normalizeShopSetupContent(cosyContent), cosyContent);
  assert.deepEqual(normalizeShopSetupContent({ sections: [...cosyContent.sections].reverse() }).sections.map((section) => section.id), [botanicalId, nurseryId]);
  for (const content of [
    { ...cosyContent, shopId: "another-shop" },
    { ...cosyContent, policies: policyDetails },
    { ...cosyContent, branding: { ...cosyContent.branding, password: "not-for-this-app" } },
    { ...cosyContent, sections: [cosyContent.sections[0], cosyContent.sections[0]] },
    { ...cosyContent, about: { ...cosyContent.about, faqs: [{ id: "not-an-entry-uuid", question: "Frames?", answer: "Recorded option." }] } },
    { ...cosyContent, productOptions: [{ id: frameOptionId, name: "Frame", values: ["Oak", "Oak"] }] },
    { ...cosyContent, branding: { logoReference: "password: not-for-this-app" } },
  ]) assert.throws(() => normalizeShopSetupContent(content), statusError(400));
  assert.equal(safeShopSetupUrl("https://shop.example.test/CosyHousePrints?section=nursery"), "https://shop.example.test/CosyHousePrints?section=nursery");
  for (const url of ["javascript:alert(1)", "/relative-shop", "https://user:password@shop.example.test/", "https://shop.example.test/?token=not-for-this-app"]) assert.throws(() => safeShopSetupUrl(url), statusError(400));
});

test("PP-011 preserves genuine PP-010 shop ownership evidence, decisions and connection metadata during additive migration", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202050000_shop_ownership_policy_checklists" });
  t.after(() => database.close());
  await database.pool.query("INSERT INTO \"user\" (id,name,email,role,\"emailVerified\") VALUES ('legacy-setup-owner','Legacy setup merchant','legacy-setup-owner@example.test','seller',true),('legacy-setup-reviewer','Legacy setup reviewer','legacy-setup-reviewer@example.test','seller',true)");
  await database.pool.query("INSERT INTO workspaces (id,owner_id,name) VALUES ('legacy-setup-workspace','legacy-setup-owner','CosyHousePrints existing workspace')");
  await database.pool.query("INSERT INTO workspace_memberships (workspace_id,user_id,role) VALUES ('legacy-setup-workspace','legacy-setup-reviewer','reviewer')");
  await database.pool.query("INSERT INTO shops (id,owner_id,workspace_id,name,created_at,updated_at) VALUES ('legacy-setup-shop','legacy-setup-owner','legacy-setup-workspace','CosyHousePrints','2026-11-28T09:01:02.123456Z','2026-11-29T10:02:03.654321Z')");
  await database.pool.query("INSERT INTO marketplace_connections (id,owner_id,workspace_id,shop_id,marketplace,external_shop_id,status,created_at) VALUES ('legacy-setup-connection','legacy-setup-owner','legacy-setup-workspace','legacy-setup-shop','etsy','existing-private-provider-reference','pending','2026-11-29T10:03:00.123456Z')");
  await database.pool.query("INSERT INTO listings (id,owner_id,workspace_id,title) VALUES ('legacy-setup-draft','legacy-setup-owner','legacy-setup-workspace','Existing nursery print')");
  await database.pool.query("INSERT INTO workspace_tasks (id,workspace_id,listing_id,creator_id,checklist_source_id,title,expected_evidence,evidence_required,status,version) VALUES ('legacy-setup-task','legacy-setup-workspace','legacy-setup-draft','legacy-setup-owner','01.07','Existing artwork check','Existing evidence',true,'completed',2)");
  await database.pool.query("INSERT INTO workspace_task_completions (id,task_id,task_version,evidence,actor_id,actor_name,created_at) VALUES ('legacy-setup-completion','legacy-setup-task',2,'Artwork evidence before setup','legacy-setup-owner','Legacy setup merchant','2026-11-29T10:05:00.123456Z')");
  await database.pool.query("INSERT INTO shop_checklists (id,workspace_id,shop_id,market,market_label) VALUES ('legacy-setup-checklist','legacy-setup-workspace','legacy-setup-shop','GB','United Kingdom')");
  await database.pool.query("INSERT INTO shop_checklist_items (id,checklist_id,shop_id,workspace_id,market,source_id,revision,details,external_service,external_url,reviewer_id,reviewer_name) VALUES ('legacy-setup-policy','legacy-setup-checklist','legacy-setup-shop','legacy-setup-workspace','GB','04.05',2,$1::jsonb,'Etsy policy settings','https://provider.example.test/policies','legacy-setup-reviewer','Legacy setup reviewer')", [JSON.stringify(policyDetails)]);
  const snapshot = { shop: { id: "legacy-setup-shop", name: "CosyHousePrints" }, market: { code: "GB", label: "United Kingdom" }, sourceId: "04.05", title: "Delivery, returns and cancellation policies", details: policyDetails, externalService: "Etsy policy settings", externalUrl: "https://provider.example.test/policies" };
  await database.pool.query("INSERT INTO shop_checklist_versions (item_id,version,source_revision,snapshot,status,reviewer_id,reviewer_name,disposition,completion_date,evidence_reference,actor_id,actor_name,recorded_at) VALUES ('legacy-setup-policy',1,2,$1::jsonb,'accepted','legacy-setup-reviewer','Legacy setup reviewer','completed','2026-11-29','Original policy check reference','legacy-setup-owner','Legacy setup merchant','2026-11-29T10:06:00.123456Z')", [JSON.stringify(snapshot)]);
  await database.pool.query("INSERT INTO shop_checklist_decisions (item_id,version,decision,comments,actor_id,actor_name,created_at) VALUES ('legacy-setup-policy',1,'accepted','Original exact UK policy decision','legacy-setup-reviewer','Legacy setup reviewer','2026-11-29T10:07:00.654321Z')");
  await database.pool.query("UPDATE shop_checklist_items SET current_accepted_version=1 WHERE id='legacy-setup-policy'");
  await database.pool.query("INSERT INTO shop_checklist_events (id,item_id,version,event,actor_id,actor_name,details,created_at) VALUES ('legacy-setup-event','legacy-setup-policy',1,'accepted','legacy-setup-reviewer','Legacy setup reviewer','{\"shopId\":\"legacy-setup-shop\",\"market\":\"GB\"}'::jsonb,'2026-11-29T10:07:00.654321Z')");
  const tables = ["user", "workspaces", "workspace_memberships", "shops", "marketplace_connections", "listings", "workspace_tasks", "workspace_task_completions", "shop_checklists", "shop_checklist_items", "shop_checklist_versions", "shop_checklist_decisions", "shop_checklist_events"];
  // Compare every pre-existing column while permitting additive nullable metadata.
  const columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => row.column_name));
  async function records() {
    const result: Record<string, unknown[]> = {};
    for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => ({ data: Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]])) })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return result;
  }
  const before = await records();
  await database.migrate();
  assert.deepEqual(await records(), before, "Shop identity, connection status, exact policy decisions and historical evidence must remain unchanged.");
  assert.equal(await database.prisma.shopConfiguration.count(), 0, "Migrating a saved shop must not fabricate channel settings.");
  assert.equal(await database.prisma.shopChannelConfirmation.count(), 0);
  assert.equal(await database.prisma.shopBuyerReview.count(), 0, "Migrating a saved shop must not fabricate buyer review evidence.");
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});

test("PP-011 shop setup keeps local settings, channel confirmation and buyer evidence separate under real sessions", async (t) => {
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
  const owner = await identity("shop-setup-owner");
  const operator = await identity("shop-setup-operator");
  const reviewer = await identity("shop-setup-reviewer");
  const stranger = await identity("shop-setup-other-merchant");
  const admin = await identity("shop-setup-platform-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner);
  const otherWorkspace = await resolvePersonalWorkspace(database.prisma, stranger);
  const operatorWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  for (const [person, role] of [[operator, "operator"], [reviewer, "reviewer"]] as const) {
    await invitations.invite(owner, workspace.id, person.email, role);
    const link = invitationEmails.findLast((message) => message.to === person.email)?.text.match(/https?:\/\/\S+/)?.[0];
    assert.ok(link, "Workspace invitation emails must stay local.");
    await invitations.accept(person, new URL(link).pathname.split("/").at(-1)!);
  }
  const shops = createShopRepository(database.prisma);
  const shop = await shops.create(owner, workspace.id, { name: "CosyHousePrints" });
  const secondShop = await shops.create(owner, workspace.id, { name: "Other same-workspace shop" });
  const foreignShop = await shops.create(stranger, otherWorkspace.id, { name: "Other merchant private shop" });
  const operatorShop = await shops.create(operator, operatorWorkspace.id, { name: "Operator's personal shop" });
  await database.prisma.marketplaceConnection.create({ data: { id: "setup-private-pending-connection", workspaceId: workspace.id, ownerId: owner.id, shopId: shop.id, marketplace: "etsy", externalShopId: "private-provider-reference-not-to-be-inferred", status: "pending" } });
  const providerBefore = await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: "setup-private-pending-connection" } });
  let clock = new Date("2026-12-01T12:00:00Z");
  const setup = createShopSetupService({ database: database.prisma, now: () => clock });
  const checklists = createShopChecklistService({ database: database.prisma, now: () => clock });
  const setupRoute = await import("../app/api/workspaces/[workspaceId]/shops/[shopId]/setup/route");
  function request(method: string, actor?: Identity, body?: unknown, shopId = shop.id, workspaceId = workspace.id, origin = baseURL) {
    return new Request(`${baseURL}/api/workspaces/${workspaceId}/shops/${shopId}/setup`, { method, headers: { origin, ...(actor ? { cookie: actor.cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  }
  async function get(actor: Identity | undefined, shopId = shop.id, workspaceId = workspace.id) {
    const response = await setupRoute.GET(request("GET", actor, undefined, shopId, workspaceId), { params: Promise.resolve({ workspaceId, shopId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/); return response;
  }
  async function command(actor: Identity, input: unknown, shopId = shop.id, workspaceId = workspace.id, origin = baseURL) {
    const response = await setupRoute.PATCH(request("PATCH", actor, input, shopId, workspaceId, origin), { params: Promise.resolve({ workspaceId, shopId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/); return response;
  }
  async function state(shopId = shop.id, actor = owner, workspaceId = workspace.id) { return setup.get(actor, workspaceId, shopId); }
  async function apiState(shopId = shop.id): Promise<Setup> {
    const response = await get(owner, shopId); assert.equal(response.status, 200); return response.json();
  }
  async function save(content: unknown = cosyContent, channel = "etsy", shopId = shop.id) {
    const current = await state(shopId);
    const response = await command(owner, { action: "save", revision: current.configuration.revision, channel, content }, shopId);
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    return state(shopId);
  }
  async function confirm(group: string, overrides: Record<string, unknown> = {}, shopId = shop.id) {
    const current = await state(shopId);
    const item = current.groups.find((entry) => entry.key === group);
    assert.ok(item, "The confirmation must refer to a real setup group.");
    const payload = { action: "confirm", requestKey: randomUUID(), group, fingerprint: item.fingerprint, confirmationDate: "2026-11-30", reference: `Merchant's ${group} channel confirmation`, ...overrides };
    const response = await command(owner, payload, shopId);
    return { response, payload };
  }
  async function review(device: "desktop" | "mobile", outcome: "passed" | "issues", overrides: Record<string, unknown> = {}, shopId = shop.id) {
    const current = await state(shopId);
    const payload = { action: "review", requestKey: randomUUID(), fingerprint: current.buyerReviewFingerprint, device, shopUrl: "https://shop.example.test/CosyHousePrints", reviewDate: "2026-11-30", outcome, issues: outcome === "issues" ? "The mobile banner crops the logo." : null, nextAction: outcome === "issues" ? "Adjust the banner's safe area on the channel and review it again." : null, ...overrides };
    const response = await command(owner, payload, shopId);
    return { response, payload };
  }

  await t.test("shop management is enforced on real reads and writes independently of seller, Operator, Reviewer or platform Admin roles", async () => {
    assert.equal((await get(undefined)).status, 401);
    assert.equal((await get(owner)).status, 200);
    for (const actor of [operator, reviewer, stranger, admin]) {
      assert.equal((await get(actor)).status, 403);
      await assert.rejects(setup.list(actor, workspace.id), statusError(403));
      assert.equal((await command(actor, { action: "save", revision: 0, channel: "etsy", content: cosyContent })).status, 403);
    }
    assert.equal((await get(stranger, foreignShop.id, otherWorkspace.id)).status, 200);
    assert.equal((await get(operator, operatorShop.id, operatorWorkspace.id)).status, 200);
    assert.equal(invitationEmails.length, 2, "Invitations were captured locally rather than sent to an external mail service.");
  });

  await t.test("direct shop requests cannot substitute another merchant's workspace or shop identity", async () => {
    assert.equal((await get(owner, foreignShop.id)).status, 404);
    assert.equal((await get(stranger, shop.id, otherWorkspace.id)).status, 404);
    assert.equal((await get(owner, foreignShop.id, otherWorkspace.id)).status, 403);
    assert.equal((await command(owner, { action: "save", revision: 0, channel: "etsy", content: cosyContent, shopId: secondShop.id })).status, 400);
    assert.equal((await command(owner, { action: "save", revision: 0, channel: "etsy", content: cosyContent }, shop.id, workspace.id, "https://untrusted.example.test")).status, 403);
    assert.deepEqual(await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: providerBefore.id } }), providerBefore);
  });

  await t.test("opening a saved shop is read-only and an unsaved shop cannot be confirmed or buyer-reviewed", async () => {
    const current = await apiState();
    assert.equal(current.shop.id, shop.id);
    assert.equal(current.shop.name, "CosyHousePrints");
    assert.equal(current.configuration.revision, 0);
    assert.deepEqual(current.configuration.content, emptyShopSetupContent());
    assert.equal(await database.prisma.shopConfiguration.count(), 0);
    assert.equal((await confirm("branding")).response.status, 409);
    assert.equal((await review("desktop", "passed")).response.status, 409);
    assert.equal(await database.prisma.shopChannelConfirmation.count(), 0);
    assert.equal(await database.prisma.shopBuyerReview.count(), 0);
  });

  await t.test("CosyHousePrints saves its ordered sections, frames FAQ, UK delivery estimate and A3/frame options then reopens exactly", async () => {
    await save();
    const refreshed = await apiState();
    assert.equal(refreshed.configuration.revision, 1);
    assert.equal(refreshed.configuration.channel, "etsy");
    assert.deepEqual(refreshed.configuration.content, cosyContent);
    const listed = await setup.list(owner, workspace.id);
    assert.match(JSON.stringify(listed), /CosyHousePrints/);
    assert.match(JSON.stringify(listed), /Other same-workspace shop/);
    assert.doesNotMatch(JSON.stringify(listed), /Other merchant private shop/);
    assert.deepEqual(await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: providerBefore.id } }), providerBefore);
  });

  await t.test("reordering sections and FAQs persists stable item identities and stale forms cannot replace newer settings", async () => {
    const before = await state();
    const secondFaq = { id: randomUUID(), question: "Where do you deliver?", answer: "The offered delivery profile currently covers the United Kingdom." };
    const reordered = { ...cosyContent, sections: [...cosyContent.sections].reverse(), about: { ...cosyContent.about, faqs: [secondFaq, ...cosyContent.about.faqs] } };
    await save(reordered);
    let refreshed = await apiState();
    assert.deepEqual(refreshed.configuration.content.sections.map((section) => section.id), [botanicalId, nurseryId]);
    assert.deepEqual(refreshed.configuration.content.about.faqs.map((faq) => faq.id), [secondFaq.id, frameFaqId]);
    assert.equal((await command(owner, { action: "save", revision: before.configuration.revision, channel: "etsy", content: cosyContent })).status, 409);
    assert.deepEqual((await state()).configuration.content, reordered);
    const reversedFaqs = { ...reordered, about: { ...reordered.about, faqs: [...reordered.about.faqs].reverse() } };
    await save(reversedFaqs);
    refreshed = await apiState();
    assert.deepEqual(refreshed.configuration.content.about.faqs.map((faq) => faq.id), [frameFaqId, secondFaq.id]);
    await save(cosyContent);
  });

  await t.test("channel confirmation records separate evidence for the exact saved value while metadata stays genuinely pending", async () => {
    const current = await state();
    const branding = current.groups.find((group) => group.key === "branding")!;
    assert.equal(branding.status, "needs_check");
    const { response, payload } = await confirm("branding");
    assert.equal(response.status, 200);
    const row = await database.prisma.shopChannelConfirmation.findUniqueOrThrow({ where: { shopId_requestKey: { shopId: shop.id, requestKey: payload.requestKey } } });
    assert.equal(row.group, "branding"); assert.equal(row.channel, "etsy"); assert.equal(row.fingerprint, branding.fingerprint);
    assert.equal(row.actorId, owner.id); assert.equal(row.confirmationDate.toISOString().slice(0, 10), "2026-11-30");
    assert.equal(row.configurationRevision, current.configuration.revision);
    const refreshed = await apiState();
    assert.equal(refreshed.groups.find((group) => group.key === "branding")?.status, "confirmed");
    assert.match(JSON.stringify(refreshed).toLowerCase(), /pending/);
    assert.deepEqual(await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: providerBefore.id } }), providerBefore);
    const replay = await command(owner, payload); assert.equal(replay.status, 200);
    assert.equal(await database.prisma.shopChannelConfirmation.count({ where: { shopId: shop.id } }), 1);
    assert.equal((await command(owner, { ...payload, reference: "Different evidence using the old key" })).status, 409);
  });

  await t.test("unchanged saves and other-group edits keep confirmation while changed or reverted branding needs a fresh channel check", async () => {
    const original = await state();
    const originalBranding = original.groups.find((group) => group.key === "branding")!;
    await save(cosyContent);
    let refreshed = await state();
    assert.equal(refreshed.configuration.revision, original.configuration.revision);
    assert.equal(refreshed.groups.find((group) => group.key === "branding")?.fingerprint, originalBranding.fingerprint);
    assert.equal(refreshed.groups.find((group) => group.key === "branding")?.status, "confirmed");
    const newAbout = { ...cosyContent, about: { ...cosyContent.about, text: "CosyHousePrints prepares nursery artwork and botanical prints for UK homes." } };
    await save(newAbout);
    refreshed = await state();
    assert.equal(refreshed.groups.find((group) => group.key === "branding")?.status, "confirmed");
    const changedBranding = { ...newAbout, branding: { ...newAbout.branding, bannerReference: "Asset register CH-BANNER-2 — wider logo safe area" } };
    await save(changedBranding);
    refreshed = await state();
    assert.equal(refreshed.groups.find((group) => group.key === "branding")?.status, "needs_check");
    assert.notEqual(refreshed.groups.find((group) => group.key === "branding")?.fingerprint, originalBranding.fingerprint);
    assert.equal((await command(owner, { action: "confirm", requestKey: randomUUID(), group: "branding", fingerprint: originalBranding.fingerprint, confirmationDate: "2026-11-30", reference: "Stale already-open branding form" })).status, 409);
    await save(newAbout);
    refreshed = await state();
    assert.equal(refreshed.groups.find((group) => group.key === "branding")?.status, "needs_check", "A → B → A must not silently reuse old channel consent.");
    assert.notEqual(refreshed.groups.find((group) => group.key === "branding")?.fingerprint, originalBranding.fingerprint);
    const { response } = await confirm("branding"); assert.equal(response.status, 200);
    await save(cosyContent);
  });

  await t.test("two shops in one workspace keep independent settings and confirmation evidence even when their revision numbers coincide", async () => {
    const firstBefore = json(await state());
    const secondBefore = await state(secondShop.id);
    assert.equal(secondBefore.configuration.revision, 0);
    assert.deepEqual(secondBefore.configuration.content, emptyShopSetupContent());
    const secondContent = { ...cosyContent, sections: [{ id: randomUUID(), title: "Other shop's landscapes" }], branding: { logoReference: "OTHER-LOGO-1", bannerReference: "OTHER-BANNER-1" }, about: { text: "A separate merchant-facing shop record.", faqs: [] } };
    await save(secondContent, "etsy", secondShop.id);
    assert.deepEqual(json(await state()), firstBefore);
    assert.deepEqual((await apiState(secondShop.id)).configuration.content, secondContent);
    const firstGroup = (await state()).groups.find((group) => group.key === "branding")!;
    assert.equal((await command(owner, { action: "confirm", requestKey: randomUUID(), group: "branding", fingerprint: firstGroup.fingerprint, confirmationDate: "2026-11-30", reference: "Attempt to reuse another shop's confirmation" }, secondShop.id)).status, 409);
    assert.equal(await database.prisma.shopChannelConfirmation.count({ where: { shopId: secondShop.id } }), 0);
    assert.equal((await state(secondShop.id)).groups.find((group) => group.key === "branding")?.status, "needs_check");
  });

  await t.test("PP-010 remains the authoritative policy record and a review decision alone does not stale a channel copy", async () => {
    const before = await state();
    assert.equal(before.groups.find((group) => group.key === "policies")?.canConfirm, false);
    assert.equal((await confirm("policies")).response.status, 409);
    await checklists.initialize(owner, workspace.id, shop.id, { market: "GB" });
    const checklist = await checklists.getShop(owner, workspace.id, shop.id, { market: "GB" });
    const policyItem = checklist.items.find((item) => item.sourceId === "04.05")!;
    assert.equal((await state()).groups.find((group) => group.key === "policies")?.canConfirm, false, "A blank initialized PP-010 item is not a policy ready to copy to the channel.");
    assert.equal((await confirm("policies")).response.status, 409);
    const saved = await checklists.save(owner, workspace.id, shop.id, policyItem.id, { revision: policyItem.revision, details: policyDetails, externalService: "Merchant's Etsy policy settings", externalUrl: "https://provider.example.test/policies", reviewerId: reviewer.id });
    const offered = await state();
    assert.equal(offered.groups.find((group) => group.key === "policies")?.canConfirm, true);
    assert.match(JSON.stringify(offered), /UK-returns-v1/);
    assert.match(JSON.stringify(offered), new RegExp(policyItem.id));
    assert.equal(Object.hasOwn(offered.configuration.content, "policies"), false, "Setup must not create a competing policy editor.");
    const confirmed = await confirm("policies"); assert.equal(confirmed.response.status, 200);
    const fingerprint = (await state()).groups.find((group) => group.key === "policies")!.fingerprint;
    const submitted = await checklists.complete(owner, workspace.id, shop.id, policyItem.id, { revision: saved.revision, disposition: "completed", completionDate: "2026-11-30", evidenceReference: "UK policy pack v1 merchant record", notApplicableReason: null });
    await checklists.decide(reviewer, workspace.id, shop.id, policyItem.id, { version: submitted.version, decision: "accepted", comments: "Accepted this exact UK policy pack." });
    let current = await state();
    assert.equal(current.groups.find((group) => group.key === "policies")?.fingerprint, fingerprint);
    assert.equal(current.groups.find((group) => group.key === "policies")?.status, "confirmed");
    assert.match(JSON.stringify(current), /accepted/);
    const accepted = json((await checklists.getItem(owner, workspace.id, shop.id, policyItem.id)).currentAcceptedVersion);
    const revised = { ...policyDetails, returnsPolicyVersion: "UK-returns-v2", returnsPolicyTerms: "Merchant's revised UK returns wording with a clarified contact." };
    await checklists.save(owner, workspace.id, shop.id, policyItem.id, { revision: saved.revision, details: revised });
    current = await apiState();
    assert.equal(current.groups.find((group) => group.key === "policies")?.status, "needs_check");
    assert.notEqual(current.groups.find((group) => group.key === "policies")?.fingerprint, fingerprint);
    assert.match(JSON.stringify(current), /UK-returns-v2/);
    assert.deepEqual(json((await checklists.getItem(owner, workspace.id, shop.id, policyItem.id)).currentAcceptedVersion), accepted);
    assert.deepEqual((await checklists.getShop(owner, workspace.id, secondShop.id)).items, [], "A second shop does not inherit this merchant policy pack.");
    assert.doesNotMatch(JSON.stringify(await state(secondShop.id)), /UK-returns-v2/);
    await checklists.initialize(owner, workspace.id, shop.id, { market: "IE" });
    const ireland = await checklists.getShop(owner, workspace.id, shop.id, { market: "IE" });
    const irelandPolicy = ireland.items.find((item) => item.sourceId === "04.05")!;
    assert.equal((await state()).groups.find((group) => group.key === "policies")?.canConfirm, false);
    const savedNa = await checklists.save(owner, workspace.id, shop.id, irelandPolicy.id, { revision: irelandPolicy.revision, details: {}, reviewerId: reviewer.id });
    const beforeNa = await state();
    await checklists.complete(owner, workspace.id, shop.id, irelandPolicy.id, { revision: savedNa.revision, disposition: "not_applicable", completionDate: "2026-11-30", evidenceReference: null, notApplicableReason: "The opening range is not offered to Ireland; market setup is retained for a later decision." });
    const afterNa = await apiState();
    assert.equal(afterNa.groups.find((group) => group.key === "policies")?.canConfirm, true, "An explicit dated whole-item not-applicable reason is meaningful policy state.");
    assert.notEqual(afterNa.groups.find((group) => group.key === "policies")?.fingerprint, beforeNa.groups.find((group) => group.key === "policies")?.fingerprint);
    assert.match(JSON.stringify(afterNa.policies), /not_applicable/);
    assert.match(JSON.stringify(afterNa.policies), /not offered to Ireland/);
  });

  let desktopPayload: Awaited<ReturnType<typeof review>>["payload"];
  let mobileIssueId: string;
  await t.test("desktop and mobile buyer checks record independent dated evidence with the authenticated reviewer", async () => {
    const before = await state();
    assert.equal(before.buyerChecks.desktop.status, "outstanding");
    assert.equal(before.buyerChecks.mobile.status, "outstanding");
    const desktop = await review("desktop", "passed"); assert.equal(desktop.response.status, 200);
    desktopPayload = desktop.payload;
    const mobile = await review("mobile", "issues"); assert.equal(mobile.response.status, 200);
    const desktopRow = await database.prisma.shopBuyerReview.findUniqueOrThrow({ where: { shopId_requestKey: { shopId: shop.id, requestKey: desktop.payload.requestKey } } });
    const mobileRow = await database.prisma.shopBuyerReview.findUniqueOrThrow({ where: { shopId_requestKey: { shopId: shop.id, requestKey: mobile.payload.requestKey } } });
    mobileIssueId = mobileRow.id;
    assert.equal(desktopRow.actorId, owner.id); assert.equal(desktopRow.actorName, "shop-setup-owner");
    assert.equal(desktopRow.reviewDate.toISOString().slice(0, 10), "2026-11-30");
    assert.equal(desktopRow.shopUrl, "https://shop.example.test/CosyHousePrints");
    assert.equal(mobileRow.issues, "The mobile banner crops the logo.");
    assert.match(mobileRow.nextAction!, /safe area/);
    const refreshed = await apiState();
    assert.equal(refreshed.buyerChecks.desktop.status, "passed");
    assert.equal(refreshed.buyerChecks.mobile.status, "issues");
    assert.equal(refreshed.buyerReviews.total, 2);
    assert.equal(refreshed.buyerReviews.records.length, 2);
    assert.deepEqual((await state(secondShop.id)).buyerReviews.records, []);
  });

  await t.test("a mobile follow-up retains the original cropped-banner evidence and records how the issue was resolved", async () => {
    const original = await database.prisma.shopBuyerReview.findUniqueOrThrow({ where: { id: mobileIssueId } });
    clock = new Date("2026-12-01T12:30:00Z");
    const followUp = await review("mobile", "passed", { followUpToId: mobileIssueId, reviewDate: "2026-12-01", issues: "Resolved: the banner safe area now leaves the complete logo visible on mobile.", nextAction: null });
    assert.equal(followUp.response.status, 200);
    const refreshed = await apiState();
    assert.equal(refreshed.buyerChecks.desktop.status, "passed");
    assert.equal(refreshed.buyerChecks.mobile.status, "passed");
    assert.equal(refreshed.buyerChecks.mobile.latest?.followUpToId, mobileIssueId);
    assert.match(refreshed.buyerChecks.mobile.latest?.issues ?? "", /Resolved/);
    assert.equal(refreshed.buyerReviews.total, 3);
    assert.ok(refreshed.buyerReviews.records.some((record) => record.id === mobileIssueId && record.issues === original.issues));
    assert.deepEqual(await database.prisma.shopBuyerReview.findUniqueOrThrow({ where: { id: mobileIssueId } }), original);
    await assert.rejects(database.pool.query("UPDATE shop_buyer_reviews SET issues='Rewritten issue' WHERE id=$1", [mobileIssueId]), pgError("P0001"));
  });

  await t.test("review retries and concurrent submissions retain one original evidence record while reused keys reject different evidence", async () => {
    const countBefore = await database.prisma.shopBuyerReview.count({ where: { shopId: shop.id } });
    const original = await database.prisma.shopBuyerReview.findUniqueOrThrow({ where: { shopId_requestKey: { shopId: shop.id, requestKey: desktopPayload.requestKey } } });
    const repeated = await command(owner, desktopPayload); assert.equal(repeated.status, 200);
    assert.equal(await database.prisma.shopBuyerReview.count({ where: { shopId: shop.id } }), countBefore);
    assert.deepEqual(await database.prisma.shopBuyerReview.findUniqueOrThrow({ where: { id: original.id } }), original);
    assert.equal((await command(owner, { ...desktopPayload, issues: "Different evidence under the original request key" })).status, 409);
    const current = await state();
    const payload = { ...desktopPayload, requestKey: randomUUID(), fingerprint: current.buyerReviewFingerprint, issues: "Concurrent desktop recheck found no outstanding issues." };
    const results = await Promise.all([command(owner, payload), command(owner, payload)]);
    assert.deepEqual(results.map((response) => response.status), [200, 200]);
    assert.equal(await database.prisma.shopBuyerReview.count({ where: { shopId: shop.id } }), countBefore + 1);
    assert.equal(await database.prisma.shopSetupEvent.count({ where: { shopId: shop.id, event: "buyer_reviewed", details: { path: ["reviewId"], equals: (await database.prisma.shopBuyerReview.findUniqueOrThrow({ where: { shopId_requestKey: { shopId: shop.id, requestKey: payload.requestKey } } })).id } } }), 1);
  });

  await t.test("changing saved content makes both buyer checks outstanding for recheck and rejects an old browser form", async () => {
    const before = await state();
    const originalDesktop = await database.prisma.shopBuyerReview.findUniqueOrThrow({ where: { shopId_requestKey: { shopId: shop.id, requestKey: desktopPayload.requestKey } } });
    await save({ ...cosyContent, branding: { ...cosyContent.branding, bannerReference: "CH-BANNER-3 — changed after channel check" } });
    const refreshed = await apiState();
    assert.equal(refreshed.buyerChecks.desktop.status, "needs_recheck");
    assert.equal(refreshed.buyerChecks.mobile.status, "needs_recheck");
    assert.equal(refreshed.buyerChecks.mobile.latest?.isCurrent, false);
    assert.notEqual(refreshed.buyerReviewFingerprint, before.buyerReviewFingerprint);
    assert.equal((await command(owner, { ...desktopPayload, requestKey: randomUUID(), fingerprint: before.buyerReviewFingerprint })).status, 409);
    assert.equal((await command(owner, desktopPayload)).status, 200, "An identical retry must recover its original evidence even after later material edits.");
    assert.deepEqual(await database.prisma.shopBuyerReview.findUniqueOrThrow({ where: { id: originalDesktop.id } }), originalDesktop);
    assert.equal(refreshed.groups.find((group) => group.key === "branding")?.status, "needs_check");
    assert.deepEqual(await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: providerBefore.id } }), providerBefore);
  });

  await t.test("follow-up evidence cannot attach to a different shop, device or selected channel", async () => {
    assert.equal((await review("desktop", "passed", { followUpToId: mobileIssueId })).response.status, 404);
    assert.equal((await review("mobile", "passed", { followUpToId: mobileIssueId }, secondShop.id)).response.status, 404);
    assert.equal((await review("mobile", "passed", { followUpToId: mobileIssueId, reviewDate: "2026-11-29" })).response.status, 400);
    const before = await state();
    await save(before.configuration.content, "shopify");
    const switched = await state();
    assert.equal(switched.configuration.channel, "shopify");
    assert.equal(switched.connection.status, "not_connected", "Etsy metadata must not claim that a different selected channel is connected.");
    assert.ok(switched.groups.every((group) => group.status === "needs_check"));
    assert.equal(switched.buyerChecks.desktop.status, "needs_recheck");
    assert.equal(switched.buyerChecks.mobile.status, "needs_recheck");
    assert.equal((await review("mobile", "passed", { followUpToId: mobileIssueId })).response.status, 404);
    await save(before.configuration.content, "etsy");
    const restored = await state();
    assert.equal(restored.connection.status, "pending");
    assert.ok(restored.groups.every((group) => group.status === "needs_check"));
    assert.equal(await database.prisma.marketplaceConnection.count({ where: { shopId: shop.id } }), 1);
    assert.deepEqual(await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: providerBefore.id } }), providerBefore);
  });

  await t.test("malformed dates, forged actors, missing findings and secret-bearing URLs cannot create evidence", async () => {
    const countBefore = await database.prisma.shopBuyerReview.count({ where: { shopId: shop.id } });
    const current = await state();
    const base = { action: "review", requestKey: randomUUID(), fingerprint: current.buyerReviewFingerprint, device: "mobile", shopUrl: "https://shop.example.test/CosyHousePrints", reviewDate: "2026-11-30", outcome: "issues", issues: "Logo cropped", nextAction: "Merchant adjusts the banner" };
    for (const input of [
      { ...base, actorId: stranger.id }, { ...base, reviewerId: stranger.id }, { ...base, recordedAt: "2026-11-01T00:00:00Z" },
      { ...base, reviewDate: "2026-02-30" }, { ...base, reviewDate: "9999-12-31" }, { ...base, device: "tablet" },
      { ...base, issues: "" }, { ...base, nextAction: null }, { ...base, fingerprint: "not-a-current-fingerprint" },
      { ...base, shopUrl: "https://shop.example.test/reset?token=not-for-this-app" },
    ]) assert.equal((await command(owner, input)).status, 400);
    assert.equal(await database.prisma.shopBuyerReview.count({ where: { shopId: shop.id } }), countBefore);
    const group = current.groups.find((group) => group.key === "branding")!;
    for (const input of [
      { action: "confirm", requestKey: randomUUID(), group: "branding", fingerprint: group.fingerprint, confirmationDate: "9999-12-31", reference: "A future check" },
      { action: "confirm", requestKey: randomUUID(), group: "branding", fingerprint: group.fingerprint, confirmationDate: "2026-11-30", reference: "" },
      { action: "confirm", requestKey: randomUUID(), group: "branding", fingerprint: group.fingerprint, confirmationDate: "2026-11-30", reference: "password: not-for-this-app" },
    ]) assert.equal((await command(owner, input)).status, 400);
  });

  await t.test("fresh authority is checked even for evidence retries and revocation never removes a person's own shop", async () => {
    const before = await state();
    assert.equal((await command(operator, desktopPayload)).status, 403);
    await invitations.revoke(owner, workspace.id, operator.id);
    assert.equal((await get(operator)).status, 403);
    assert.equal((await get(operator, operatorShop.id, operatorWorkspace.id)).status, 200);
    await database.prisma.user.update({ where: { id: owner.id }, data: { banned: true } });
    await assert.rejects(setup.get(owner, workspace.id, shop.id), statusError(403));
    assert.ok([401, 403].includes((await command(owner, desktopPayload)).status));
    await database.prisma.user.update({ where: { id: owner.id }, data: { banned: false } });
    assert.deepEqual(json((await state()).configuration), json(before.configuration));
    assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), 0);
    assert.equal(await database.prisma.workspaceTask.count({ where: { workspaceId: workspace.id } }), 0);
    assert.deepEqual(await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: providerBefore.id } }), providerBefore);
  });
});
