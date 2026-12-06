import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { register } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import { createResourceRepository } from "../lib/data/resources";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import type { WorkspaceActor } from "../lib/workspaces/access";
import { createApprovalRepository } from "../lib/workspaces/approvals";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createInvitationService } from "../lib/workspaces/invitations";
import { createTaskRepository } from "../lib/workspaces/tasks";
import { createTestDatabase } from "./helpers/database";

register(new URL("./helpers/next-server-loader.mjs", import.meta.url));
const baseURL = "http://localhost:3000";
type Identity = WorkspaceActor & { email: string; cookie: string };
type Approval = Awaited<ReturnType<ReturnType<typeof createApprovalRepository>["get"]>>;

test("PP-005 title approvals keep immutable versions, explicit decision authority and linked task state", async (t) => {
  const database = await createTestDatabase();
  const savedEnvironment = Object.fromEntries(
    ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"].map((key) => [key, process.env[key]]),
  );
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
  const emails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, sendEmail: async (email) => { emails.push(email); } });
  async function identity(name: string): Promise<Identity> {
    const email = `${name}@example.test`;
    const response = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, {
      method: "POST", headers: { origin: baseURL, "content-type": "application/json" },
      body: JSON.stringify({ name, email, password: "Workspace1234!", callbackURL: "/dashboard" }),
    }));
    assert.equal(response.status, 200);
    const { user } = await response.json();
    const link = emails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/)?.[0];
    assert.ok(link, "Verification emails must be captured locally.");
    const verified = await auth.handler(new Request(link, { headers: { origin: baseURL } }));
    assert.equal(verified.status, 302);
    const cookie = verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    assert.ok(cookie.includes("session_token="));
    return { id: user.id, email, role: "seller", emailVerified: true, cookie };
  }
  const owner = await identity("approval-owner");
  const operator = await identity("approval-operator");
  const reviewer = await identity("approval-reviewer");
  const stranger = await identity("approval-other-seller");
  const admin = await identity("approval-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } });
  admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner);
  const otherWorkspace = await resolvePersonalWorkspace(database.prisma, stranger);
  const operatorWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  await database.prisma.workspaceMembership.createMany({ data: [
    { workspaceId: workspace.id, userId: operator.id, role: "operator" },
    { workspaceId: workspace.id, userId: reviewer.id, role: "reviewer" },
  ] });
  const drafts = createDraftRepository(database.prisma);
  const personal = createResourceRepository(database.prisma);
  const tasks = createTaskRepository(database.prisma);
  const approvals = createApprovalRepository(database.prisma);
  const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async () => { throw new Error("Approval fixtures must not send invitation email."); } });
  const listing = await drafts.create(operator, workspace.id, { title: "T-Rex nursery print" });
  const foreignListing = await drafts.create(stranger, otherWorkspace.id, { title: "Unrelated seller title" });

  const collection = await import("../app/api/workspaces/[workspaceId]/approvals/route");
  const listingApprovals = await import("../app/api/workspaces/[workspaceId]/listings/[id]/approvals/route");
  const detail = await import("../app/api/workspaces/[workspaceId]/approvals/[id]/route");
  const decisions = await import("../app/api/workspaces/[workspaceId]/approvals/[id]/decision/route");
  const approvers = await import("../app/api/workspaces/[workspaceId]/approvals/[id]/approver/route");
  const notifications = await import("../app/api/workspaces/[workspaceId]/notifications/route");
  const scopedListing = await import("../app/api/workspaces/[workspaceId]/listings/[id]/route");
  const sellerListing = await import("../app/api/seller/[resource]/[id]/route");

  function request(method: string, actor?: Identity, body?: unknown, path = `/api/workspaces/${workspace.id}/approvals`, origin = baseURL) {
    return new Request(`${baseURL}${path}`, {
      method, headers: { origin, ...(actor ? { cookie: actor.cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }
  async function send(actor: Identity, listingId: string, input: unknown, workspaceId = workspace.id, origin = baseURL) {
    const response = await listingApprovals.POST(request("POST", actor, input, `/api/workspaces/${workspaceId}/listings/${listingId}/approvals`, origin), { params: Promise.resolve({ workspaceId, id: listingId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  }
  async function get(actor: Identity | undefined, id: string, workspaceId = workspace.id) {
    const response = await detail.GET(request("GET", actor, undefined, `/api/workspaces/${workspaceId}/approvals/${id}`), { params: Promise.resolve({ workspaceId, id }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  }
  async function decide(actor: Identity, id: string, input: unknown, workspaceId = workspace.id, origin = baseURL) {
    const response = await decisions.POST(request("POST", actor, input, `/api/workspaces/${workspaceId}/approvals/${id}/decision`, origin), { params: Promise.resolve({ workspaceId, id }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  }
  async function reassign(actor: Identity, id: string, approverId: string, origin = baseURL) {
    const response = await approvers.PATCH(request("PATCH", actor, { approverId }, `/api/workspaces/${workspace.id}/approvals/${id}/approver`, origin), { params: Promise.resolve({ workspaceId: workspace.id, id }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  }
  async function list(actor: Identity, view = "all", workspaceId = workspace.id) {
    const response = await collection.GET(request("GET", actor, undefined, `/api/workspaces/${workspaceId}/approvals?view=${view}`), { params: Promise.resolve({ workspaceId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  }
  async function titleVersion(id = listing.id) {
    return (await database.prisma.listing.findUniqueOrThrow({ where: { id } })).titleVersion;
  }
  async function patchScoped(actor: Identity, listingId: string, title: string) {
    return scopedListing.PATCH(request("PATCH", actor, { title }, `/api/workspaces/${workspace.id}/listings/${listingId}`), { params: Promise.resolve({ workspaceId: workspace.id, id: listingId }) });
  }
  async function patchPersonal(actor: Identity, listingId: string, input: unknown) {
    return sellerListing.PATCH(request("PATCH", actor, input, `/api/seller/listings/${listingId}`), { params: Promise.resolve({ resource: "listings", id: listingId }) });
  }
  async function requested(actor: Identity, listingId: string, input: unknown) {
    const response = await send(actor, listingId, input);
    assert.ok([200, 201].includes(response.status), "An authorised current-title request should succeed.");
    return (await response.json()).request as Approval;
  }
  let original: Approval;
  let revised: Approval;
  const initialSummary = "Review this nursery title before further work.";

  await t.test("Operator requests owner review with an immutable title snapshot and one linked approval task", async () => {
    const version = await titleVersion();
    original = await requested(operator, listing.id, { titleVersion: version, dueDate: "2026-12-02", changeSummary: initialSummary });
    assert.equal(original.listingId, listing.id);
    assert.equal(original.titleVersion, version);
    assert.equal(original.submittedTitle, "T-Rex nursery print");
    assert.equal(original.approver.id, owner.id);
    assert.equal(original.status, "pending");
    assert.equal(original.changeSummary, initialSummary);
    await assert.rejects(database.prisma.approvalRequest.update({ where: { id: original.id }, data: { workspaceId: otherWorkspace.id } }),
      (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P2003"));
    const operatorOptions = await approvals.options(operator, workspace.id, listing.id);
    assert.deepEqual(operatorOptions.approvers.map((person) => person.id), [owner.id]);
    const ownerOptions = await approvals.options(owner, workspace.id, listing.id);
    assert.ok(ownerOptions.approvers.some((person) => person.id === reviewer.id));
    assert.ok(!JSON.stringify(ownerOptions.approvers).includes(reviewer.email));
    assert.equal((await approvals.get(operator, workspace.id, original.id)).canDecide, false);
    assert.equal((await approvals.get(operator, workspace.id, original.id)).canAuthorize, false);
    const approvalTask = await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: original.taskId } });
    assert.equal(approvalTask.kind, "approval");
    assert.equal(approvalTask.workspaceId, workspace.id);
    assert.equal(approvalTask.listingId, listing.id);
    assert.equal(approvalTask.assigneeId, owner.id);
    assert.equal(approvalTask.status, "open");
    const originalNotices = await approvals.notifications(owner, workspace.id);
    const retry = await requested(owner, listing.id, {
      titleVersion: version, approverId: reviewer.id, dueDate: "2026-12-15", changeSummary: "A retry must not replace the original request.",
    });
    assert.equal(retry.id, original.id);
    assert.equal(retry.taskId, original.taskId);
    assert.equal(retry.approver.id, owner.id);
    assert.equal(retry.changeSummary, initialSummary);
    assert.equal(retry.dueDate, original.dueDate);
    assert.deepEqual(await approvals.notifications(owner, workspace.id), originalNotices);
    assert.equal((await database.prisma.workspaceTask.findMany({ where: { listingId: listing.id, kind: "approval" } })).length, 1);
    const inbox = await list(owner, "mine");
    assert.equal(inbox.status, 200);
    assert.ok((await inbox.json()).requests.some((entry: { id: string }) => entry.id === original.id));
    const notice = await notifications.GET(request("GET", owner, undefined, `/api/workspaces/${workspace.id}/notifications`), { params: Promise.resolve({ workspaceId: workspace.id }) });
    assert.equal(notice.status, 200);
    assert.ok(Array.isArray((await notice.json()).notifications));
  });

  await t.test("ordinary task completion cannot approve and approval tasks reject direct task mutations", async () => {
    const normalInput = {
      checklistSourceId: "01.07", title: "Collect nursery assets", expectedEvidence: "Record the artwork.", evidenceRequired: false,
      dueDate: null, assigneeId: operator.id, listingId: listing.id,
    };
    await assert.rejects(tasks.create(operator, workspace.id, { ...normalInput, kind: "approval" }),
      (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 400));
    const normal = await tasks.create(operator, workspace.id, normalInput);
    await tasks.complete(operator, workspace.id, normal.id, { version: normal.version, evidence: "Assets collected." });
    assert.equal((await approvals.get(owner, workspace.id, original.id)).status, "pending");
    const linked = await tasks.get(owner, workspace.id, original.taskId);
    const taskError = (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && [400, 403, 409].includes(Number(error.status)));
    await assert.rejects(tasks.update(owner, workspace.id, linked.id, { version: linked.version, title: "Manual task bypass" }), taskError);
    await assert.rejects(tasks.complete(owner, workspace.id, linked.id, { version: linked.version, evidence: "This is not an approval decision." }), taskError);
    await assert.rejects(tasks.reopen(owner, workspace.id, linked.id, { version: linked.version }), taskError);
    assert.equal((await approvals.get(owner, workspace.id, original.id)).status, "pending");
    assert.equal((await tasks.get(owner, workspace.id, linked.id)).status, "open");
  });

  await t.test("owner requests changes with a reason and the Operator resubmits a new immutable title version", async () => {
    assert.equal((await decide(owner, original.id, { titleVersion: original.titleVersion, decision: "changes_requested", reason: " " })).status, 400);
    const beforeDecisionTime = Date.now();
    const response = await decide(owner, original.id, {
      titleVersion: original.titleVersion, decision: "changes_requested", reason: "Please make clear that this is nursery wall art.",
    });
    assert.equal(response.status, 200);
    const changed = (await response.json()).request as Approval;
    assert.equal(changed.status, "changes_requested");
    assert.equal(changed.submittedTitle, "T-Rex nursery print");
    assert.equal(changed.decision?.actorId, owner.id);
    assert.equal(changed.decision?.reason, "Please make clear that this is nursery wall art.");
    assert.ok(changed.decision);
    assert.ok(Date.parse(String(changed.decision.createdAt)) >= beforeDecisionTime - 1_000);
    const correction = await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: original.taskId } });
    assert.equal(correction.status, "blocked");
    assert.equal(correction.assigneeId, operator.id);
    assert.ok(correction.nextAction?.includes(changed.decision.reason));
    assert.equal(await database.prisma.workspaceTaskCompletion.count({ where: { taskId: original.taskId } }), 0);
    assert.ok((await approvals.notifications(owner, workspace.id)).some((notice) => notice.approvalRequestId === original.id));
    const oldVersion = await titleVersion();
    const edited = await patchScoped(operator, listing.id, "T-Rex nursery wall art");
    assert.equal(edited.status, 200);
    assert.equal(await titleVersion(), oldVersion + 1);
    revised = await requested(operator, listing.id, {
      titleVersion: await titleVersion(), dueDate: "2026-12-03", changeSummary: "Clarified the item as nursery wall art, as requested.",
    });
    assert.notEqual(revised.id, original.id);
    assert.equal(revised.previousTitle, "T-Rex nursery print");
    assert.equal(revised.submittedTitle, "T-Rex nursery wall art");
    assert.equal(revised.status, "pending");
    assert.equal((await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: original.taskId } })).status, "completed");
    assert.equal((await database.prisma.workspaceTaskCompletion.findFirstOrThrow({ where: { taskId: original.taskId } })).actorId, operator.id);
    const old = await approvals.get(owner, workspace.id, original.id);
    assert.equal(old.submittedTitle, "T-Rex nursery print");
    assert.equal(old.status, "changes_requested");
    const history = await list(operator, "history");
    assert.equal(history.status, 200);
    assert.ok((await history.json()).requests.some((entry: { id: string }) => entry.id === original.id));
  });

  await t.test("approved decisions are idempotent and unmodified title saves preserve the current approval", async () => {
    const response = await decide(owner, revised.id, { titleVersion: revised.titleVersion, decision: "approved", reason: "This title describes the product clearly." });
    assert.equal(response.status, 200);
    revised = (await response.json()).request;
    assert.equal(revised.status, "approved");
    const linkedBefore = await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: revised.taskId } });
    assert.equal(linkedBefore.status, "completed");
    const eventsBefore = await database.prisma.workspaceTaskEvent.count({ where: { taskId: revised.taskId } });
    const completedBefore = await database.prisma.workspaceTaskCompletion.count({ where: { taskId: revised.taskId } });
    const saved = await approvals.get(owner, workspace.id, revised.id);
    const noticesBefore = await approvals.notifications(owner, workspace.id);
    const retries = await Promise.all(Array.from({ length: 6 }, () => decide(owner, revised.id, {
      titleVersion: revised.titleVersion, decision: "approved", reason: "A retry must not replace the original decision reason.",
    })));
    assert.ok(retries.every((result) => result.status === 200));
    assert.deepEqual(await approvals.get(owner, workspace.id, revised.id), saved);
    assert.deepEqual(await approvals.notifications(owner, workspace.id), noticesBefore);
    assert.deepEqual(await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: revised.taskId } }), linkedBefore);
    assert.equal(await database.prisma.workspaceTaskEvent.count({ where: { taskId: revised.taskId } }), eventsBefore);
    assert.equal(await database.prisma.workspaceTaskCompletion.count({ where: { taskId: revised.taskId } }), completedBefore);
    assert.equal((await decide(owner, revised.id, { titleVersion: revised.titleVersion, decision: "changes_requested", reason: "Competing old decision" })).status, 409);
    const version = await titleVersion();
    await drafts.update(operator, workspace.id, listing.id, { title: "T-Rex nursery wall art" });
    assert.equal((await patchScoped(operator, listing.id, "T-Rex nursery wall art")).status, 200);
    await personal.update(owner, "listings", listing.id, { title: "T-Rex nursery wall art" });
    assert.equal((await patchPersonal(owner, listing.id, { title: "T-Rex nursery wall art" })).status, 200);
    assert.equal(await titleVersion(), version);
    assert.equal((await approvals.get(owner, workspace.id, revised.id)).status, "approved");
    assert.equal((await approvals.options(owner, workspace.id, listing.id)).currentStatus, "approved");
    const pendingMine = (await (await list(owner, "mine")).json()).requests as Approval[];
    assert.ok(!pendingMine.some((entry) => entry.id === original.id || entry.id === revised.id));
  });

  await t.test("each supported title writer supersedes pending review; unchanged writes preserve it", async () => {
    const writers: [string, (id: string, title: string) => Promise<unknown>][] = [
      ["scoped repository", (id, title) => drafts.update(operator, workspace.id, id, { title })],
      ["scoped API", async (id, title) => assert.equal((await patchScoped(operator, id, title)).status, 200)],
      ["personal repository", (id, title) => personal.update(owner, "listings", id, { title })],
      ["personal API", async (id, title) => assert.equal((await patchPersonal(owner, id, { title })).status, 200)],
    ];
    for (const [name, write] of writers) {
      const draft = await drafts.create(operator, workspace.id, { title: `${name} initial title` });
      const version = await titleVersion(draft.id);
      const pending = await requested(operator, draft.id, { titleVersion: version, dueDate: "2026-12-04", changeSummary: `Review through ${name}.` });
      await write(draft.id, draft.title);
      assert.equal(await titleVersion(draft.id), version);
      assert.equal((await approvals.get(owner, workspace.id, pending.id)).status, "pending");
      await write(draft.id, `${name} changed title`);
      assert.equal(await titleVersion(draft.id), version + 1);
      const old = await approvals.get(owner, workspace.id, pending.id);
      assert.equal(old.status, "superseded");
      assert.equal(old.submittedTitle, draft.title);
      assert.equal(old.titleVersion, version);
      assert.equal((await approvals.options(owner, workspace.id, draft.id)).currentStatus, "needs_review");
      assert.equal((await decide(owner, pending.id, { titleVersion: version, decision: "approved", reason: "Stale displayed title" })).status, 409);
    }
    const approvedVersion = await titleVersion();
    assert.equal((await patchScoped(operator, listing.id, "T-Rex nursery wall art with revised wording")).status, 200);
    assert.equal(await titleVersion(), approvedVersion + 1);
    assert.equal((await approvals.options(owner, workspace.id, listing.id)).currentStatus, "needs_review");
    assert.equal((await approvals.get(owner, workspace.id, revised.id)).submittedTitle, "T-Rex nursery wall art");
    assert.equal((await approvals.get(owner, workspace.id, revised.id)).status, "approved");
    for (const status of ["active", "archived"]) {
      const draft = await drafts.create(owner, workspace.id, { title: `Draft before ${status}` });
      const version = await titleVersion(draft.id);
      const pending = await requested(operator, draft.id, { titleVersion: version, dueDate: "2026-12-04", changeSummary: "Pending before lifecycle change." });
      assert.equal((await patchPersonal(owner, draft.id, { status })).status, 200);
      assert.equal(await titleVersion(draft.id), version);
      assert.equal((await approvals.get(owner, workspace.id, pending.id)).status, "superseded");
      assert.equal((await approvals.get(operator, workspace.id, pending.id)).currentTitle, null);
      assert.equal((await decide(owner, pending.id, { titleVersion: version, decision: "approved", reason: "No longer a draft" })).status, 409);
    }
  });

  await t.test("owner grants Reviewer authority per request and can explicitly reassign it to themselves", async () => {
    const draft = await drafts.create(operator, workspace.id, { title: "A title with a named Reviewer" });
    const version = await titleVersion(draft.id);
    for (const approverId of [reviewer.id, operator.id]) {
      assert.ok([400, 403].includes((await send(operator, draft.id, { titleVersion: version, approverId, dueDate: "2026-12-05", changeSummary: "Operator cannot grant approval authority." })).status));
    }
    await database.prisma.user.update({ where: { id: reviewer.id }, data: { emailVerified: false } });
    assert.ok([400, 403].includes((await send(owner, draft.id, { titleVersion: version, approverId: reviewer.id, dueDate: "2026-12-05", changeSummary: "An unverified Reviewer cannot receive this grant." })).status));
    await database.prisma.user.update({ where: { id: reviewer.id }, data: { emailVerified: true } });
    const named = await requested(owner, draft.id, { titleVersion: version, approverId: reviewer.id, dueDate: "2026-12-05", changeSummary: "Owner explicitly selects this Reviewer for this request." });
    assert.equal(named.approver.id, reviewer.id);
    const visible = await get(reviewer, named.id);
    assert.equal(visible.status, 200);
    assert.equal((await visible.json()).request.canDecide, true);
    assert.ok([403, 404].includes((await get(reviewer, original.id)).status));
    assert.ok((await (await list(reviewer, "mine")).json()).requests.some((entry: { id: string }) => entry.id === named.id));
    assert.equal((await decide(operator, named.id, { titleVersion: version, decision: "approved", reason: "Requester cannot approve." })).status, 403);
    assert.equal((await reassign(operator, named.id, reviewer.id)).status, 403);
    const self = await reassign(owner, named.id, owner.id);
    assert.equal(self.status, 200);
    assert.equal((await self.json()).request.approver.id, owner.id);
    assert.ok([403, 404].includes((await get(reviewer, named.id)).status));
    assert.ok([403, 404].includes((await decide(reviewer, named.id, { titleVersion: version, decision: "approved", reason: "Old named view" })).status));
    assert.equal((await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: named.taskId } })).assigneeId, owner.id);
    assert.equal((await reassign(owner, named.id, reviewer.id)).status, 200);
    const reviewerDecision = await decide(reviewer, named.id, { titleVersion: version, decision: "approved", reason: "The owner-authorised review is complete." });
    assert.equal(reviewerDecision.status, 200);
    const accepted = (await reviewerDecision.json()).request as Approval;
    assert.equal(accepted.decision?.actorId, reviewer.id);
    assert.equal(accepted.decision?.reason, "The owner-authorised review is complete.");
    assert.equal((await database.prisma.workspaceTaskCompletion.findFirstOrThrow({ where: { taskId: named.taskId } })).actorId, reviewer.id);
    assert.equal((await get(reviewer, named.id)).status, 200);
    assert.equal((await reassign(owner, named.id, owner.id)).status, 409);
    assert.ok(!(await (await list(reviewer, "mine")).json()).requests.some((entry: { id: string }) => entry.id === named.id));
    const nextDraft = await drafts.create(operator, workspace.id, { title: "No standing Reviewer authority" });
    const next = await requested(operator, nextDraft.id, { titleVersion: await titleVersion(nextDraft.id), dueDate: "2026-12-05", changeSummary: "A separate owner review." });
    assert.ok([403, 404].includes((await get(reviewer, next.id)).status));
    assert.ok([403, 404].includes((await decide(reviewer, next.id, { titleVersion: next.titleVersion, decision: "approved", reason: "Previous authority does not carry forward." })).status));
    assert.ok([400, 403].includes((await reassign(owner, next.id, operator.id)).status));
    assert.ok([400, 403].includes((await reassign(owner, next.id, stranger.id)).status));
    assert.ok([400, 403].includes((await reassign(owner, next.id, admin.id)).status));
    await assert.rejects(tasks.list(reviewer, workspace.id), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 403));
  });

  await t.test("concurrent requests and competing decisions create one request, task and decision", async () => {
    const draft = await drafts.create(operator, workspace.id, { title: "Concurrent title approval" });
    const version = await titleVersion(draft.id);
    const requests = await Promise.all(Array.from({ length: 6 }, () => requested(operator, draft.id, {
      titleVersion: version, dueDate: "2026-12-06", changeSummary: "Repeated send for this exact title version.",
    })));
    assert.equal(new Set(requests.map((entry) => entry.id)).size, 1);
    assert.equal(new Set(requests.map((entry) => entry.taskId)).size, 1);
    const pending = requests[0];
    assert.equal((await database.prisma.workspaceTask.findMany({ where: { listingId: draft.id, kind: "approval" } })).length, 1);
    const before = await approvals.get(owner, workspace.id, pending.id);
    const results = await Promise.all([
      decide(owner, pending.id, { titleVersion: version, decision: "approved", reason: "Approve this exact title." }),
      decide(owner, pending.id, { titleVersion: version, decision: "changes_requested", reason: "A competing request for changes." }),
    ]);
    assert.deepEqual(results.map((entry) => entry.status).sort(), [200, 409]);
    const final = await approvals.get(owner, workspace.id, pending.id);
    assert.ok(["approved", "changes_requested"].includes(final.status));
    assert.ok(final.decision);
    assert.equal(final.events.length, before.events.length + 1);
    assert.equal(await database.prisma.workspaceTaskCompletion.count({ where: { taskId: pending.taskId } }), final.status === "approved" ? 1 : 0);
    assert.equal((await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: pending.taskId } })).status, final.status === "approved" ? "completed" : "blocked");
    const unchanged = await approvals.get(owner, workspace.id, pending.id);
    const retry = await decide(owner, pending.id, { titleVersion: version, decision: final.decision.decision, reason: "A retry must keep the original decision." });
    assert.equal(retry.status, 200);
    assert.deepEqual(await approvals.get(owner, workspace.id, pending.id), unchanged);
  });

  await t.test("Reviewer verification, role changes and revocation invalidate a previously opened decision form", async () => {
    const draft = await drafts.create(operator, workspace.id, { title: "Approval authority rechecked on every request" });
    const pending = await requested(owner, draft.id, { titleVersion: await titleVersion(draft.id), approverId: reviewer.id, dueDate: "2026-12-07", changeSummary: "Recheck this explicit grant." });
    assert.equal((await get(reviewer, pending.id)).status, 200);
    const decision = { titleVersion: pending.titleVersion, decision: "approved", reason: "A stale open decision form." };
    await database.prisma.user.update({ where: { id: reviewer.id }, data: { emailVerified: false } });
    assert.equal((await decide(reviewer, pending.id, decision)).status, 403);
    await database.prisma.user.update({ where: { id: reviewer.id }, data: { emailVerified: true } });
    await database.prisma.workspaceMembership.update({ where: { workspaceId_userId: { workspaceId: workspace.id, userId: reviewer.id } }, data: { role: "operator" } });
    assert.equal((await decide(reviewer, pending.id, decision)).status, 403);
    assert.equal((await (await get(reviewer, pending.id)).json()).request.canDecide, false);
    await database.prisma.workspaceMembership.update({ where: { workspaceId_userId: { workspaceId: workspace.id, userId: reviewer.id } }, data: { role: "reviewer" } });
    const before = await approvals.get(owner, workspace.id, pending.id);
    const taskBefore = await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: pending.taskId } });
    await invitations.revoke(owner, workspace.id, reviewer.id);
    assert.equal((await get(reviewer, pending.id)).status, 403);
    assert.equal((await decide(reviewer, pending.id, decision)).status, 403);
    assert.deepEqual(await approvals.get(owner, workspace.id, pending.id), before);
    assert.deepEqual(await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: pending.taskId } }), taskBefore);
    assert.equal((await reassign(owner, pending.id, owner.id)).status, 200);
    assert.equal((await decide(owner, pending.id, decision)).status, 200);
  });

  await t.test("cross-workspace, seller, admin, anonymous and cross-origin requests have no implicit authority", async () => {
    for (const actor of [stranger, admin]) {
      assert.equal((await get(actor, original.id)).status, 403);
      assert.equal((await list(actor)).status, 403);
      assert.equal((await decide(actor, original.id, { titleVersion: original.titleVersion, decision: "approved", reason: "No workspace grant." })).status, 403);
    }
    assert.equal((await get(undefined, original.id)).status, 401);
    assert.ok([403, 404].includes((await get(owner, original.id, otherWorkspace.id)).status));
    assert.equal((await send(owner, foreignListing.id, { titleVersion: await titleVersion(foreignListing.id), dueDate: "2026-12-08", changeSummary: "Wrong workspace listing." })).status, 404);
    assert.equal((await send(operator, listing.id, { titleVersion: await titleVersion(), dueDate: "2026-12-08", changeSummary: "CSRF" }, workspace.id, "https://untrusted.example.test")).status, 403);
    assert.equal((await decide(owner, original.id, { titleVersion: original.titleVersion, decision: "approved", reason: "CSRF" }, workspace.id, "https://untrusted.example.test")).status, 403);
    assert.equal((await reassign(owner, original.id, owner.id, "https://untrusted.example.test")).status, 403);
    const validationDraft = await drafts.create(owner, workspace.id, { title: "A fresh request validation fixture" });
    const validationVersion = await titleVersion(validationDraft.id);
    for (const input of [
      { titleVersion: 0, dueDate: "2026-12-08", changeSummary: "Invalid version" },
      { titleVersion: validationVersion, dueDate: "2026-02-30", changeSummary: "Invalid date" },
      { titleVersion: validationVersion, dueDate: "2026-12-08", changeSummary: " " },
      { titleVersion: validationVersion, dueDate: "2026-12-08", changeSummary: "Forged actor", requesterId: owner.id },
    ]) assert.equal((await send(operator, validationDraft.id, input)).status, 400);
    assert.equal((await send(operator, validationDraft.id, { titleVersion: validationVersion + 1, dueDate: "2026-12-08", changeSummary: "Stale title version" })).status, 409);
  });

  await t.test("full length decision reasons are retained while derived task notes respect their storage limits", async () => {
    const reason = "R".repeat(4000);
    for (const decision of ["changes_requested", "approved"] as const) {
      const draft = await drafts.create(owner, workspace.id, { title: `Boundary note for ${decision}` });
      const pending = await requested(operator, draft.id, { titleVersion: await titleVersion(draft.id), dueDate: "2026-12-08", changeSummary: "Verify full length decision note handling." });
      const response = await decide(owner, pending.id, { titleVersion: pending.titleVersion, decision, reason });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).request.decision.reason, reason);
      const task = await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: pending.taskId } });
      if (decision === "changes_requested") {
        assert.equal(task.status, "blocked");
        assert.ok(task.nextAction && task.nextAction.length <= 2000);
      } else {
        const completion = await database.prisma.workspaceTaskCompletion.findFirstOrThrow({ where: { taskId: pending.taskId } });
        assert.ok(completion.evidence.length <= 4000);
      }
      assert.equal((await approvals.get(owner, workspace.id, pending.id)).decision?.reason, reason);
    }
  });

  await t.test("revoked requester loses approval access while their personal workspace still works", async () => {
    const draft = await drafts.create(operator, workspace.id, { title: "Requester grant will be revoked" });
    const pending = await requested(operator, draft.id, { titleVersion: await titleVersion(draft.id), dueDate: "2026-12-09", changeSummary: "A request before revocation." });
    assert.equal((await get(operator, pending.id)).status, 200);
    const before = await approvals.get(owner, workspace.id, pending.id);
    await invitations.revoke(owner, workspace.id, operator.id);
    assert.equal((await get(operator, pending.id)).status, 403);
    assert.equal((await send(operator, draft.id, { titleVersion: pending.titleVersion, dueDate: "2026-12-09", changeSummary: "A stale requester retry." })).status, 403);
    assert.equal((await patchScoped(operator, draft.id, "Revoked requester write")).status, 403);
    assert.deepEqual(await approvals.get(owner, workspace.id, pending.id), before);
    const personalDraft = await drafts.create(operator, operatorWorkspace.id, { title: "My personal nursery print" });
    const personalRequest = await send(operator, personalDraft.id, { titleVersion: await titleVersion(personalDraft.id), dueDate: "2026-12-09", changeSummary: "Personal workspace is still available." }, operatorWorkspace.id);
    assert.ok([200, 201].includes(personalRequest.status));
    assert.equal((await personalRequest.json()).request.approver.id, operator.id);
  });
});

test("PP-005 preserves legacy titles and matches the declared Prisma schema without an extra migration", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261201170000_workspace_checklist_tasks" });
  t.after(() => database.close());
  await database.pool.query('INSERT INTO "user" (id,name,email,"emailVerified",role) VALUES ($1,$2,$3,true,\'seller\')', ["legacy-approval-owner", "Legacy approval owner", "legacy-approval-owner@example.test"]);
  await database.pool.query("INSERT INTO workspaces (id,owner_id,name) VALUES ($1,$2,$3)", ["legacy-approval-workspace", "legacy-approval-owner", "Legacy workspace"]);
  await database.pool.query("INSERT INTO listings (id,owner_id,workspace_id,title,status) VALUES ($1,$2,$3,$4,'draft')", ["legacy-approval-listing", "legacy-approval-owner", "legacy-approval-workspace", "Existing T-Rex nursery print"]);
  const before = (await database.pool.query("SELECT id,owner_id,workspace_id,title,status,created_at::text,updated_at::text FROM listings")).rows;
  await database.migrate();
  assert.deepEqual((await database.pool.query("SELECT id,owner_id,workspace_id,title,status,created_at::text,updated_at::text FROM listings")).rows, before);
  assert.equal((await database.pool.query("SELECT title_version FROM listings WHERE id='legacy-approval-listing'")).rows[0].title_version, 1);
  const snapshot = await database.prisma.listingTitleVersion.findUniqueOrThrow({ where: { listingId_titleVersion: { listingId: "legacy-approval-listing", titleVersion: 1 } } });
  assert.equal(snapshot.title, "Existing T-Rex nursery print");
  assert.equal(snapshot.workspaceId, "legacy-approval-workspace");
  assert.equal(snapshot.actorId, null);
  assert.equal(snapshot.actorName, null);
  const options = await createApprovalRepository(database.prisma).options({ id: "legacy-approval-owner", role: "seller", emailVerified: true }, "legacy-approval-workspace", "legacy-approval-listing");
  assert.equal(options.currentStatus, "needs_review");
  assert.equal(options.currentRequest, null);
  assert.equal(options.listing.titleVersion, 1);
  // Applied migration history alone does not detect schema/name mismatches.
  // Prisma exits with 2 if migrate dev would propose another migration.
  await promisify(execFile)(process.execPath, [
    resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts",
    "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code",
  ], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
