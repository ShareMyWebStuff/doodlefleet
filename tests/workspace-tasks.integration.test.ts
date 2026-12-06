import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";

import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import { createResourceRepository } from "../lib/data/resources";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import type { WorkspaceActor } from "../lib/workspaces/access";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createInvitationService } from "../lib/workspaces/invitations";
import { createTaskRepository } from "../lib/workspaces/tasks";
import { createTestDatabase } from "./helpers/database";

register(new URL("./helpers/next-server-loader.mjs", import.meta.url));

const baseURL = "http://localhost:3000";
type Identity = WorkspaceActor & { email: string; cookie: string };
type Task = Awaited<ReturnType<ReturnType<typeof createTaskRepository>["get"]>>;

test("PP-004 workspace tasks keep scoped assignments, evidence and completion history under real sessions", async (t) => {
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
    assert.ok(link, "Verification email must be captured locally.");
    const verified = await auth.handler(new Request(link, { headers: { origin: baseURL } }));
    assert.equal(verified.status, 302);
    const cookie = verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    assert.ok(cookie.includes("session_token="));
    return { id: user.id, email, role: "seller", emailVerified: true, cookie };
  }
  const owner = await identity("task-owner");
  const operator = await identity("task-operator");
  const reviewer = await identity("task-reviewer");
  const stranger = await identity("task-other-seller");
  const admin = await identity("task-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } });
  admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner);
  const otherWorkspace = await resolvePersonalWorkspace(database.prisma, stranger);
  const operatorWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  await database.prisma.workspaceMembership.createMany({ data: [
    { workspaceId: workspace.id, userId: operator.id, role: "operator" },
    { workspaceId: workspace.id, userId: reviewer.id, role: "reviewer" },
  ] });
  const draft = await createDraftRepository(database.prisma).create(owner, workspace.id, { title: "Checklist botanical listing" });
  const otherDraft = await createDraftRepository(database.prisma).create(stranger, otherWorkspace.id, { title: "Other workspace listing" });
  const clock = new Date("2026-06-30T23:30:00Z"); // July 1 in Europe/London.
  const tasks = createTaskRepository(database.prisma, { now: () => new Date(clock.getTime()) });
  const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async () => { throw new Error("This fixture does not send invitations."); } });
  const initialInput = {
    checklistSourceId: "01.07", title: "Check the product offer", expectedEvidence: "Record the offer and ideal buyer.",
    evidenceRequired: true, dueDate: null, assigneeId: null, listingId: draft.id,
  };
  let current: Task;

  const collection = await import("../app/api/workspaces/[workspaceId]/tasks/route");
  const detail = await import("../app/api/workspaces/[workspaceId]/tasks/[id]/route");
  const completion = await import("../app/api/workspaces/[workspaceId]/tasks/[id]/complete/route");
  const reopening = await import("../app/api/workspaces/[workspaceId]/tasks/[id]/reopen/route");
  const taskOptions = await import("../app/api/workspaces/[workspaceId]/tasks/options/route");

  function request(method: string, identity?: Identity, body?: unknown, path = `/api/workspaces/${workspace.id}/tasks`, origin = baseURL) {
    return new Request(`${baseURL}${path}`, {
      method, headers: { origin, ...(identity ? { cookie: identity.cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }
  async function list(actor: Identity, query = "", workspaceId = workspace.id) {
    const response = await collection.GET(request("GET", actor, undefined, `/api/workspaces/${workspaceId}/tasks${query}`), { params: Promise.resolve({ workspaceId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  }
  async function create(actor: Identity, input: unknown) {
    const response = await collection.POST(request("POST", actor, input), { params: Promise.resolve({ workspaceId: workspace.id }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  }
  async function get(actor: Identity | undefined, id: string, workspaceId = workspace.id) {
    const response = await detail.GET(request("GET", actor, undefined, `/api/workspaces/${workspaceId}/tasks/${id}`), { params: Promise.resolve({ workspaceId, id }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  }
  async function change(actor: Identity, id: string, input: unknown, action: "update" | "complete" | "reopen" = "update", origin = baseURL) {
    const params = { params: Promise.resolve({ workspaceId: workspace.id, id }) };
    const path = `/api/workspaces/${workspace.id}/tasks/${id}${action === "update" ? "" : `/${action}`}`;
    const response = action === "update"
      ? await detail.PATCH(request("PATCH", actor, input, path, origin), params)
      : await (action === "complete" ? completion : reopening).POST(request("POST", actor, input, path, origin), params);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  }

  await t.test("owner creates checklist 01.07 against an exact draft, unassigned and without a due date", async () => {
    const response = await create(owner, initialInput);
    assert.equal(response.status, 201);
    current = (await response.json()).task;
    assert.equal(current.checklistSourceId, "01.07");
    assert.equal(current.title, initialInput.title);
    assert.equal(current.status, "open");
    assert.equal(current.assigneeId, null);
    assert.equal(current.dueDate, null);
    assert.equal(current.listing?.id, draft.id);
    assert.equal(current.listing?.title, draft.title);
    assert.equal(current.creator.id, owner.id);
    assert.equal(current.expectedEvidence, initialInput.expectedEvidence);
    assert.equal(current.evidenceRequired, true);
    assert.equal(current.completions.length, 0);
    assert.equal((await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: current.id } })).workspaceId, workspace.id);
    const refreshed = await createTaskRepository(database.prisma).get(owner, workspace.id, current.id);
    assert.equal(refreshed.id, current.id);
    assert.equal(refreshed.listingId, draft.id);
    const unassigned = await list(owner, "?view=unassigned");
    assert.equal(unassigned.status, 200);
    const unassignedBody = await unassigned.json();
    assert.equal(unassignedBody.totalCount, 1);
    assert.equal(unassignedBody.filteredCount, 1);
    assert.equal(unassignedBody.tasks[0].id, current.id);
  });

  await t.test("options expose only eligible assignee names and scoped drafts", async () => {
    const response = await taskOptions.GET(request("GET", operator, undefined, `/api/workspaces/${workspace.id}/tasks/options`), { params: Promise.resolve({ workspaceId: workspace.id }) });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.assignees.map((user: { id: string }) => user.id).sort(), [owner.id, operator.id].sort());
    for (const assignee of body.assignees) assert.deepEqual(Object.keys(assignee).sort(), ["id", "name"]);
    assert.deepEqual(body.drafts.map((listing: { id: string }) => listing.id), [draft.id]);
    assert.ok(!JSON.stringify(body).includes(owner.email));
    assert.ok(!JSON.stringify(body).includes(reviewer.email));
  });

  await t.test("Operator assignment, Mine, Waiting and combined filters survive fresh reads", async () => {
    const assigned = await change(owner, current.id, { version: current.version, assigneeId: operator.id, dueDate: "2026-07-01", status: "in_progress" });
    assert.equal(assigned.status, 200);
    current = (await assigned.json()).task;
    assert.equal(current.assignee?.id, operator.id);
    assert.equal(current.assigneeEligible, true);
    assert.equal(current.needsReassignment, false);
    const mine = await list(operator, "?view=mine");
    assert.equal((await mine.json()).tasks[0].id, current.id);
    assert.equal((await (await list(owner, "?view=mine")).json()).filteredCount, 0);
    const waiting = await change(operator, current.id, { version: current.version, status: "waiting_on_client", nextAction: "Owner to confirm the offer by Friday." });
    assert.equal(waiting.status, 200);
    current = (await waiting.json()).task;
    assert.equal(current.status, "waiting_on_client");
    assert.equal(current.nextAction, "Owner to confirm the offer by Friday.");
    const refreshed = await get(owner, current.id);
    assert.equal(refreshed.status, 200);
    const refreshedTask = (await refreshed.json()).task;
    assert.equal(refreshedTask.nextAction, current.nextAction);
    assert.equal(refreshedTask.listing.id, draft.id);
    const filtered = await list(owner, `?view=waiting&assignee=${encodeURIComponent(operator.id)}&status=waiting_on_client&dueFrom=2026-07-01&dueTo=2026-07-01`);
    const body = await filtered.json();
    assert.equal(body.totalCount, 1);
    assert.equal(body.filteredCount, 1);
    assert.equal(body.tasks[0].id, current.id);
    assert.equal((await (await list(owner, "?status=blocked")).json()).filteredCount, 0);
  });

  await t.test("Operator can create a dated task for the owner while remaining its recorded creator", async () => {
    const response = await create(operator, { ...initialInput, title: "Owner to confirm artwork", assigneeId: owner.id, dueDate: "2026-07-01" });
    assert.equal(response.status, 201);
    const task = (await response.json()).task as Task;
    assert.equal(task.workspaceId, workspace.id);
    assert.equal(task.creatorId, operator.id);
    assert.equal(task.creator.id, operator.id);
    assert.equal(task.assigneeId, owner.id);
    assert.equal(task.assignee?.id, owner.id);
    assert.equal(task.dueDate, "2026-07-01");
    assert.equal(task.checklistSourceId, "01.07");
  });

  await t.test("required evidence and explicit completion protect actor, time and a single completion record", async () => {
    const before = await tasks.get(owner, workspace.id, current.id);
    assert.equal((await change(operator, current.id, { version: current.version, evidence: "   " }, "complete")).status, 400);
    assert.equal((await change(operator, current.id, { version: current.version, status: "completed" })).status, 400);
    assert.equal((await tasks.get(owner, workspace.id, current.id)).version, before.version);
    assert.equal(await database.prisma.workspaceTaskCompletion.count({ where: { taskId: current.id } }), 0);
    const originalVersion = current.version;
    const completed = await tasks.complete(operator, workspace.id, current.id, { version: originalVersion, evidence: "Offer and ideal buyer recorded on the listing." });
    assert.equal(completed.status, "completed");
    assert.equal(completed.completions.length, 1);
    assert.equal(completed.completions[0].actorId, operator.id);
    assert.equal(completed.completions[0].evidence, "Offer and ideal buyer recorded on the listing.");
    assert.equal(completed.completions[0].createdAt.toISOString(), clock.toISOString());
    assert.equal(completed.version, originalVersion + 1);
    const storedCompletion = await database.prisma.workspaceTaskCompletion.findFirstOrThrow({ where: { taskId: current.id } });
    await assert.rejects(database.prisma.workspaceTaskCompletion.create({ data: { ...storedCompletion, id: randomUUID() } }),
      (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P2002"));
    const immutable = await tasks.get(owner, workspace.id, current.id);
    const retried = await tasks.complete(operator, workspace.id, current.id, { version: originalVersion, evidence: "Duplicate click evidence" });
    assert.deepEqual(retried.completions, immutable.completions);
    assert.equal(retried.version, immutable.version);
    const alreadyCompleted = await tasks.complete(operator, workspace.id, current.id, { version: completed.version, evidence: "Already completed" });
    assert.deepEqual(alreadyCompleted.completions, immutable.completions);
    const after = await tasks.get(owner, workspace.id, current.id);
    assert.equal(after.version, immutable.version);
    assert.deepEqual(after.completions, immutable.completions);
    assert.deepEqual(after.events, immutable.events);
    current = completed;
  });

  await t.test("reopen keeps historical evidence, rejects old versions and records concurrent completion once", async () => {
    const previous = current.completions[0];
    const beforeReopenVersion = current.version;
    const response = await change(owner, current.id, { version: current.version }, "reopen");
    assert.equal(response.status, 200);
    const reopened = (await response.json()).task as Task;
    assert.equal(reopened.status, "open");
    assert.equal(reopened.completions.length, 1);
    assert.equal(reopened.completions[0].id, previous.id);
    assert.equal(reopened.completions[0].evidence, previous.evidence);
    assert.equal((await change(operator, current.id, { version: beforeReopenVersion, evidence: "Old completed form replay" }, "complete")).status, 409);
    assert.equal((await change(owner, current.id, { version: beforeReopenVersion }, "reopen")).status, 409);
    const completionsBefore = await database.prisma.workspaceTaskCompletion.count({ where: { taskId: current.id } });
    const requests = await Promise.all(Array.from({ length: 6 }, () => change(operator, current.id, { version: reopened.version, evidence: "Second review evidence after reopen." }, "complete")));
    assert.ok(requests.every((result) => result.status === 200));
    const returned = await Promise.all(requests.map(async (response) => (await response.json()).task as Task));
    assert.ok(returned.every((task) => task.version === reopened.version + 1));
    assert.ok(returned.every((task) => task.completions.length === completionsBefore + 1));
    current = await tasks.get(owner, workspace.id, current.id);
    assert.equal(current.status, "completed");
    assert.equal(current.completions.length, completionsBefore + 1);
    assert.equal(current.completions[0].id, previous.id);
    assert.equal(current.completions[1].actorId, operator.id);
    assert.equal(current.completions[1].evidence, "Second review evidence after reopen.");
    assert.ok(current.events.some((event) => event.event === "reopened" && event.actorId === owner.id));
    assert.equal(current.events.filter((event) => event.event === "completed").length, 2);
  });

  await t.test("overdue uses London dates, excludes completed and undated tasks, and keeps filters precise", async () => {
    const yesterday = await tasks.create(owner, workspace.id, { ...initialInput, title: "Yesterday outstanding", dueDate: "2026-06-30" });
    const today = await tasks.create(owner, workspace.id, { ...initialInput, title: "Today outstanding", dueDate: "2026-07-01" });
    const undated = await tasks.create(owner, workspace.id, { ...initialInput, title: "Undated outstanding", dueDate: null });
    const completed = await tasks.create(owner, workspace.id, { ...initialInput, title: "Yesterday completed", dueDate: "2026-06-30", evidenceRequired: false });
    await tasks.complete(owner, workspace.id, completed.id, { version: completed.version, evidence: "" });
    const overdue = await tasks.list(owner, workspace.id, { view: "overdue" });
    assert.deepEqual(overdue.tasks.map((task) => task.id), [yesterday.id]);
    assert.equal(overdue.filteredCount, 1);
    const fromToday = await tasks.list(owner, workspace.id, { view: "all", dueFrom: "2026-07-01", dueTo: "2026-07-01" });
    assert.ok(fromToday.tasks.some((task) => task.id === today.id));
    assert.ok(!fromToday.tasks.some((task) => task.id === yesterday.id || task.id === undated.id));
    const unassigned = await tasks.list(owner, workspace.id, { view: "unassigned" });
    assert.ok(unassigned.tasks.some((task) => task.id === undated.id));
    assert.ok(!unassigned.tasks.some((task) => task.id === completed.id));
  });

  await t.test("invalid dates, sources, assignments, fields and cross-workspace listings are rejected", async () => {
    const before = await database.prisma.workspaceTask.count();
    for (const dueDate of ["2026-02-30", "2026-13-01", "2026-2-01", "tomorrow", "2026-07-01T00:00:00Z"]) {
      assert.equal((await create(owner, { ...initialInput, dueDate })).status, 400);
    }
    for (const assigneeId of [reviewer.id, stranger.id, admin.id, "missing-user"]) {
      assert.ok([400, 403, 404].includes((await create(owner, { ...initialInput, assigneeId })).status));
    }
    assert.equal((await create(owner, { ...initialInput, checklistSourceId: "99.99" })).status, 400);
    assert.ok([400, 404].includes((await create(owner, { ...initialInput, listingId: otherDraft.id })).status));
    assert.equal((await create(owner, { ...initialInput, ownerId: stranger.id })).status, 400);
    assert.equal((await create(owner, { ...initialInput, workspaceId: otherWorkspace.id })).status, 400);
    for (const query of ["?view=unknown", "?status=unknown", "?dueFrom=2026-02-30", "?dueFrom=2026-07-02&dueTo=2026-07-01"]) {
      assert.equal((await list(owner, query)).status, 400);
    }
    assert.equal(await database.prisma.workspaceTask.count(), before);
    const editable = await tasks.create(owner, workspace.id, initialInput);
    for (const version of [undefined, "1", 0, -1, 1.5]) {
      assert.equal((await change(owner, editable.id, { version, title: "Invalid version" })).status, 400);
    }
    assert.equal((await change(owner, editable.id, { version: editable.version, dueDate: "2026-02-30" })).status, 400);
    const updated = await change(owner, editable.id, { version: editable.version, dueDate: null, title: "Valid undated update" });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).task.dueDate, null);
    const foreignKeyError = (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P2003");
    await assert.rejects(database.prisma.workspaceTask.update({ where: { id: editable.id }, data: { listingId: otherDraft.id } }), foreignKeyError);
  });

  await t.test("Reviewer, unrelated seller and ungranted admin have no task read or write grant", async () => {
    for (const actor of [reviewer, stranger, admin]) {
      assert.equal((await list(actor)).status, 403);
      assert.equal((await get(actor, current.id)).status, 403);
      assert.equal((await create(actor, initialInput)).status, 403);
      assert.equal((await change(actor, current.id, { version: current.version, title: "Denied edit" })).status, 403);
      assert.equal((await change(actor, current.id, { version: current.version, evidence: "Denied completion" }, "complete")).status, 403);
      assert.equal((await change(actor, current.id, { version: current.version }, "reopen")).status, 403);
      assert.equal((await taskOptions.GET(request("GET", actor), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 403);
    }
    // PP-003 Reviewer draft access is retained while task records remain excluded.
    assert.equal((await createDraftRepository(database.prisma).get(reviewer, workspace.id, draft.id)).id, draft.id);
    assert.equal((await get(undefined, current.id)).status, 401);
    assert.equal((await get(owner, current.id, otherWorkspace.id)).status, 403);
    assert.equal((await collection.POST(request("POST", operator, initialInput, `/api/workspaces/${workspace.id}/tasks`, "https://untrusted.example.test"), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 403);
    assert.equal((await change(operator, current.id, { version: current.version, title: "CSRF" }, "update", "https://untrusted.example.test")).status, 403);
    assert.equal((await change(operator, current.id, { version: current.version, evidence: "CSRF" }, "complete", "https://untrusted.example.test")).status, 403);
    assert.equal((await change(operator, current.id, { version: current.version }, "reopen", "https://untrusted.example.test")).status, 403);
  });

  await t.test("task context hides a related listing after publication or archival", async () => {
    const listing = await createDraftRepository(database.prisma).create(owner, workspace.id, { title: "Draft before publication" });
    const task = await tasks.create(owner, workspace.id, { ...initialInput, listingId: listing.id, checklistSourceId: "16.03", title: "Record draft handoff" });
    assert.equal((await tasks.get(operator, workspace.id, task.id)).listing?.id, listing.id);
    const personal = createResourceRepository(database.prisma);
    for (const [status, title] of [["active", "Private published listing reference"], ["archived", "Private archived listing reference"]]) {
      await personal.update(owner, "listings", listing.id, { status, title });
      const response = await get(operator, task.id);
      assert.equal(response.status, 200);
      const redacted = (await response.json()).task as Task;
      assert.equal(redacted.listing, null);
      assert.ok(!JSON.stringify(redacted).includes(title));
      const refreshed = await tasks.list(operator, workspace.id);
      assert.equal(refreshed.tasks.find((entry) => entry.id === task.id)?.listing, null);
      assert.ok(!(await tasks.options(operator, workspace.id)).drafts.some((entry) => entry.id === listing.id));
      assert.ok([400, 404].includes((await create(operator, { ...initialInput, listingId: listing.id })).status));
    }
  });

  await t.test("revoked signed-in Operator cannot save and outstanding assignment needs reassignment without erasing history", async () => {
    const assigned = await tasks.create(owner, workspace.id, { ...initialInput, title: "Operator outstanding assignment", assigneeId: operator.id });
    const openForm = await get(operator, assigned.id);
    assert.equal(openForm.status, 200);
    const stale = (await openForm.json()).task as Task;
    const pastCompletion = await tasks.get(owner, workspace.id, current.id);
    const before = await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: assigned.id } });
    await invitations.revoke(owner, workspace.id, operator.id);
    const denied = await change(operator, assigned.id, { version: stale.version, title: "Revoked stale form write" });
    assert.equal(denied.status, 403);
    const after = await database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: assigned.id } });
    assert.equal(after.title, before.title);
    assert.equal(after.version, before.version);
    assert.equal(after.updatedAt.getTime(), before.updatedAt.getTime());
    assert.equal((await get(operator, assigned.id)).status, 403);
    const ownerView = await tasks.get(owner, workspace.id, assigned.id);
    assert.equal(ownerView.assigneeId, operator.id);
    assert.equal(ownerView.needsReassignment, true);
    assert.equal(ownerView.assigneeEligible, false);
    const unassigned = await tasks.list(owner, workspace.id, { view: "unassigned" });
    assert.ok(unassigned.tasks.some((task) => task.id === assigned.id && task.needsReassignment));
    const history = await tasks.get(owner, workspace.id, current.id);
    assert.deepEqual(history.completions, pastCompletion.completions);
    assert.deepEqual(history.events, pastCompletion.events);
    assert.ok(history.completions.some((entry) => entry.actorId === operator.id && entry.actorName));
    const reassigned = await tasks.update(owner, workspace.id, assigned.id, { version: ownerView.version, assigneeId: owner.id });
    assert.equal(reassigned.needsReassignment, false);
    assert.equal(reassigned.assigneeId, owner.id);
    // Revocation changes only this workspace; the Operator can still use their personal workspace.
    const ownDraft = await createDraftRepository(database.prisma).create(operator, operatorWorkspace.id, { title: "Personal work still available" });
    const personalTask = await tasks.create(operator, operatorWorkspace.id, { ...initialInput, listingId: ownDraft.id });
    assert.equal(personalTask.workspaceId, operatorWorkspace.id);
  });
});
