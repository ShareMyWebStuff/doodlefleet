import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readdir } from "node:fs/promises";
import { after, before, describe, it } from "node:test";

import { createDoodleFleetAuth, type AuthEmail, type DoodleFleetAuth } from "../lib/auth/config";
import { createTestDatabase, type TestDatabase } from "./helpers/database";
import { promoteAdmin } from "../scripts/promote-admin.mjs";

const baseURL = "http://localhost:3000";
const email = "seller-auth-test@example.test";
const password = "Peppy1234!";
const newPassword = "Reset1234!";

describe("Better Auth Prisma adapter against disposable PostgreSQL", { concurrency: false }, () => {
  let database: TestDatabase;
  let auth: DoodleFleetAuth;
  let userId: string;
  let verifiedCookie = "";
  let signedInCookie = "";
  let registrationUserFields: string[];
  const emails: AuthEmail[] = [];
  const secret = randomBytes(48).toString("hex");

  before(async () => {
    database = await createTestDatabase();
    auth = createDoodleFleetAuth({
      database: database.prisma,
      baseURL,
      secret,
      sendEmail: async (message) => { emails.push(message); },
    });
  });

  after(async () => { await database?.close(); });

  async function request(
    path: string,
    body?: Record<string, unknown>,
    cookie = "",
    instance = auth,
    origin = baseURL,
  ) {
    return instance.handler(new Request(`${baseURL}/api/auth${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        origin,
        "x-forwarded-for": "127.0.0.1",
        ...(body ? { "content-type": "application/json" } : {}),
        ...(cookie ? { cookie } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }));
  }

  function cookies(response: Response) {
    return response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  }

  function latestEmailLink(subject: string, recipient = email) {
    const message = emails.findLast((message) => message.to === recipient && message.subject.includes(subject));
    assert.ok(message, `Expected a captured ${subject} email.`);
    const link = message.text.match(/https?:\/\/\S+/)?.[0];
    assert.ok(link, "Expected an email action URL.");
    return new URL(link);
  }

  it("registers public accounts as sellers while ignoring submitted roles", async () => {
    const response = await request("/sign-up/email", {
      name: "Seller Test",
      email,
      password,
      role: "admin",
      callbackURL: "/dashboard",
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    registrationUserFields = Object.keys(result.user).sort();
    assert.equal(result.user.role, "seller");
    assert.equal(result.token, null);
    userId = result.user.id;
    const user = (await database.pool.query('SELECT id, role, "emailVerified" FROM "user" WHERE email=$1', [email])).rows[0];
    assert.equal(user.id, userId);
    assert.equal(user.role, "seller");
    assert.equal(user.emailVerified, false);
    assert.equal((await database.pool.query('SELECT count(*)::int AS count FROM session WHERE "userId"=$1', [userId])).rows[0].count, 0);
  });

  it("rejects an unverified credential sign-in and captures its verification email", async () => {
    const response = await request("/sign-in/email", { email, password, callbackURL: "/dashboard" });
    assert.equal(response.status, 403);
    assert.equal((await request("/get-session")).status, 200);
    assert.equal(await (await request("/get-session")).json(), null);
    assert.equal(latestEmailLink("Verify").pathname, "/api/auth/verify-email");
  });

  it("verifies the email, issues a session and redirects to the seller dashboard", async () => {
    const link = latestEmailLink("Verify");
    const response = await request(`${link.pathname.replace("/api/auth", "")}${link.search}`);
    assert.equal(response.status, 302);
    assert.equal(new URL(response.headers.get("location")!, baseURL).pathname, "/dashboard");
    verifiedCookie = cookies(response);
    assert.ok(verifiedCookie.includes("session_token="));
    const session = await (await request("/get-session", undefined, verifiedCookie)).json();
    assert.equal(session.user.id, userId);
    assert.equal(session.user.emailVerified, true);
    assert.equal(session.user.role, "seller");
  });

  it("does not allow profile updates to elevate the account role", async () => {
    const response = await request("/update-user", { name: "Unchanged role", role: "admin" }, verifiedCookie);
    assert.equal(response.status, 200);
    const user = (await database.pool.query('SELECT role FROM "user" WHERE id=$1', [userId])).rows[0];
    assert.equal(user.role, "seller");
  });


  it("denies seller and anonymous access to admin operations", async () => {
    assert.equal((await request("/admin/list-users")).status, 401);
    assert.equal((await request("/admin/list-users", undefined, verifiedCookie)).status, 403);
    assert.equal((await request("/admin/set-role", { userId, role: "admin" }, verifiedCookie)).status, 403);
    assert.equal((await request("/admin/create-user", { name: "Injected", email: "not-created@example.test", password }, verifiedCookie)).status, 403);
  });

  it("re-reads the admin role from the database and permits only the implemented directory", async () => {
    // Models the operator-only promotion; it does not add a public promotion endpoint.
    await database.pool.query('UPDATE "user" SET role=$1 WHERE id=$2', ["admin", userId]);
    const session = await (await request("/get-session", undefined, verifiedCookie)).json();
    assert.equal(session.user.role, "admin");
    const response = await request("/admin/list-users", undefined, verifiedCookie);
    assert.equal(response.status, 200);
    assert.ok((await response.json()).users.some((user: { id: string }) => user.id === userId));

    const denied = [
      ["/admin/set-role", { userId, role: "seller" }],
      ["/admin/create-user", { name: "Forbidden", email: "forbidden@example.test", password }],
      ["/admin/remove-user", { userId }],
      ["/admin/impersonate-user", { userId }],
      ["/admin/ban-user", { userId }],
      ["/admin/set-user-password", { userId, newPassword }],
      ["/admin/revoke-user-sessions", { userId }],
    ] as const;
    for (const [path, body] of denied) {
      assert.equal((await request(path, body, verifiedCookie)).status, 403, path);
    }
  });

  it("preserves an existing admin and user ID on repeated public registration", async () => {
    const response = await request("/sign-up/email", { name: "Duplicate", email, password, role: "seller" });
    assert.equal(response.status, 200);
    const duplicate = await response.json();
    assert.deepEqual(Object.keys(duplicate.user).sort(), registrationUserFields);
    assert.equal(duplicate.user.role, "seller");
    assert.equal(duplicate.token, null);
    const users = (await database.pool.query('SELECT id, role FROM "user" WHERE email=$1', [email])).rows;
    assert.deepEqual(users, [{ id: userId, role: "admin" }]);
  });

  it("forces seller on the same internal user creation path used by social sign-in", async () => {
    const context = await auth.$context;
    const user = await context.internalAdapter.createUser({
      name: "Social Test",
      email: "social-auth-test@example.test",
      emailVerified: true,
      role: "admin",
    }, { method: "oauth", oauth: { providerId: "google", profile: { role: "admin", email_verified: true } } });
    assert.equal(user.role, "seller");
    const stored = (await database.pool.query('SELECT role FROM "user" WHERE id=$1', [user.id])).rows[0];
    assert.equal(stored.role, "seller");
    await assert.rejects(database.pool.query('UPDATE "user" SET role=$1 WHERE id=$2', ["admin,seller", user.id]), { code: "23514" });
  });

  it("returns the same password-reset request result for known and unknown addresses", async () => {
    const known = await request("/request-password-reset", { email, redirectTo: `${baseURL}/reset-password` });
    const unknown = await request("/request-password-reset", { email: "unknown@example.test", redirectTo: `${baseURL}/reset-password` });
    assert.equal(known.status, 200);
    assert.equal(unknown.status, 200);
    assert.deepEqual(await known.json(), await unknown.json());
    assert.ok(latestEmailLink("Reset").pathname.startsWith("/api/auth/reset-password/"));
  });

  it("resets once, rejects invalid/reused tokens and revokes existing sessions", async () => {
    assert.equal((await request("/reset-password", { newPassword, token: "invalid-test-token" })).status, 400);
    const link = latestEmailLink("Reset");
    const landing = await request(`${link.pathname.replace("/api/auth", "")}${link.search}`);
    assert.equal(landing.status, 302);
    const resetURL = new URL(landing.headers.get("location")!, baseURL);
    assert.equal(resetURL.pathname, "/reset-password");
    const token = resetURL.searchParams.get("token");
    assert.ok(token);
    assert.equal((await request("/reset-password", { newPassword, token })).status, 200);
    assert.equal((await request("/reset-password", { newPassword, token })).status, 400);
    assert.equal(await (await request("/get-session", undefined, verifiedCookie)).json(), null);
    assert.equal((await request("/sign-in/email", { email, password })).status, 401);
    const login = await request("/sign-in/email", { email, password: newPassword });
    assert.equal(login.status, 200);
    signedInCookie = cookies(login);
    assert.ok(signedInCookie.includes("session_token="));
  });

  it("signs out and invalidates the previous session on the server", async () => {
    assert.equal((await request("/sign-out", {}, signedInCookie)).status, 200);
    assert.equal(await (await request("/get-session", undefined, signedInCookie)).json(), null);
  });

  it("rejects untrusted origins and leaves email authentication independent of Google", async () => {
    const untrusted = await request("/sign-in/email", { email, password: newPassword }, "", auth, "https://untrusted.example.test");
    assert.equal(untrusted.status, 403);
    const disabledGoogle = await request("/sign-in/social", { provider: "google", callbackURL: "/dashboard" });
    assert.equal(disabledGoogle.status, 404);
    const configured = createDoodleFleetAuth({
      database: database.prisma,
      baseURL,
      secret,
      sendEmail: async (message) => { emails.push(message); },
      google: { clientId: "test-client.apps.googleusercontent.com", clientSecret: "test-only-not-a-live-secret" },
    });
    const enabledGoogle = await request("/sign-in/social", { provider: "google", callbackURL: "/dashboard" }, "", configured);
    assert.equal(enabledGoogle.status, 200);
    const result = await enabledGoogle.json();
    assert.equal(new URL(result.url).hostname, "accounts.google.com");
  });

  it("promotes only an explicitly matched verified account, preserving ownership and audit history", async () => {
    const context = await auth.$context;
    const chosen = await context.internalAdapter.createUser({
      name: "Chosen Admin",
      email: "chosen-admin@example.test",
      emailVerified: true,
    }, { method: "email-password" });
    const unverified = await context.internalAdapter.createUser({
      name: "Unverified",
      email: "unverified-admin@example.test",
      emailVerified: false,
    }, { method: "email-password" });
    await assert.rejects(promoteAdmin(database.prisma, { userId: chosen.id, email: unverified.email }), /No account matches/);
    await assert.rejects(promoteAdmin(database.prisma, { userId: unverified.id, email: unverified.email }), /Verify this account/);
    const workspace = await database.prisma.workspace.create({ data: { ownerId: chosen.id } });
    await database.pool.query("INSERT INTO shops (id,owner_id,workspace_id,name) VALUES ($1,$2,$3,$4)", ["promotion-owned-shop", chosen.id, workspace.id, "Preserved shop"]);
    await context.internalAdapter.createSession(chosen.id);
    assert.deepEqual(await promoteAdmin(database.prisma, { userId: chosen.id, email: chosen.email }), { changed: true });
    assert.deepEqual(await promoteAdmin(database.prisma, { userId: chosen.id, email: chosen.email }), { changed: false });
    const user = (await database.pool.query('SELECT id,role FROM "user" WHERE email=$1', [chosen.email])).rows[0];
    assert.deepEqual(user, { id: chosen.id, role: "admin" });
    assert.equal((await database.pool.query("SELECT owner_id FROM shops WHERE id=$1", ["promotion-owned-shop"])).rows[0].owner_id, chosen.id);
    assert.equal((await database.prisma.workspace.findUniqueOrThrow({ where: { ownerId: chosen.id } })).id, workspace.id);
    assert.equal((await database.pool.query('SELECT count(*)::int AS count FROM session WHERE "userId"=$1', [chosen.id])).rows[0].count, 0);
    assert.equal((await database.pool.query("SELECT count(*)::int AS count FROM admin_role_audit WHERE user_id=$1", [chosen.id])).rows[0].count, 1);
  });

  it("re-deploys committed Prisma migrations without replacing identities or admin assignments", async () => {
    const before = (await database.pool.query('SELECT id,role FROM "user" ORDER BY id')).rows;
    await database.migrate();
    assert.deepEqual((await database.pool.query('SELECT id,role FROM "user" ORDER BY id')).rows, before);
    const committedMigrations = (await readdir(new URL("../prisma/migrations/", import.meta.url), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
    const appliedMigrations = (await database.pool.query('SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name'))
      .rows.map((row: { migration_name: string }) => row.migration_name);
    assert.deepEqual(appliedMigrations, committedMigrations);
  });

  it("trusts only the explicitly configured Railway edge IP header", async () => {
    const trusted = createDoodleFleetAuth({
      database: database.prisma,
      baseURL,
      secret,
      sendEmail: async (message) => { emails.push(message); },
      trustRailwayProxy: true,
    });
    const loginWithSpoofedForwarding = (instance: DoodleFleetAuth) => instance.handler(new Request(`${baseURL}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        origin: baseURL,
        "content-type": "application/json",
        "x-real-ip": "203.0.113.20",
        "x-forwarded-for": "198.51.100.123, 192.0.2.42",
      },
      body: JSON.stringify({ email, password: newPassword }),
    }));
    const untrustedLogin = await loginWithSpoofedForwarding(auth);
    assert.equal(untrustedLogin.status, 200);
    const untrustedSession = await (await request("/get-session", undefined, cookies(untrustedLogin))).json();
    assert.ok(!untrustedSession.session.ipAddress || untrustedSession.session.ipAddress === "127.0.0.1");

    const trustedLogin = await loginWithSpoofedForwarding(trusted);
    assert.equal(trustedLogin.status, 200);
    const trustedSession = await (await request("/get-session", undefined, cookies(trustedLogin), trusted)).json();
    assert.equal(trustedSession.session.ipAddress, "203.0.113.20");
    assert.notEqual(trustedSession.session.ipAddress, "198.51.100.123");
  });
});
