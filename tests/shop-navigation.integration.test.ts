import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { listSellerShopChoices, parseShopPreference, selectedShop, SELECTED_SHOP_COOKIE } from "../lib/shops/navigation";
import { createTestDatabase } from "./helpers/database";

register(new URL("./helpers/next-server-loader.mjs", import.meta.url));

test("shop selection reloads owner access and persists only the exact authorised local identity", async (t) => {
  const database = await createTestDatabase(), baseURL = "http://localhost:3000", secret = randomBytes(48).toString("hex");
  const keys = ["DATABASE_URL", "BETTER_AUTH_URL", "BETTER_AUTH_SECRET", "AUTH_TRUST_RAILWAY_PROXY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: secret, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const emails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, sendEmail: async (message) => { emails.push(message); } });
  async function identity(name: string) {
    const email = `${name}@example.test`;
    const signup = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, { method: "POST", headers: { origin: baseURL, "content-type": "application/json" }, body: JSON.stringify({ name, email, password: "ShopNavigationFixture1234!", callbackURL: "/dashboard" }) }));
    assert.equal(signup.status, 200); const { user } = await signup.json();
    const link = emails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/u)?.[0]; assert.ok(link);
    const verified = await auth.handler(new Request(link, { headers: { origin: baseURL } })); assert.equal(verified.status, 302);
    return { id: user.id as string, role: "seller", email, emailVerified: true, cookie: verified.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ") };
  }
  const owner = await identity("shop-navigation-owner"), other = await identity("shop-navigation-other");
  const workspace = await resolvePersonalWorkspace(database.prisma, owner), foreignWorkspace = await resolvePersonalWorkspace(database.prisma, other);
  const shops = createShopRepository(database.prisma);
  const local = await shops.create(owner, workspace.id, { name: "The same shop name" }), foreign = await shops.create(other, foreignWorkspace.id, { name: "The same shop name" });
  await database.prisma.shop.create({ data: { id: randomUUID(), workspaceId: workspace.id, ownerId: owner.id, name: "Etsy shop awaiting authorisation", etsyOnboarding: true } });
  await database.prisma.marketplaceConnection.create({ data: { id: randomUUID(), workspaceId: workspace.id, ownerId: owner.id, shopId: local.id, marketplace: "etsy", externalShopId: "unverified-id", status: "connected" } });
  const route = await import("../app/api/seller/selected-shop/route");
  const request = (actor: typeof owner | null, fields: unknown, origin = baseURL) => new Request(baseURL + "/api/seller/selected-shop", { method: "POST", headers: { origin, "content-type": "application/json", ...(actor ? { cookie: actor.cookie } : {}) }, body: JSON.stringify(fields) });

  await t.test("only actual local shops are choices and historical metadata cannot manufacture connection proof", async () => {
    const choices = await listSellerShopChoices(database.prisma, owner);
    assert.deepEqual(choices.map((shop) => shop.id), [local.id]);
    assert.equal(choices[0].connected, false);
    assert.equal(choices[0].href, `/workspaces/${workspace.id}/shops/${local.id}/listings`);
    assert.ok(!JSON.stringify(choices).includes(foreign.id));
  });
  await t.test("same-origin selection sets an account-bound HttpOnly cookie without changing the shop", async () => {
    const before = await database.prisma.shop.findUniqueOrThrow({ where: { id: local.id } });
    const result = await route.POST(request(owner, { workspaceId: workspace.id, shopId: local.id })); assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { href: `/workspaces/${workspace.id}/shops/${local.id}/listings` });
    assert.match(result.headers.get("cache-control") ?? "", /no-store/u);
    const cookie = result.headers.getSetCookie().find((value) => value.startsWith(SELECTED_SHOP_COOKIE + "=")); assert.ok(cookie); assert.match(cookie, /; HttpOnly; SameSite=Lax$/u);
    const preference = parseShopPreference(cookie.split(";")[0].slice(SELECTED_SHOP_COOKIE.length + 1));
    assert.deepEqual(preference, { userId: owner.id, workspaceId: workspace.id, shopId: local.id });
    assert.equal(selectedShop(other, await listSellerShopChoices(database.prisma, other), preference), undefined);
    assert.deepEqual(await database.prisma.shop.findUniqueOrThrow({ where: { id: local.id } }), before);
  });
  await t.test("foreign, malformed, anonymous and cross-origin selections never set a preference", async () => {
    const cases = [
      { actor: owner, input: { workspaceId: workspace.id, shopId: foreign.id }, expected: 404 },
      { actor: owner, input: { workspaceId: foreignWorkspace.id, shopId: foreign.id }, expected: 403 },
      { actor: null, input: { workspaceId: workspace.id, shopId: local.id }, expected: 401 },
      { actor: owner, input: { workspaceId: workspace.id, shopId: local.id }, origin: "https://outside.example.test", expected: 403 },
      { actor: owner, input: { workspaceId: workspace.id, shopId: local.id, href: "https://outside.example.test" }, expected: 400 },
      { actor: owner, input: { workspaceId: workspace.id, shopId: [local.id] }, expected: 400 },
    ];
    for (const entry of cases) { const result = await route.POST(request(entry.actor, entry.input, entry.origin)); assert.equal(result.status, entry.expected); assert.equal(result.headers.get("set-cookie"), null); }
  });
  await t.test("Operator and Reviewer membership never grants the owner shop selector", async () => {
    await database.prisma.workspaceMembership.create({ data: { workspaceId: workspace.id, userId: other.id, role: "operator" } });
    const membership = { workspaceId_userId: { workspaceId: workspace.id, userId: other.id } };
    for (const role of ["operator", "reviewer"] as const) {
      await database.prisma.workspaceMembership.update({ where: membership, data: { role } });
      assert.equal((await route.POST(request(other, { workspaceId: workspace.id, shopId: local.id }))).status, 403);
      assert.deepEqual((await listSellerShopChoices(database.prisma, other)).map((shop) => shop.id), [foreign.id]);
    }
    await database.prisma.workspaceMembership.delete({ where: membership });
  });
});
