import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { register } from "node:module";
import test from "node:test";

import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import { createResourceRepository } from "../lib/data/resources";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { getWorkspaceAccess, listAccessibleWorkspaces, WorkspaceAccessError, type WorkspaceActor } from "../lib/workspaces/access";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createInvitationService } from "../lib/workspaces/invitations";
import { createTestDatabase } from "./helpers/database";

register(new URL("./helpers/next-server-loader.mjs", import.meta.url));

const baseURL = "http://localhost:3000";
type Identity = WorkspaceActor & { email: string; cookie: string };
const denied = (error: unknown) => error instanceof WorkspaceAccessError && [403, 404].includes(error.status);
const unusable = (error: unknown) => error instanceof WorkspaceAccessError && [404, 409].includes(error.status);

test("PP-003 invitations, scoped draft access and revocation use disposable PostgreSQL and captured email", async (t) => {
  const database = await createTestDatabase();
  const savedEnvironment = Object.fromEntries(
    ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"].map((key) => [key, process.env[key]]),
  );
  const secret = randomBytes(48).toString("hex");
  Object.assign(process.env, {
    DATABASE_URL: database.connectionString,
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: baseURL,
    AUTH_TRUST_RAILWAY_PROXY: "false",
  });
  t.after(async () => {
    await getDatabase().$disconnect();
    await database.close();
    for (const [key, value] of Object.entries(savedEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const verificationEmails: AuthEmail[] = [];
  const invitationEmails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({
    database: database.prisma, baseURL, secret,
    sendEmail: async (message) => { verificationEmails.push(message); },
  });
  const invitations = createInvitationService({
    database: database.prisma, baseURL,
    sendEmail: async (message) => { invitationEmails.push(message); },
  });
  const drafts = createDraftRepository(database.prisma);
  const personal = createResourceRepository(database.prisma);

  function emailLink(email: string) {
    const link = invitationEmails.findLast((message) => message.to.toLowerCase() === email.toLowerCase())?.text.match(/https?:\/\/\S+/)?.[0];
    assert.ok(link, "Invitation email must be captured locally, never sent externally.");
    return new URL(link);
  }
  function tokenFor(email: string) {
    const link = emailLink(email);
    const token = link.searchParams.get("token") ?? link.pathname.split("/").filter(Boolean).at(-1);
    assert.ok(token);
    return token;
  }
  async function verifiedIdentity(name: string, callbackURL = "/dashboard"): Promise<Identity> {
    const email = `${name}@example.test`;
    const signup = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, {
      method: "POST", headers: { origin: baseURL, "content-type": "application/json" },
      body: JSON.stringify({ name, email, password: "Workspace1234!", callbackURL }),
    }));
    assert.equal(signup.status, 200);
    const { user } = await signup.json();
    const link = verificationEmails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/)?.[0];
    assert.ok(link);
    const verification = await auth.handler(new Request(link, { headers: { origin: baseURL } }));
    assert.equal(verification.status, 302);
    assert.equal(new URL(verification.headers.get("location")!, baseURL).pathname, new URL(callbackURL, baseURL).pathname);
    const cookie = verification.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    assert.ok(cookie.includes("session_token="));
    return { id: user.id, email, role: "seller", emailVerified: true, cookie };
  }
  async function seededActor(name: string, emailVerified = true): Promise<WorkspaceActor & { email: string }> {
    const actor = { id: name, email: `${name}@example.test`, role: "seller", emailVerified };
    await database.prisma.user.create({ data: { ...actor, name } });
    return actor;
  }

  const owner = await verifiedIdentity("scoped-owner");
  const operator = await verifiedIdentity("scoped-operator");
  const otherSeller = await verifiedIdentity("scoped-unrelated-seller");
  const admin = await verifiedIdentity("scoped-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } });
  admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner);
  const otherWorkspace = await resolvePersonalWorkspace(database.prisma, otherSeller);
  const operatorWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  let reviewer: Identity;
  let sharedDraftId: string;
  let originalOperatorToken: string;

  const collection = await import("../app/api/workspaces/[workspaceId]/listings/route");
  const detail = await import("../app/api/workspaces/[workspaceId]/listings/[id]/route");
  const people = await import("../app/api/workspaces/[workspaceId]/people/route");
  const person = await import("../app/api/workspaces/[workspaceId]/people/[id]/route");
  const acceptance = await import("../app/api/workspace-invitations/accept/route");
  const sellerCollection = await import("../app/api/seller/[resource]/route");

  function request(path: string, method: string, identity?: Identity, body?: unknown, origin = baseURL) {
    return new Request(`${baseURL}${path}`, {
      method,
      headers: { origin, ...(identity ? { cookie: identity.cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }
  async function draftRequest(method: "GET" | "POST" | "PATCH", identity?: Identity, id?: string, body?: unknown, origin = baseURL, workspaceId = workspace.id) {
    const response = id
      ? await detail[method as "GET" | "PATCH"](request(`/api/workspaces/${workspaceId}/listings/${id}`, method, identity, body, origin), { params: Promise.resolve({ workspaceId, id }) })
      : await collection[method as "GET" | "POST"](request(`/api/workspaces/${workspaceId}/listings`, method, identity, body, origin), { params: Promise.resolve({ workspaceId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  }

  await t.test("owner invites by intended email without creating access; only a hash is stored", async () => {
    const result = await invitations.invite(owner, workspace.id, operator.email.toUpperCase(), "operator");
    assert.equal(result.deliveryFailed, false);
    const token = tokenFor(operator.email);
    originalOperatorToken = token;
    const preview = await invitations.preview(token);
    assert.equal(preview?.workspaceId, workspace.id);
    assert.equal(preview?.email, operator.email);
    assert.equal(preview?.role, "operator");
    assert.equal(preview?.status, "pending");
    const persisted = await database.prisma.workspaceInvitation.findUniqueOrThrow({ where: { id: result.invitationId } });
    assert.equal(persisted.tokenHash, createHash("sha256").update(token).digest("hex"));
    assert.ok(!JSON.stringify(persisted).includes(token));
    assert.equal(await database.prisma.workspaceMembership.count({ where: { workspaceId: workspace.id, userId: operator.id } }), 0);
    await assert.rejects(getWorkspaceAccess(database.prisma, operator, workspace.id), denied);
    await assert.rejects(invitations.accept(otherSeller, token), denied);
    assert.equal(await database.prisma.workspaceMembership.count({ where: { workspaceId: workspace.id } }), 0);
    const accepted = await acceptance.POST(request("/api/workspace-invitations/accept", "POST", operator, { token }));
    assert.equal(accepted.status, 200);
    assert.equal((await getWorkspaceAccess(database.prisma, operator, workspace.id)).role, "operator");
    await assert.rejects(invitations.accept(operator, token), unusable);
    assert.equal((await invitations.preview(token))?.status, "accepted");
  });

  await t.test("operator creates a shared draft owned by the workspace and owner sees it after refresh", async () => {
    const response = await draftRequest("POST", operator, undefined, { title: "Client botanical draft" });
    assert.equal(response.status, 201);
    const { record } = await response.json();
    sharedDraftId = record.id;
    assert.equal(record.status, "draft");
    const stored = await database.prisma.listing.findUniqueOrThrow({ where: { id: sharedDraftId } });
    assert.equal(stored.workspaceId, workspace.id);
    assert.equal(stored.ownerId, owner.id);
    const refreshed = await createDraftRepository(database.prisma).list(owner, workspace.id);
    assert.ok(refreshed.some((listing) => listing.id === sharedDraftId));
    assert.ok((await personal.list(owner, "listings")).some((listing) => listing.id === sharedDraftId));
    assert.equal((await draftRequest("PATCH", operator, sharedDraftId, { title: "Edited client draft" })).status, 200);
    for (const input of [
      { title: "Publish", status: "active" }, { title: "Reassign", ownerId: operator.id },
      { title: "Move", workspaceId: operatorWorkspace.id }, { title: "Buy", spend: 1 },
    ]) assert.ok([400, 403].includes((await draftRequest("PATCH", operator, sharedDraftId, input)).status));
    const published = await personal.create(owner, "listings", { title: "Owner published listing", status: "active" });
    assert.equal((await draftRequest("GET", operator, published.id)).status, 404);
    assert.equal((await draftRequest("PATCH", operator, published.id, { title: "Hidden published record" })).status, 404);
    assert.ok(!(await drafts.list(operator, workspace.id)).some((listing) => listing.id === published.id));
  });

  await t.test("new Reviewer signs up, verifies and returns to the invitation before explicitly accepting", async () => {
    const email = "scoped-reviewer@example.test";
    await invitations.invite(owner, workspace.id, email, "reviewer");
    const token = tokenFor(email);
    const returnTo = `${emailLink(email).pathname}${emailLink(email).search}`;
    assert.equal(await database.prisma.user.count({ where: { email } }), 0);
    reviewer = await verifiedIdentity("scoped-reviewer", returnTo);
    assert.equal(await database.prisma.workspaceMembership.count({ where: { workspaceId: workspace.id, userId: reviewer.id } }), 0);
    assert.equal((await acceptance.POST(request("/api/workspace-invitations/accept", "POST", reviewer, { token }))).status, 200);
    const read = await draftRequest("GET", reviewer, sharedDraftId);
    assert.equal(read.status, 200);
    assert.equal((await read.json()).record.title, "Edited client draft");
    assert.equal((await draftRequest("POST", reviewer, undefined, { title: "Reviewer cannot create" })).status, 403);
    assert.equal((await draftRequest("PATCH", reviewer, sharedDraftId, { title: "Reviewer cannot edit" })).status, 403);
    await assert.rejects(invitations.invite(reviewer, workspace.id, "unauthorised@example.test", "operator"), denied);
    await assert.rejects(invitations.revoke(operator, workspace.id, reviewer.id), denied);
  });

  await t.test("unverified, expired, cancelled and replaced links cannot create memberships", async () => {
    const unverified = await seededActor("scoped-unverified", false);
    await invitations.invite(owner, workspace.id, unverified.email, "operator");
    const unverifiedToken = tokenFor(unverified.email);
    await assert.rejects(invitations.accept(unverified, unverifiedToken), denied);
    // A caller-supplied verified flag must not bypass the current user's DB state.
    await assert.rejects(invitations.accept({ ...unverified, emailVerified: true }, unverifiedToken), denied);
    const expiredActor = await seededActor("scoped-expired");
    const expired = await invitations.invite(owner, workspace.id, expiredActor.email, "reviewer");
    const expiredToken = tokenFor(expiredActor.email);
    await database.prisma.workspaceInvitation.update({ where: { id: expired.invitationId }, data: { expiresAt: new Date(Date.now() - 1_000) } });
    assert.equal((await invitations.preview(expiredToken))?.status, "expired");
    await assert.rejects(invitations.accept(expiredActor, expiredToken), unusable);
    const cancelledActor = await seededActor("scoped-cancelled");
    const cancelled = await invitations.invite(owner, workspace.id, cancelledActor.email, "operator");
    const cancelledToken = tokenFor(cancelledActor.email);
    await invitations.cancel(owner, workspace.id, cancelled.invitationId);
    await assert.rejects(invitations.accept(cancelledActor, cancelledToken), unusable);
    const replacedActor = await seededActor("scoped-replaced");
    const replaced = await invitations.invite(owner, workspace.id, replacedActor.email, "reviewer");
    const oldToken = tokenFor(replacedActor.email);
    await invitations.resend(owner, workspace.id, replaced.invitationId);
    const newToken = tokenFor(replacedActor.email);
    assert.notEqual(newToken, oldToken);
    await assert.rejects(invitations.accept(replacedActor, oldToken), unusable);
    await invitations.accept(replacedActor, newToken);
    assert.equal(await database.prisma.workspaceMembership.count({ where: { workspaceId: workspace.id, userId: { in: [unverified.id, expiredActor.id, cancelledActor.id] } } }), 0);
  });

  await t.test("concurrent acceptance produces exactly one membership and acceptance audit event", async () => {
    const actor = await seededActor("scoped-concurrent");
    const invitation = await invitations.invite(owner, workspace.id, actor.email, "operator");
    const token = tokenFor(actor.email);
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => invitations.accept(actor, token)));
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    for (const result of results) if (result.status === "rejected") assert.ok(unusable(result.reason));
    assert.equal(await database.prisma.workspaceMembership.count({ where: { workspaceId: workspace.id, userId: actor.id } }), 1);
    assert.equal(await database.prisma.workspaceAccessAudit.count({ where: { workspaceId: workspace.id, invitationId: invitation.invitationId, event: "accepted" } }), 1);
  });

  await t.test("failed delivery remains visible with a resend action that replaces the failed link", async () => {
    const actor = await seededActor("scoped-mail-retry");
    const failedMail = createInvitationService({
      database: database.prisma, baseURL,
      sendEmail: async (message) => { invitationEmails.push(message); throw new Error("Simulated mail provider failure"); },
    });
    const result = await failedMail.invite(owner, workspace.id, actor.email, "operator");
    assert.equal(result.deliveryFailed, true);
    const firstToken = tokenFor(actor.email);
    const ownerView = await invitations.people(owner, workspace.id);
    assert.equal(ownerView.invitations.find((invitation) => invitation.id === result.invitationId)?.deliveryStatus, "failed");
    const retried = await invitations.resend(owner, workspace.id, result.invitationId);
    assert.equal(retried.deliveryFailed, false);
    await assert.rejects(invitations.accept(actor, firstToken), unusable);
    await invitations.accept(actor, tokenFor(actor.email));
  });

  await t.test("unrelated seller and ungranted admin cannot read drafts or people; mutations require same origin", async () => {
    for (const identity of [otherSeller, admin]) {
      assert.ok([403, 404].includes((await draftRequest("GET", identity, sharedDraftId)).status));
      assert.ok([403, 404].includes((await draftRequest("GET", identity)).status));
      const response = await people.GET(request(`/api/workspaces/${workspace.id}/people`, "GET", identity), { params: Promise.resolve({ workspaceId: workspace.id }) });
      assert.ok([403, 404].includes(response.status));
    }
    assert.equal((await draftRequest("GET", undefined, sharedDraftId)).status, 401);
    assert.equal((await draftRequest("POST", operator, undefined, { title: "CSRF" }, "https://untrusted.example.test")).status, 403);
    assert.equal((await draftRequest("PATCH", operator, sharedDraftId, { title: "CSRF" }, "https://untrusted.example.test")).status, 403);
    assert.equal((await acceptance.POST(request("/api/workspace-invitations/accept", "POST", operator, { token: "invalid" }, "https://untrusted.example.test"))).status, 403);
    const management = await people.GET(request(`/api/workspaces/${workspace.id}/people`, "GET", owner), { params: Promise.resolve({ workspaceId: workspace.id }) });
    assert.equal(management.status, 200);
    assert.ok(!JSON.stringify(await management.json()).includes("tokenHash"));
    await assert.rejects(invitations.invite(owner, workspace.id, owner.email, "operator"));
    await assert.rejects(invitations.invite(owner, workspace.id, "bad-role@example.test", "owner" as "operator"));
    await assert.rejects(invitations.revoke(owner, workspace.id, owner.id));
    assert.equal((await getWorkspaceAccess(database.prisma, owner, workspace.id)).role, "owner");
  });

  await t.test("explicit Reviewer grant allows admin draft reads without member management or personal seller access", async () => {
    await invitations.invite(owner, workspace.id, admin.email, "reviewer");
    await invitations.accept(admin, tokenFor(admin.email));
    assert.equal((await draftRequest("GET", admin, sharedDraftId)).status, 200);
    assert.equal((await draftRequest("PATCH", admin, sharedDraftId, { title: "Admin cannot write" })).status, 403);
    await assert.rejects(invitations.people(admin, workspace.id), denied);
    const response = await sellerCollection.GET(request("/api/seller/listings", "GET", admin), { params: Promise.resolve({ resource: "listings" }) });
    assert.equal(response.status, 403);
    await invitations.revoke(owner, workspace.id, admin.id);
  });

  await t.test("revocation blocks an already-open form on its next save and keeps personal and other workspace access", async () => {
    // Read as the signed-in Operator before revocation, retaining the same cookie and payload.
    const openForm = await draftRequest("GET", operator, sharedDraftId);
    assert.equal(openForm.status, 200);
    const before = await database.prisma.listing.findUniqueOrThrow({ where: { id: sharedDraftId } });
    await invitations.invite(otherSeller, otherWorkspace.id, operator.email, "reviewer");
    await invitations.accept(operator, tokenFor(operator.email));
    const beforeRevoke = await listAccessibleWorkspaces(database.prisma, operator);
    assert.ok(beforeRevoke.some((entry) => entry.id === workspace.id));
    const revoked = await person.DELETE(request(`/api/workspaces/${workspace.id}/people/${operator.id}`, "DELETE", owner), { params: Promise.resolve({ workspaceId: workspace.id, id: operator.id }) });
    assert.ok([200, 204].includes(revoked.status));
    const save = await draftRequest("PATCH", operator, sharedDraftId, { title: "Stale open form save" });
    assert.ok([403, 404].includes(save.status));
    const unchanged = await database.prisma.listing.findUniqueOrThrow({ where: { id: sharedDraftId } });
    assert.equal(unchanged.title, before.title);
    assert.equal(unchanged.updatedAt.getTime(), before.updatedAt.getTime());
    assert.ok([403, 404].includes((await draftRequest("GET", operator, sharedDraftId)).status));
    await assert.rejects(getWorkspaceAccess(database.prisma, operator, workspace.id), denied);
    // A consumed invitation cannot restore a grant after the owner revokes it.
    assert.equal((await acceptance.POST(request("/api/workspace-invitations/accept", "POST", operator, { token: originalOperatorToken }))).status, 409);
    assert.equal((await getWorkspaceAccess(database.prisma, operator, otherWorkspace.id)).role, "reviewer");
    const remaining = await listAccessibleWorkspaces(database.prisma, operator);
    assert.ok(!remaining.some((entry) => entry.id === workspace.id));
    assert.ok(remaining.some((entry) => entry.id === operatorWorkspace.id));
    assert.ok(remaining.some((entry) => entry.id === otherWorkspace.id));
    const personalResponse = await sellerCollection.POST(request("/api/seller/listings", "POST", operator, { title: "Still my personal draft", workspaceId: workspace.id }), { params: Promise.resolve({ resource: "listings" }) });
    assert.equal(personalResponse.status, 201);
    const { record } = await personalResponse.json();
    const stored = await database.prisma.listing.findUniqueOrThrow({ where: { id: record.id } });
    assert.equal(stored.workspaceId, operatorWorkspace.id);
    assert.equal(stored.ownerId, operator.id);
    const audit = await database.prisma.workspaceAccessAudit.findMany({ where: { workspaceId: workspace.id } });
    for (const event of ["invited", "accepted", "cancelled", "revoked"]) assert.ok(audit.some((entry) => entry.event === event));
    assert.ok(audit.every((entry) => entry.actorId && entry.createdAt instanceof Date));
    assert.ok(audit.some((entry) => entry.event === "revoked" && entry.actorId === owner.id && entry.targetUserId === operator.id));
  });
});
