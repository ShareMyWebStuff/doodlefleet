import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { register } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import type { WorkspaceActor } from "../lib/workspaces/access";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createServiceDeskService } from "../lib/service-desk/service";
import { setIntakePermission } from "../scripts/intake-access.mjs";
import { createTestDatabase } from "./helpers/database";

register(new URL("./helpers/next-server-loader.mjs", import.meta.url));
const baseURL = "http://localhost:3000";
type Identity = WorkspaceActor & { email: string; cookie: string };
type Detail = Awaited<ReturnType<ReturnType<typeof createServiceDeskService>["get"]>>;
const denied = (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 403);
const conflict = (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 409);
const unavailableToken = (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && [404, 409].includes(Number(error.status)));

test("PP-007 service intake preserves enquiries and explicitly links an accepted engagement to its verified merchant", async (t) => {
  const database = await createTestDatabase();
  const savedEnvironment = Object.fromEntries(["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"].map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => {
    await getDatabase().$disconnect();
    await database.close();
    for (const [key, value] of Object.entries(savedEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const authEmails: AuthEmail[] = [];
  const invitationEmails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, sendEmail: async (email) => { authEmails.push(email); } });
  const service = createServiceDeskService({ database: database.prisma, baseURL, sendEmail: async (email) => { invitationEmails.push(email); } });
  async function identity(name: string, callbackURL = "/dashboard"): Promise<Identity> {
    const email = `${name}@example.test`;
    const signup = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, {
      method: "POST", headers: { origin: baseURL, "content-type": "application/json" },
      body: JSON.stringify({ name, email, password: "Workspace1234!", callbackURL }),
    }));
    assert.equal(signup.status, 200);
    const { user } = await signup.json();
    const link = authEmails.findLast((email) => email.to === `${name}@example.test`)?.text.match(/https?:\/\/\S+/)?.[0];
    assert.ok(link, "Verification emails must be captured locally.");
    const verified = await auth.handler(new Request(link, { headers: { origin: baseURL } }));
    assert.equal(verified.status, 302);
    assert.equal(new URL(verified.headers.get("location")!, baseURL).pathname, new URL(callbackURL, baseURL).pathname);
    const cookie = verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    assert.ok(cookie.includes("session_token="));
    return { id: user.id, email, role: "seller", emailVerified: true, cookie };
  }
  const staff = await identity("intake-staff");
  const assignedStaff = await identity("intake-assigned-staff");
  const sellerMember = await identity("intake-workspace-member");
  const admin = await identity("intake-platform-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
  await setIntakePermission(database.prisma, { userId: staff.id, email: staff.email, action: "grant" });
  await setIntakePermission(database.prisma, { userId: assignedStaff.id, email: assignedStaff.email, action: "grant" });
  const staffWorkspace = await resolvePersonalWorkspace(database.prisma, staff);
  const memberWorkspace = await resolvePersonalWorkspace(database.prisma, sellerMember);
  await database.prisma.workspaceMembership.create({ data: { workspaceId: staffWorkspace.id, userId: sellerMember.id, role: "operator" } });
  const publicRoute = await import("../app/api/enquiries/route");
  const queueRoute = await import("../app/api/service/enquiries/route");
  const detailRoute = await import("../app/api/service/enquiries/[id]/route");
  const acceptRoute = await import("../app/api/service-invitations/accept/route");
  const homeRoute = await import("../app/api/workspaces/[workspaceId]/home/route");
  const draftRoute = await import("../app/api/workspaces/[workspaceId]/listings/route");
  const taskRoute = await import("../app/api/workspaces/[workspaceId]/tasks/route");
  const merchantEmail = "intake-new-merchant@example.test";
  let enquiryId: string;
  let originalEnquiry: Awaited<ReturnType<typeof database.prisma.shopEnquiry.findUniqueOrThrow>>;
  let convertedId: string;
  let merchant: Identity;
  let merchantWorkspaceId: string;
  let invitationToken: string;

  function request(method: string, actor?: Identity, body?: unknown, path = "/api/service/enquiries", origin = baseURL) {
    return new Request(`${baseURL}${path}`, { method, headers: { origin, ...(actor ? { cookie: actor.cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  }
  async function submit(email: string, name = "New service merchant") {
    const response = await publicRoute.POST(request("POST", undefined, {
      name, email, stage: "starting", shopUrl: "https://example.test/merchant-shop", supportArea: "launch",
      message: "I would like help preparing a nursery art print range and launching my first shop.", website: "",
      status: "accepted", assigneeId: staff.id, role: "admin",
    }, "/api/enquiries"));
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { success: true });
    return database.prisma.shopEnquiry.findFirstOrThrow({ where: { email: email.trim().toLowerCase() }, orderBy: { createdAt: "desc" } });
  }
  function inviteToken(email: string) {
    const emailMessage = invitationEmails.findLast((message) => message.to.toLowerCase() === email.toLowerCase());
    const link = emailMessage?.text.match(/https?:\/\/\S+/)?.[0];
    assert.ok(link, "Service invitation must be captured locally.");
    const url = new URL(link);
    const token = url.pathname.split("/").at(-1);
    assert.ok(token && /^[a-f0-9]{64}$/.test(token));
    return token;
  }
  type Mutation = "assign" | "startQualification" | "addNote" | "prepareProposal" | "sendProposal" | "recordAcceptance" | "close";
  async function mutate(method: Mutation, id: string, input: Record<string, unknown> = {}, actor = assignedStaff): Promise<Detail> {
    const before = await service.get(actor, id);
    await service[method](actor, id, { version: before.version, ...input });
    return service.get(actor, id);
  }
  async function acceptedEnquiry(email: string) {
    const enquiry = await submit(email);
    await mutate("assign", enquiry.id, { assigneeId: assignedStaff.id }, staff);
    await mutate("startQualification", enquiry.id);
    await mutate("addNote", enquiry.id, { body: "Qualified for launch support; proposal scope agreed for review." });
    await mutate("prepareProposal", enquiry.id, { summary: "Launch support for the nursery art print range.", merchantOwnerName: "Named service merchant", merchantOwnerEmail: email });
    await mutate("sendProposal", enquiry.id);
    return mutate("recordAcceptance", enquiry.id, { evidence: "Merchant confirmed acceptance in the recorded proposal conversation." });
  }
  async function seededMerchant(name: string, verified = true): Promise<WorkspaceActor & { email: string }> {
    const actor = { id: name, email: `${name}@example.test`, role: "seller", emailVerified: verified };
    await database.prisma.user.create({ data: { ...actor, name } });
    return actor;
  }

  await t.test("real public submission enters the private New queue while preserving original answers", async () => {
    originalEnquiry = await submit(merchantEmail.toUpperCase(), "Named nursery merchant"); enquiryId = originalEnquiry.id;
    const response = await queueRoute.GET(request("GET", staff)); assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    const queue = await response.json();
    assert.equal(queue.total, 1); assert.equal(queue.pageSize, 25);
    assert.ok(queue.records.some((entry: { id: string }) => entry.id === enquiryId));
    const detail = await service.get(staff, enquiryId);
    assert.equal(detail.status, "new"); assert.equal(detail.assignee, null);
    assert.equal(detail.message, originalEnquiry.message); assert.equal(detail.email, merchantEmail);
    assert.equal(detail.proposal, null); assert.equal(detail.engagement, null);
    assert.equal(await database.prisma.serviceEngagement.count(), 0);
    assert.equal(await database.prisma.intakeGrant.count({ where: { active: true } }), 2);
    assert.equal((await database.prisma.user.findUniqueOrThrow({ where: { id: staff.id } })).role, "seller");
  });

  await t.test("intake permission is separate from platform roles and workspace membership on real requests", async () => {
    for (const actor of [sellerMember, admin]) {
      assert.equal((await queueRoute.GET(request("GET", actor))).status, 403);
      assert.equal((await detailRoute.GET(request("GET", actor), { params: Promise.resolve({ id: enquiryId }) })).status, 403);
      assert.equal((await detailRoute.PATCH(request("PATCH", actor, { action: "note", version: 1, body: "Denied note" }), { params: Promise.resolve({ id: enquiryId }) })).status, 403);
    }
    assert.equal((await queueRoute.GET(request("GET"))).status, 401);
    assert.equal((await detailRoute.PATCH(request("PATCH", staff, { action: "note", version: 1, body: "CSRF" }, "/api/service/enquiries", "https://untrusted.example.test"), { params: Promise.resolve({ id: enquiryId }) })).status, 403);
    assert.deepEqual((await service.assignees(staff)).map((entry) => entry.id).sort(), [staff.id, assignedStaff.id].sort());
    assert.equal((await homeRoute.GET(request("GET", assignedStaff), { params: Promise.resolve({ workspaceId: memberWorkspace.id }) })).status, 403);
  });

  await t.test("assigned staff qualify, keep notes, prepare and send a named proposal, and record acceptance evidence", async () => {
    const before = await service.get(staff, enquiryId);
    const assigned = await detailRoute.PATCH(request("PATCH", staff, { action: "assign", version: before.version, assigneeId: assignedStaff.id }), { params: Promise.resolve({ id: enquiryId }) });
    assert.equal(assigned.status, 200);
    let detail = await service.get(assignedStaff, enquiryId); assert.equal(detail.assignee?.id, assignedStaff.id);
    await assert.rejects(service.addNote(assignedStaff, enquiryId, { version: before.version, body: "Stale note form." }), conflict);
    detail = await mutate("startQualification", enquiryId); assert.equal(detail.status, "in_qualification");
    detail = await mutate("addNote", enquiryId, { body: "PRIVATE qualification note: merchant wants a nursery art print launch." });
    assert.ok(detail.notes.some((note) => note.actorId === assignedStaff.id && note.body.includes("PRIVATE qualification note")));
    await assert.rejects(service.convert(assignedStaff, enquiryId), conflict);
    detail = await mutate("prepareProposal", enquiryId, { summary: "Prepare the nursery print range, listing drafts and launch handoff.", merchantOwnerName: "Named nursery merchant", merchantOwnerEmail: merchantEmail });
    assert.equal(detail.proposal?.merchantOwnerEmail, merchantEmail);
    assert.equal(detail.proposal?.summary, "Prepare the nursery print range, listing drafts and launch handoff.");
    detail = await mutate("sendProposal", enquiryId); assert.equal(detail.status, "proposal_sent"); assert.ok(detail.proposal?.sentAt);
    await assert.rejects(service.recordAcceptance(assignedStaff, enquiryId, { version: detail.version, evidence: " " }));
    detail = await mutate("recordAcceptance", enquiryId, { evidence: "Accepted by the named merchant in the recorded email conversation." });
    assert.equal(detail.status, "accepted"); assert.equal(detail.acceptance?.actorId, assignedStaff.id);
    assert.equal(detail.acceptance?.evidence, "Accepted by the named merchant in the recorded email conversation.");
    assert.equal(detail.engagement, null);
    assert.deepEqual(await database.prisma.shopEnquiry.findUniqueOrThrow({ where: { id: enquiryId } }), originalEnquiry);
  });

  await t.test("concurrent conversion creates one engagement and hashed invitation without granting workspace access", async () => {
    const workspaceCount = await database.prisma.workspace.count();
    const membershipCount = await database.prisma.workspaceMembership.count();
    const results = await Promise.all(Array.from({ length: 6 }, () => service.convert(assignedStaff, enquiryId)));
    assert.equal(new Set(results.map((result) => result.engagementId)).size, 1); convertedId = results[0].engagementId;
    assert.equal(await database.prisma.serviceEngagement.count({ where: { enquiryId } }), 1);
    assert.equal(await database.prisma.serviceInvitation.count({ where: { engagementId: convertedId } }), 1);
    assert.equal(invitationEmails.filter((email) => email.to === merchantEmail).length, 1);
    invitationToken = inviteToken(merchantEmail);
    const persisted = await database.prisma.serviceInvitation.findUniqueOrThrow({ where: { engagementId: convertedId } });
    assert.equal(persisted.tokenHash, createHash("sha256").update(invitationToken).digest("hex"));
    assert.ok(!JSON.stringify(persisted).includes(invitationToken));
    assert.equal(await database.prisma.workspace.count(), workspaceCount);
    assert.equal(await database.prisma.workspaceMembership.count(), membershipCount);
    assert.equal((await service.get(assignedStaff, enquiryId)).engagement?.workspaceId, null);
    assert.ok(!JSON.stringify(await service.get(staff, enquiryId)).includes("tokenHash"));
    const publicPreview = await service.previewInvitation(invitationToken);
    assert.equal(publicPreview?.status, "pending");
    assert.equal(publicPreview?.email, merchantEmail);
    assert.ok(!JSON.stringify(publicPreview).includes("PRIVATE qualification note"));
    assert.ok(!JSON.stringify(publicPreview).includes("tokenHash"));
    assert.equal(await database.prisma.user.count({ where: { email: merchantEmail } }), 0);
  });

  await t.test("new merchant signs up and verifies before explicitly redeeming the invite into their own workspace", async () => {
    merchant = await identity("intake-new-merchant", `/service-invitations/${invitationToken}`);
    assert.equal(await database.prisma.workspace.count({ where: { ownerId: merchant.id } }), 0);
    assert.equal(await service.merchantWorkspace(merchant), null);
    assert.equal((await service.previewInvitation(invitationToken))?.email, merchantEmail);
    assert.equal(await database.prisma.workspace.count({ where: { ownerId: merchant.id } }), 0, "Opening the invitation must not provision a workspace.");
    // An unrelated delegated grant still cannot substitute for merchant ownership.
    await database.prisma.workspaceMembership.create({ data: { workspaceId: staffWorkspace.id, userId: merchant.id, role: "operator" } });
    await assert.rejects(service.acceptInvitation(staff, invitationToken, { workspaceId: staffWorkspace.id }), denied);
    await assert.rejects(service.acceptInvitation(merchant, invitationToken, { workspaceId: staffWorkspace.id }), denied);
    const membershipCount = await database.prisma.workspaceMembership.count();
    const response = await acceptRoute.POST(request("POST", merchant, { token: invitationToken, workspaceId: null }, "/api/service-invitations/accept"));
    assert.equal(response.status, 200);
    const accepted = await response.json(); merchantWorkspaceId = accepted.workspaceId;
    assert.equal(accepted.engagementId, convertedId);
    assert.equal((await database.prisma.workspace.findUniqueOrThrow({ where: { id: merchantWorkspaceId } })).ownerId, merchant.id);
    assert.equal((await service.merchantWorkspace(merchant))?.id, merchantWorkspaceId);
    assert.equal((await service.get(staff, enquiryId)).engagement?.workspaceId, merchantWorkspaceId);
    assert.equal(await database.prisma.workspaceMembership.count(), membershipCount);
    assert.equal((await service.previewInvitation(invitationToken))?.status, "accepted");
    await assert.rejects(service.acceptInvitation(merchant, invitationToken, { workspaceId: merchantWorkspaceId }), unavailableToken);
    assert.deepEqual(await database.prisma.shopEnquiry.findUniqueOrThrow({ where: { id: enquiryId } }), originalEnquiry);
  });

  await t.test("intake staff get no merchant workspace grant, while merchant sessions remain outside the private desk", async () => {
    for (const actor of [staff, assignedStaff, admin]) {
      assert.equal((await homeRoute.GET(request("GET", actor), { params: Promise.resolve({ workspaceId: merchantWorkspaceId }) })).status, 403);
      assert.equal((await draftRoute.GET(request("GET", actor), { params: Promise.resolve({ workspaceId: merchantWorkspaceId }) })).status, 403);
      assert.equal((await taskRoute.GET(request("GET", actor), { params: Promise.resolve({ workspaceId: merchantWorkspaceId }) })).status, 403);
    }
    assert.equal((await homeRoute.GET(request("GET", merchant), { params: Promise.resolve({ workspaceId: merchantWorkspaceId }) })).status, 200);
    assert.equal((await queueRoute.GET(request("GET", merchant))).status, 403);
    assert.equal((await detailRoute.GET(request("GET", merchant), { params: Promise.resolve({ id: enquiryId }) })).status, 403);
    const draft = await createDraftRepository(database.prisma).create(merchant, merchantWorkspaceId, { title: "Merchant-owned nursery listing" });
    assert.equal((await database.prisma.listing.findUniqueOrThrow({ where: { id: draft.id } })).ownerId, merchant.id);
  });

  await t.test("closing an enquiry records a reason without creating an engagement or changing the original lead", async () => {
    const enquiry = await submit("closed-service-lead@example.test");
    const before = await service.get(staff, enquiry.id);
    await assert.rejects(service.close(staff, enquiry.id, { version: before.version, reason: " " }));
    const closed = await mutate("close", enquiry.id, { reason: "The merchant chose not to proceed after the initial conversation." }, staff);
    assert.equal(closed.status, "closed"); assert.equal(closed.closedReason, "The merchant chose not to proceed after the initial conversation.");
    assert.equal(closed.engagement, null);
    await assert.rejects(service.convert(staff, enquiry.id), conflict);
    assert.equal(await database.prisma.serviceEngagement.count({ where: { enquiryId: enquiry.id } }), 0);
    assert.deepEqual(await database.prisma.shopEnquiry.findUniqueOrThrow({ where: { id: enquiry.id } }), enquiry);
  });

  await t.test("failed invitation delivery leaves a clear retry, and resending replaces only the invitation token", async () => {
    const accepted = await acceptedEnquiry(sellerMember.email);
    const failed = createServiceDeskService({ database: database.prisma, baseURL, sendEmail: async (email) => { invitationEmails.push(email); throw new Error("Simulated mail delivery failure"); } });
    const first = await failed.convert(assignedStaff, accepted.id);
    assert.equal(first.deliveryFailed, true); assert.equal(first.deliveryStatus, "failed");
    const oldToken = inviteToken(sellerMember.email);
    const staffView = await service.get(staff, accepted.id); assert.equal(staffView.engagement?.invitation?.deliveryStatus, "failed");
    const retry = await service.resendInvitation(assignedStaff, accepted.id);
    assert.equal(retry.engagementId, first.engagementId); assert.equal(retry.deliveryFailed, false);
    const replacement = inviteToken(sellerMember.email); assert.ok(replacement !== oldToken, "Resending must replace the previous link.");
    assert.equal(await service.previewInvitation(oldToken), null);
    await assert.rejects(service.acceptInvitation(sellerMember, oldToken, { workspaceId: memberWorkspace.id }), unavailableToken);
    const linked = await service.acceptInvitation(sellerMember, replacement, { workspaceId: memberWorkspace.id });
    assert.equal(linked.workspaceId, memberWorkspace.id);
    assert.equal(await database.prisma.workspace.count({ where: { ownerId: sellerMember.id } }), 1);
    assert.equal(await database.prisma.serviceEngagement.count({ where: { enquiryId: accepted.id } }), 1);
  });

  await t.test("an older failed delivery cannot overwrite the latest replacement invitation or its sent status", async () => {
    const actor = await seededMerchant("service-delivery-race");
    const accepted = await acceptedEnquiry(actor.email);
    const converted = await service.convert(assignedStaff, accepted.id);
    let signalStarted!: () => void;
    const started = new Promise<void>((resolve) => { signalStarted = resolve; });
    let releaseOlder!: () => void;
    const blocked = new Promise<void>((resolve) => { releaseOlder = resolve; });
    const delayedFailure = createServiceDeskService({
      database: database.prisma, baseURL,
      sendEmail: async (email) => {
        invitationEmails.push(email);
        signalStarted();
        await blocked;
        throw new Error("Simulated older delivery failure after replacement.");
      },
    });
    const older = delayedFailure.resendInvitation(assignedStaff, accepted.id);
    let oldToken = "";
    let newToken = "";
    let olderResult: Awaited<typeof older> | undefined;
    try {
      await Promise.race([started, older.then(() => { throw new Error("The controlled older delivery did not reach the mail boundary."); })]);
      oldToken = inviteToken(actor.email);
      const latest = await service.resendInvitation(assignedStaff, accepted.id);
      assert.equal(latest.deliveryStatus, "sent");
      assert.equal(latest.deliveryFailed, false);
      newToken = inviteToken(actor.email);
      assert.ok(newToken !== oldToken, "The newer resend must replace the in-flight link.");
    } finally {
      releaseOlder();
      olderResult = await older;
    }
    assert.ok(olderResult);
    assert.equal(olderResult.deliveryStatus, "sent");
    assert.equal(olderResult.deliveryFailed, false);
    const persisted = await database.prisma.serviceInvitation.findUniqueOrThrow({ where: { engagementId: converted.engagementId } });
    assert.equal(persisted.tokenHash, createHash("sha256").update(newToken).digest("hex"));
    assert.equal(persisted.deliveryStatus, "sent");
    assert.equal((await service.get(staff, accepted.id)).engagement?.invitation?.deliveryStatus, "sent");
    assert.equal(await service.previewInvitation(oldToken), null);
    assert.equal((await service.previewInvitation(newToken))?.status, "pending");
    await assert.rejects(service.acceptInvitation(actor, oldToken, { workspaceId: null }), unavailableToken);
    const linked = await service.acceptInvitation(actor, newToken, { workspaceId: null });
    assert.equal(linked.engagementId, converted.engagementId);
    assert.equal((await database.prisma.workspace.findUniqueOrThrow({ where: { id: linked.workspaceId } })).ownerId, actor.id);
  });

  await t.test("wrong-email, unverified, admin, expired and cancelled invite claims cannot link a workspace", async () => {
    const unverified = await seededMerchant("service-unverified", false);
    const unverifiedLead = await acceptedEnquiry(unverified.email); await service.convert(assignedStaff, unverifiedLead.id);
    const unverifiedToken = inviteToken(unverified.email);
    await assert.rejects(service.acceptInvitation(unverified, unverifiedToken, { workspaceId: null }), denied);
    await assert.rejects(service.acceptInvitation({ ...unverified, emailVerified: true }, unverifiedToken, { workspaceId: null }), denied);
    await assert.rejects(service.acceptInvitation(merchant, unverifiedToken, { workspaceId: merchantWorkspaceId }), denied);
    const adminLead = await acceptedEnquiry(admin.email); await service.convert(assignedStaff, adminLead.id);
    await assert.rejects(service.acceptInvitation({ ...admin, role: "seller" }, inviteToken(admin.email), { workspaceId: null }), denied);
    const expiredActor = await seededMerchant("service-expired"); const expiredLead = await acceptedEnquiry(expiredActor.email); const expired = await service.convert(assignedStaff, expiredLead.id); const expiredToken = inviteToken(expiredActor.email);
    await database.prisma.serviceInvitation.update({ where: { engagementId: expired.engagementId }, data: { expiresAt: new Date(Date.now() - 1_000) } });
    assert.equal((await service.previewInvitation(expiredToken))?.status, "expired");
    await assert.rejects(service.acceptInvitation(expiredActor, expiredToken, { workspaceId: null }), unavailableToken);
    const cancelledActor = await seededMerchant("service-cancelled"); const cancelledLead = await acceptedEnquiry(cancelledActor.email); const cancelled = await service.convert(assignedStaff, cancelledLead.id); const cancelledToken = inviteToken(cancelledActor.email);
    await database.prisma.serviceInvitation.update({ where: { engagementId: cancelled.engagementId }, data: { cancelledAt: new Date() } });
    await assert.rejects(service.acceptInvitation(cancelledActor, cancelledToken, { workspaceId: null }), unavailableToken);
    assert.equal(await database.prisma.workspace.count({ where: { ownerId: { in: [unverified.id, admin.id, expiredActor.id, cancelledActor.id] } } }), 0);
    assert.equal((await acceptRoute.POST(request("POST", merchant, { token: invitationToken, workspaceId: merchantWorkspaceId }, "/api/service-invitations/accept", "https://untrusted.example.test"))).status, 403);
  });

  await t.test("concurrent merchant acceptance has one winner and retains the original accepted evidence", async () => {
    const actor = await seededMerchant("service-concurrent-merchant"); const accepted = await acceptedEnquiry(actor.email); await service.convert(assignedStaff, accepted.id); const token = inviteToken(actor.email);
    const before = await service.get(staff, accepted.id);
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => service.acceptInvitation(actor, token, { workspaceId: null })));
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    for (const result of results) if (result.status === "rejected") assert.ok(unavailableToken(result.reason));
    const after = await service.get(staff, accepted.id);
    assert.ok(after.engagement?.workspaceId);
    assert.equal(await database.prisma.workspace.count({ where: { ownerId: actor.id } }), 1);
    assert.equal(await database.prisma.serviceEngagement.count({ where: { enquiryId: accepted.id } }), 1);
    assert.deepEqual(after.acceptance, before.acceptance);
    const unchanged = await service.get(staff, accepted.id);
    await assert.rejects(service.acceptInvitation(actor, token, { workspaceId: after.engagement.workspaceId }), unavailableToken);
    assert.deepEqual(await service.get(staff, accepted.id), unchanged);
    const racingActor = await seededMerchant("service-provisioning-race");
    const racingLead = await acceptedEnquiry(racingActor.email);
    await service.convert(assignedStaff, racingLead.id);
    assert.equal(await database.prisma.workspace.count({ where: { ownerId: racingActor.id } }), 0);
    // PP-002 can provision the personal workspace while explicit redemption
    // does the same. Both paths must finish and agree on one owner record.
    const [redemption, provisioned] = await Promise.all([
      service.acceptInvitation(racingActor, inviteToken(racingActor.email), { workspaceId: null }),
      resolvePersonalWorkspace(database.prisma, racingActor),
    ]);
    assert.equal(redemption.workspaceId, provisioned.id);
    assert.equal(provisioned.ownerId, racingActor.id);
    assert.equal(await database.prisma.workspace.count({ where: { ownerId: racingActor.id } }), 1);
  });

  await t.test("revoking intake permission takes effect on the next request with the same signed-in cookie", async () => {
    assert.equal((await queueRoute.GET(request("GET", staff))).status, 200);
    await setIntakePermission(database.prisma, { userId: staff.id, email: staff.email, action: "revoke" });
    assert.equal((await queueRoute.GET(request("GET", staff))).status, 403);
    assert.equal((await detailRoute.GET(request("GET", staff), { params: Promise.resolve({ id: enquiryId }) })).status, 403);
    await assert.rejects(service.get(staff, enquiryId), denied);
    assert.equal((await queueRoute.GET(request("GET", assignedStaff))).status, 200);
    assert.equal((await database.prisma.user.findUniqueOrThrow({ where: { id: staff.id } })).role, "seller");
    assert.equal((await database.prisma.intakeGrant.findUniqueOrThrow({ where: { userId: staff.id } })).active, false);
    assert.equal((await homeRoute.GET(request("GET", staff), { params: Promise.resolve({ workspaceId: staffWorkspace.id }) })).status, 200);
  });
});

test("PP-007 migrates legacy enquiries unchanged and matches the declared Prisma schema", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261201210000_workspace_launch_milestones" });
  t.after(() => database.close());
  const id = "f9000000-0000-4000-8000-000000000001";
  await database.pool.query("INSERT INTO shop_enquiries (id,name,email,stage,shop_url,message,support_area,created_at) VALUES ($1,'Legacy merchant','legacy-intake@example.test','existing','https://example.test/legacy-shop','Original enquiry text retained verbatim.','manage','2026-01-02T03:04:05.123456Z')", [id]);
  const before = (await database.pool.query("SELECT id,name,email,stage,shop_url,message,support_area,created_at::text FROM shop_enquiries")).rows;
  await database.migrate();
  assert.deepEqual((await database.pool.query("SELECT id,name,email,stage,shop_url,message,support_area,created_at::text FROM shop_enquiries")).rows, before);
  await database.prisma.user.create({ data: { id: "legacy-intake-staff", name: "Legacy intake staff", email: "legacy-intake-staff@example.test", role: "seller", emailVerified: true } });
  await setIntakePermission(database.prisma, { userId: "legacy-intake-staff", email: "legacy-intake-staff@example.test", action: "grant" });
  const service = createServiceDeskService({ database: database.prisma, baseURL, sendEmail: async () => { throw new Error("Migration fixture must not send email."); } });
  const actor = { id: "legacy-intake-staff", role: "seller", emailVerified: true };
  const record = await service.get(actor, id); assert.equal(record.status, "new"); assert.equal(record.message, "Original enquiry text retained verbatim."); assert.equal(record.engagement, null);
  assert.equal((await service.list(actor)).total, 1); assert.equal((await service.list(actor)).total, 1);
  assert.equal(await database.prisma.shopEnquiry.count(), 1);
  assert.equal(await database.prisma.enquiryWorkflow.count(), 0, "Legacy New views should not invent workflow history on read.");
  await service.startQualification(actor, id, { version: record.version });
  assert.equal(await database.prisma.enquiryWorkflow.count(), 1);
  assert.equal((await service.get(actor, id)).status, "in_qualification");
  assert.deepEqual((await database.pool.query("SELECT id,name,email,stage,shop_url,message,support_area,created_at::text FROM shop_enquiries")).rows, before);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
