import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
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
import { createHomeRepository } from "../lib/workspaces/home";
import { createInvitationService } from "../lib/workspaces/invitations";
import { createShopRepository } from "../lib/workspaces/shops";
import { createTaskRepository } from "../lib/workspaces/tasks";
import { createTestDatabase } from "./helpers/database";

register(new URL("./helpers/next-server-loader.mjs", import.meta.url));
const baseURL = "http://localhost:3000";
type Identity = WorkspaceActor & { email: string; cookie: string };
type Home = Awaited<ReturnType<ReturnType<typeof createHomeRepository>["get"]>>;

test("PP-006 workspace home returns fresh, scoped summaries and only actions the signed-in actor can perform", async (t) => {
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
  const owner = await identity("home-owner");
  const operator = await identity("home-operator");
  const reviewer = await identity("home-reviewer");
  const stranger = await identity("home-other-seller");
  const admin = await identity("home-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } });
  admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner);
  const otherWorkspace = await resolvePersonalWorkspace(database.prisma, stranger);
  const personalWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  await database.prisma.workspaceMembership.createMany({ data: [
    { workspaceId: workspace.id, userId: operator.id, role: "operator" },
    { workspaceId: workspace.id, userId: reviewer.id, role: "reviewer" },
    { workspaceId: otherWorkspace.id, userId: operator.id, role: "operator" },
  ] });
  const home = createHomeRepository(database.prisma, { now: () => new Date("2026-12-01T12:00:00Z") });
  const drafts = createDraftRepository(database.prisma);
  const shops = createShopRepository(database.prisma);
  const tasks = createTaskRepository(database.prisma);
  const approvals = createApprovalRepository(database.prisma);
  const resources = createResourceRepository(database.prisma);
  const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async () => { throw new Error("Home fixtures must not send invitation emails."); } });
  const homeRoute = await import("../app/api/workspaces/[workspaceId]/home/route");
  const milestoneRoute = await import("../app/api/workspaces/[workspaceId]/milestone/route");
  const shopRoute = await import("../app/api/workspaces/[workspaceId]/shops/route");
  const draftRoute = await import("../app/api/workspaces/[workspaceId]/listings/route");
  const draftDetail = await import("../app/api/workspaces/[workspaceId]/listings/[id]/route");
  const taskDetail = await import("../app/api/workspaces/[workspaceId]/tasks/[id]/route");
  const approvalDetail = await import("../app/api/workspaces/[workspaceId]/approvals/[id]/route");
  const sellerShops = await import("../app/api/seller/[resource]/route");
  function request(method: string, actor?: Identity, body?: unknown, path = `/api/workspaces/${workspace.id}/home`, origin = baseURL) {
    return new Request(`${baseURL}${path}`, {
      method, headers: { origin, ...(actor ? { cookie: actor.cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }
  async function getHome(actor?: Identity, workspaceId = workspace.id) {
    const response = await homeRoute.GET(request("GET", actor, undefined, `/api/workspaces/${workspaceId}/home`), { params: Promise.resolve({ workspaceId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response;
  }
  async function createShop(actor: Identity, input: unknown, origin = baseURL) {
    return shopRoute.POST(request("POST", actor, input, `/api/workspaces/${workspace.id}/shops`, origin), { params: Promise.resolve({ workspaceId: workspace.id }) });
  }
  async function milestone(actor: Identity, input: unknown, origin = baseURL) {
    return milestoneRoute.PATCH(request("PATCH", actor, input, `/api/workspaces/${workspace.id}/milestone`, origin), { params: Promise.resolve({ workspaceId: workspace.id }) });
  }
  async function listingVersion(id: string) { return (await database.prisma.listing.findUniqueOrThrow({ where: { id } })).titleVersion; }
  let listingId: string;
  let shopId: string;
  let milestoneTaskId: string;
  let correctionTaskId: string;
  let overdueTaskId: string;
  let foreignTaskId: string;
  let reviewerRequestId: string;
  let ownerTieRequestId: string;

  await t.test("empty owner home offers draft and shop actions, then reloads saved draft and shop from real APIs", async () => {
    const emptyResponse = await getHome(owner);
    assert.equal(emptyResponse.status, 200);
    const empty = await emptyResponse.json() as Home;
    assert.equal(empty.isEmpty, true);
    assert.deepEqual(empty.recentDrafts, []);
    assert.deepEqual(empty.shops, []);
    assert.deepEqual(empty.attention, []);
    assert.equal(empty.milestone, null);
    assert.equal(empty.permissions.canCreateDraft, true);
    assert.equal(empty.permissions.canManageShop, true);
    assert.equal(empty.counts.listings, 0);
    assert.equal(empty.counts.shops, 0);
    const createdDraft = await draftRoute.POST(request("POST", owner, { title: "T-Rex nursery print" }), { params: Promise.resolve({ workspaceId: workspace.id }) });
    assert.equal(createdDraft.status, 201);
    listingId = (await createdDraft.json()).record.id;
    const createdShop = await createShop(owner, { name: "Owner private shop preview" });
    assert.equal(createdShop.status, 201);
    shopId = (await createdShop.json()).record.id;
    const refreshed = await (await getHome(owner)).json() as Home;
    assert.equal(refreshed.isEmpty, false);
    assert.equal(refreshed.counts.listings, 1);
    assert.equal(refreshed.counts.drafts, 1);
    assert.equal(refreshed.counts.shops, 1);
    assert.ok(refreshed.recentDrafts.some((entry) => entry.id === listingId && entry.title === "T-Rex nursery print"));
    assert.ok(refreshed.shops.some((entry) => entry.id === shopId && entry.name === "Owner private shop preview"));
    const stored = await database.prisma.shop.findUniqueOrThrow({ where: { id: shopId } });
    assert.equal(stored.ownerId, owner.id);
    assert.equal(stored.workspaceId, workspace.id);
  });

  await t.test("shop-first Home becomes returning Home, while an assigned Operator creates only in the shared workspace", async () => {
    // The Reviewer's personal workspace is still empty: another workspace's
    // activity must not decide whether this workspace is in its first run.
    const shopFirstOwner = reviewer;
    const shopFirstReviewer = owner;
    const shopFirstWorkspace = await resolvePersonalWorkspace(database.prisma, shopFirstOwner);
    await database.prisma.workspaceMembership.createMany({ data: [
      { workspaceId: shopFirstWorkspace.id, userId: operator.id, role: "operator" },
      { workspaceId: shopFirstWorkspace.id, userId: shopFirstReviewer.id, role: "reviewer" },
    ] });
    const empty = await (await getHome(shopFirstOwner, shopFirstWorkspace.id)).json() as Home;
    assert.equal(empty.isEmpty, true);
    assert.deepEqual(empty.counts, { listings: 0, drafts: 0, approvals: 0, tasks: 0, shops: 0, orders: 0, connections: 0 });
    assert.deepEqual(empty.recentDrafts, []);
    assert.deepEqual(empty.shops, []);
    assert.deepEqual(empty.attention, []);
    assert.equal(empty.milestone, null);
    assert.deepEqual(empty.permissions, { canCreateDraft: true, canManageShop: true, canManageMilestone: true, canViewWork: true });

    const shopPath = `/api/workspaces/${shopFirstWorkspace.id}/shops`;
    const createdShop = await shopRoute.POST(request("POST", shopFirstOwner, { name: "Shop-first private local shop" }, shopPath), { params: Promise.resolve({ workspaceId: shopFirstWorkspace.id }) });
    assert.equal(createdShop.status, 201);
    const firstShopId = (await createdShop.json()).record.id;
    const shopOnly = await (await getHome(shopFirstOwner, shopFirstWorkspace.id)).json() as Home;
    assert.equal(shopOnly.isEmpty, false);
    assert.equal(shopOnly.counts.shops, 1);
    assert.equal(shopOnly.counts.drafts, 0);
    assert.deepEqual(shopOnly.recentDrafts, []);
    assert.deepEqual(shopOnly.shops, [{ id: firstShopId, name: "Shop-first private local shop" }]);
    assert.equal(shopOnly.permissions.canCreateDraft, true);

    const operatorEmpty = await (await getHome(operator, shopFirstWorkspace.id)).json() as Home;
    assert.equal(operatorEmpty.isEmpty, true, "An owner's private shop must not select the Operator's visible Home state");
    assert.equal(operatorEmpty.permissions.canCreateDraft, true);
    assert.equal(operatorEmpty.permissions.canManageShop, false);
    assert.deepEqual(operatorEmpty.shops, []);
    for (const key of ["shops", "orders", "connections"]) assert.equal(Object.hasOwn(operatorEmpty.counts, key), false);
    assert.ok(!JSON.stringify(operatorEmpty).includes("Shop-first private local shop"));

    const draftPath = `/api/workspaces/${shopFirstWorkspace.id}/listings`;
    const createdDraft = await draftRoute.POST(request("POST", operator, { title: "Shared first-run draft" }, draftPath), { params: Promise.resolve({ workspaceId: shopFirstWorkspace.id }) });
    assert.equal(createdDraft.status, 201);
    const firstDraftId = (await createdDraft.json()).record.id;
    const stored = await database.prisma.listing.findUniqueOrThrow({ where: { id: firstDraftId } });
    assert.equal(stored.workspaceId, shopFirstWorkspace.id);
    assert.equal(stored.ownerId, shopFirstOwner.id);
    const operatorReturning = await (await getHome(operator, shopFirstWorkspace.id)).json() as Home;
    assert.equal(operatorReturning.isEmpty, false);
    assert.equal(operatorReturning.counts.drafts, 1);
    assert.equal(operatorReturning.recentDrafts[0]?.id, firstDraftId);
    assert.equal((await home.get(operator, personalWorkspace.id)).counts.drafts, 0);
    assert.equal((await home.get(owner, workspace.id)).counts.drafts, 1);

    const approval = await approvals.request(shopFirstOwner, shopFirstWorkspace.id, firstDraftId, { titleVersion: stored.titleVersion, approverId: shopFirstReviewer.id, dueDate: "2026-12-02", changeSummary: "Review this first shared draft." });
    const reviewerHome = await (await getHome(shopFirstReviewer, shopFirstWorkspace.id)).json() as Home;
    assert.equal(reviewerHome.isEmpty, false);
    assert.equal(reviewerHome.permissions.canCreateDraft, false);
    assert.equal(reviewerHome.permissions.canManageShop, false);
    assert.equal(reviewerHome.counts.approvals, 1);
    assert.deepEqual(reviewerHome.attention.map(({ id, href }) => [id, href]), [[approval.id, `/workspaces/${shopFirstWorkspace.id}/approvals/${approval.id}`]]);
    const detailContext = { params: Promise.resolve({ workspaceId: shopFirstWorkspace.id, id: firstDraftId }) };
    const detailPath = `${draftPath}/${firstDraftId}`;
    assert.equal((await draftDetail.GET(request("GET", shopFirstReviewer, undefined, detailPath), detailContext)).status, 200);
    assert.equal((await draftDetail.PATCH(request("PATCH", shopFirstReviewer, { title: "Denied reviewer edit" }, detailPath), detailContext)).status, 403);
    assert.equal((await draftDetail.GET(request("GET", stranger, undefined, detailPath), detailContext)).status, 403);
    assert.equal((await getHome(stranger, shopFirstWorkspace.id)).status, 403);
    const unrelated = await home.get(stranger, otherWorkspace.id);
    assert.ok(!JSON.stringify(unrelated).includes("Shared first-run draft"));
    assert.ok(!JSON.stringify(unrelated).includes("Shop-first private local shop"));
    assert.equal((await database.prisma.listing.findUniqueOrThrow({ where: { id: firstDraftId } })).title, "Shared first-run draft");
  });

  await t.test("counts include all105 drafts while recent previews remain bounded and another workspace stays isolated", async () => {
    const data = Array.from({ length: 104 }, (_, index) => ({ id: randomUUID(), ownerId: owner.id, workspaceId: workspace.id, title: `Bulk home draft ${index}`, status: "draft" }));
    await database.prisma.listing.createMany({ data });
    await database.prisma.listingTitleVersion.createMany({ data: data.map((entry) => ({ listingId: entry.id, workspaceId: workspace.id, titleVersion: 1, title: entry.title, actorId: owner.id, actorName: "home-owner" })) });
    for (let index = 0; index < 3; index++) await drafts.create(stranger, otherWorkspace.id, { title: `Other workspace private draft ${index}` });
    for (let index = 0; index < 6; index++) await shops.create(owner, workspace.id, { name: `Other owner-only shop ${index}` });
    await resources.create(owner, "orders", { shopId, listingId, reference: "PRIVATE home buyer/order reference" });
    await resources.create(owner, "connections", { shopId, marketplace: "etsy", externalShopId: "PRIVATE home external shop identifier" });
    const snapshot = await home.get(owner, workspace.id);
    assert.equal(snapshot.counts.listings, 105);
    assert.equal(snapshot.counts.drafts, 105);
    assert.equal(snapshot.recentDrafts.length, 6);
    assert.equal(snapshot.counts.shops, 7);
    assert.equal(snapshot.shops.length, 5);
    assert.equal(snapshot.counts.orders, 1);
    assert.equal(snapshot.counts.connections, 1);
    assert.ok(!JSON.stringify(snapshot).includes("Other workspace private draft"));
    assert.equal((await home.get(stranger, otherWorkspace.id)).counts.drafts, 3);
  });

  await t.test("launch milestone is explicitly selected rather than inferred from the earliest due task", async () => {
    const selected = await tasks.create(owner, workspace.id, { checklistSourceId: "16.03", title: "Internal launch milestone for work members", expectedEvidence: "A launch handoff.", evidenceRequired: false, dueDate: "2026-12-31", assigneeId: operator.id, listingId });
    milestoneTaskId = selected.id;
    await tasks.create(owner, workspace.id, { checklistSourceId: "04.08", title: "An unrelated urgent owner task", expectedEvidence: "An owner note.", evidenceRequired: false, dueDate: "2026-11-25", assigneeId: owner.id, listingId });
    assert.equal((await home.get(owner, workspace.id)).milestone, null);
    assert.equal(await database.prisma.workspaceLaunchMilestone.count(), 0);
    const options = await milestoneRoute.GET(request("GET", owner), { params: Promise.resolve({ workspaceId: workspace.id }) });
    assert.equal(options.status, 200);
    assert.ok((await options.json()).tasks.some((entry: { id: string }) => entry.id === milestoneTaskId));
    const response = await milestone(owner, { taskId: milestoneTaskId });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).milestone.taskId, milestoneTaskId);
    assert.equal((await home.get(operator, workspace.id)).milestone?.taskId, milestoneTaskId);
    await tasks.complete(operator, workspace.id, selected.id, { version: selected.version, evidence: "Launch handoff recorded." });
    const completed = (await home.get(owner, workspace.id)).milestone;
    assert.equal(completed?.taskId, milestoneTaskId);
    assert.equal(completed?.status, "completed");
    assert.equal((await milestone(owner, { taskId: null })).status, 200);
    assert.equal((await home.get(owner, workspace.id)).milestone, null);
    assert.equal((await milestone(owner, { taskId: milestoneTaskId })).status, 200);
  });

  await t.test("owner attention contains an actionable approval once and moves requested changes to the Operator", async () => {
    const pending = await approvals.request(operator, workspace.id, listingId, { titleVersion: await listingVersion(listingId), dueDate: "2026-12-02", changeSummary: "Review the T-Rex nursery title." });
    correctionTaskId = pending.taskId;
    const ownerHome = await home.get(owner, workspace.id);
    assert.equal(ownerHome.counts.approvals, 1);
    assert.equal(ownerHome.attention.filter((entry) => entry.kind === "approval" && entry.id === pending.id).length, 1);
    assert.ok(!ownerHome.attention.some((entry) => entry.kind === "task" && entry.id === pending.taskId));
    assert.equal((await home.get(operator, workspace.id)).counts.approvals, 0);
    await approvals.decide(owner, workspace.id, pending.id, { titleVersion: pending.titleVersion, decision: "changes_requested", reason: "Please clarify that this is nursery wall art." });
    const after = await home.get(owner, workspace.id);
    assert.equal(after.counts.approvals, 0);
    assert.ok(!after.attention.some((entry) => entry.id === pending.id || entry.id === pending.taskId));
    const operatorHome = await home.get(operator, workspace.id);
    assert.ok(operatorHome.attention.some((entry) => entry.kind === "task" && entry.id === correctionTaskId && entry.status === "blocked"));
  });

  await t.test("assigned attention is ordered by real calendar dates, then kind and ID, with no cross-workspace rows", async () => {
    const makeTask = (title: string, dueDate: string | null, actor = operator.id) => tasks.create(owner, workspace.id, { checklistSourceId: "01.07", title, expectedEvidence: "A task note.", evidenceRequired: false, dueDate, assigneeId: actor, listingId });
    const overdue = await makeTask("Operator overdue action", "2026-11-30");
    overdueTaskId = overdue.id;
    const today = await makeTask("Operator due today action", "2026-12-01");
    const future = await makeTask("Operator future action", "2026-12-03");
    const undated = await makeTask("Operator undated action", null);
    const ordered = await home.get(operator, workspace.id);
    assert.deepEqual(ordered.attention.map((entry) => entry.id), [overdue.id, today.id, correctionTaskId, future.id, undated.id]);
    assert.equal(ordered.attention[0].overdue, true);
    assert.equal(ordered.attention[1].overdue, false);
    assert.equal(ordered.attention.at(-1)?.dueDate, null);
    const tieA = await makeTask("Same date action A", "2026-12-01");
    const tieB = await makeTask("Same date action B", "2026-12-01");
    assert.deepEqual((await home.get(operator, workspace.id)).attention.filter((entry) => entry.dueDate === "2026-12-01").map((entry) => entry.id), [today.id, tieA.id, tieB.id].sort());
    const foreignDraft = await database.prisma.listing.findFirstOrThrow({ where: { workspaceId: otherWorkspace.id } });
    const foreignTask = await tasks.create(stranger, otherWorkspace.id, { checklistSourceId: "01.07", title: "Foreign workspace urgent action", expectedEvidence: "An unrelated note.", evidenceRequired: false, dueDate: "2026-11-20", assigneeId: operator.id, listingId: foreignDraft.id });
    foreignTaskId = foreignTask.id;
    assert.ok(!(await home.get(operator, workspace.id)).attention.some((entry) => entry.id === foreignTaskId));
    assert.ok((await home.get(operator, otherWorkspace.id)).attention.some((entry) => entry.id === foreignTaskId));
    const ownerTieDraft = await drafts.create(operator, workspace.id, { title: "Owner approval and task on the same date" });
    const ownerApproval = await approvals.request(operator, workspace.id, ownerTieDraft.id, { titleVersion: await listingVersion(ownerTieDraft.id), dueDate: "2026-12-01", changeSummary: "Same-date action ordering." });
    ownerTieRequestId = ownerApproval.id;
    const ownerTask = await makeTask("Owner task on approval date", "2026-12-01", owner.id);
    assert.deepEqual((await home.get(owner, workspace.id)).attention.filter((entry) => entry.dueDate === "2026-12-01").map((entry) => [entry.kind, entry.id]), [["approval", ownerApproval.id], ["task", ownerTask.id]]);
  });

  await t.test("attention preview is bounded while its actionable count includes every matching row", async () => {
    for (let index = 0; index < 10; index++) await tasks.create(owner, workspace.id, { checklistSourceId: "01.07", title: `Additional operator action ${index}`, expectedEvidence: "A note.", evidenceRequired: false, dueDate: `2026-12-${String(index + 4).padStart(2, "0")}`, assigneeId: operator.id, listingId });
    const snapshot = await home.get(operator, workspace.id);
    assert.equal(snapshot.attention.length, 8);
    assert.equal(snapshot.attentionCount, 17);
    assert.ok(snapshot.attention.every((entry) => entry.dueDate !== null));
    assert.equal(snapshot.counts.tasks, await database.prisma.workspaceTask.count({ where: { workspaceId: workspace.id } }));
  });

  await t.test("Reviewer home exposes only draft data and a currently named actionable approval", async () => {
    await drafts.update(operator, workspace.id, listingId, { title: "T-Rex nursery wall art" });
    const named = await approvals.request(owner, workspace.id, listingId, { titleVersion: await listingVersion(listingId), approverId: reviewer.id, dueDate: "2026-12-02", changeSummary: "Owner explicitly authorises the Reviewer." });
    reviewerRequestId = named.id;
    const ownerHome = await home.get(owner, workspace.id);
    const custody = ownerHome.attention.filter((entry) => entry.kind === "task" && entry.id === named.taskId);
    assert.equal(custody.length, 1);
    assert.equal(custody[0].href, `/workspaces/${workspace.id}/approvals/${named.id}`);
    assert.equal(custody[0].status, "open");
    assert.equal((await approvals.get(owner, workspace.id, named.id)).canDecide, false);
    await resources.create(owner, "listings", { title: "PRIVATE active listing excluded from delegated summaries", status: "active" });
    const result = await getHome(reviewer);
    assert.equal(result.status, 200);
    const snapshot = await result.json() as Home;
    assert.deepEqual(snapshot.permissions, { canCreateDraft: false, canManageShop: false, canManageMilestone: false, canViewWork: false });
    for (const key of ["tasks", "shops", "orders", "connections"]) assert.equal(Object.hasOwn(snapshot.counts, key), false);
    assert.equal(snapshot.counts.approvals, 1);
    assert.equal(snapshot.counts.listings, await database.prisma.listing.count({ where: { workspaceId: workspace.id, status: "draft" } }));
    assert.deepEqual(snapshot.attention.map((entry) => [entry.kind, entry.id]), [["approval", named.id]]);
    assert.equal(snapshot.milestone, null);
    assert.deepEqual(snapshot.shops, []);
    for (const secret of ["Owner private shop preview", "PRIVATE home buyer/order reference", "PRIVATE home external shop identifier", "Internal launch milestone", "PRIVATE active listing", "An unrelated urgent owner task"]) assert.ok(!JSON.stringify(snapshot).includes(secret));
    const operatorHome = await home.get(operator, workspace.id);
    for (const key of ["shops", "orders", "connections"]) assert.equal(Object.hasOwn(operatorHome.counts, key), false);
    assert.deepEqual(operatorHome.shops, []);
    assert.equal(operatorHome.counts.listings, operatorHome.counts.drafts);
    assert.equal((await draftDetail.GET(request("GET", reviewer), { params: Promise.resolve({ workspaceId: workspace.id, id: listingId }) })).status, 200);
  });

  await t.test("new requests recheck current assignment and explicit approval authority", async () => {
    const task = await tasks.get(owner, workspace.id, overdueTaskId);
    const reassigned = await tasks.update(owner, workspace.id, task.id, { version: task.version, assigneeId: owner.id });
    assert.ok(!(await home.get(operator, workspace.id)).attention.some((entry) => entry.id === task.id));
    assert.ok((await home.get(owner, workspace.id)).attention.some((entry) => entry.id === task.id));
    await tasks.update(owner, workspace.id, task.id, { version: reassigned.version, assigneeId: operator.id });
    await approvals.authorizeApprover(owner, workspace.id, reviewerRequestId, { approverId: owner.id });
    assert.equal((await home.get(reviewer, workspace.id)).counts.approvals, 0);
    assert.deepEqual((await home.get(reviewer, workspace.id)).attention, []);
    await approvals.authorizeApprover(owner, workspace.id, reviewerRequestId, { approverId: reviewer.id });
    assert.equal((await home.get(reviewer, workspace.id)).counts.approvals, 1);
    await database.prisma.workspaceMembership.update({ where: { workspaceId_userId: { workspaceId: workspace.id, userId: reviewer.id } }, data: { role: "operator" } });
    const roleChanged = await home.get(reviewer, workspace.id);
    assert.equal(roleChanged.counts.approvals, 0);
    assert.ok(!roleChanged.attention.some((entry) => entry.id === reviewerRequestId));
    assert.equal(roleChanged.permissions.canViewWork, true);
    await database.prisma.workspaceMembership.update({ where: { workspaceId_userId: { workspaceId: workspace.id, userId: reviewer.id } }, data: { role: "reviewer" } });
  });

  await t.test("only the owner can set up shops or choose a valid milestone, and legacy shop writes remain personal", async () => {
    for (const actor of [operator, reviewer, stranger, admin]) {
      assert.equal((await createShop(actor, { name: "Denied shared shop" })).status, 403);
      assert.equal((await shopRoute.GET(request("GET", actor), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 403);
      assert.equal((await milestone(actor, { taskId: milestoneTaskId })).status, 403);
      assert.equal((await milestoneRoute.GET(request("GET", actor), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 403);
    }
    for (const body of [{ name: "Forged owner", ownerId: operator.id }, { name: "Forged workspace", workspaceId: otherWorkspace.id }, { name: " " }, { name: "N".repeat(121) }]) assert.equal((await createShop(owner, body)).status, 400);
    for (const body of [{ taskId: "" }, { taskId: milestoneTaskId, ownerId: owner.id }, { taskId: milestoneTaskId, workspaceId: otherWorkspace.id }]) assert.equal((await milestone(owner, body)).status, 400);
    assert.ok([403, 404].includes((await milestone(owner, { taskId: foreignTaskId })).status));
    assert.equal((await createShop(owner, { name: "Cross-origin" }, "https://untrusted.example.test")).status, 403);
    assert.equal((await milestone(owner, { taskId: milestoneTaskId }, "https://untrusted.example.test")).status, 403);
    const policyDenied = (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 403);
    await assert.rejects(home.setMilestone({ ...operator, role: "owner" }, workspace.id, { taskId: milestoneTaskId }), policyDenied);
    await assert.rejects(shops.create({ id: "not-a-session-user", role: "seller", emailVerified: true }, workspace.id, { name: "Raw actor" }), policyDenied);
    const ownShop = await sellerShops.POST(request("POST", operator, { name: "Operator personal shop retained", workspaceId: workspace.id }, "/api/seller/shops"), { params: Promise.resolve({ resource: "shops" }) });
    assert.equal(ownShop.status, 201);
    const id = (await ownShop.json()).record.id;
    assert.equal((await database.prisma.shop.findUniqueOrThrow({ where: { id } })).workspaceId, personalWorkspace.id);
    assert.equal((await home.get(owner, workspace.id)).counts.shops, 7);
  });

  await t.test("revocation denies the next home and direct resource request without affecting another or personal workspace", async () => {
    assert.equal((await getHome(operator)).status, 200);
    assert.equal((await getHome(admin)).status, 403);
    assert.equal((await getHome(stranger)).status, 403);
    assert.equal((await getHome(undefined)).status, 401);
    await invitations.revoke(owner, workspace.id, operator.id);
    assert.equal((await getHome(operator)).status, 403);
    assert.equal((await draftDetail.GET(request("GET", operator), { params: Promise.resolve({ workspaceId: workspace.id, id: listingId }) })).status, 403);
    assert.equal((await taskDetail.GET(request("GET", operator), { params: Promise.resolve({ workspaceId: workspace.id, id: overdueTaskId }) })).status, 403);
    assert.equal((await approvalDetail.GET(request("GET", operator), { params: Promise.resolve({ workspaceId: workspace.id, id: ownerTieRequestId }) })).status, 403);
    assert.equal((await getHome(operator, otherWorkspace.id)).status, 200);
    assert.equal((await getHome(operator, personalWorkspace.id)).status, 200);
    assert.equal((await home.get(operator, personalWorkspace.id)).counts.shops, 1);
  });
});

test("PP-006 milestone migration preserves PP-005 workspace records and matches the declared Prisma schema", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261201190000_listing_title_approvals" });
  t.after(() => database.close());
  await database.pool.query('INSERT INTO "user" (id,name,email,"emailVerified",role) VALUES ($1,$1,$2,true,\'seller\')', ["legacy-home-owner", "legacy-home-owner@example.test"]);
  await database.pool.query("INSERT INTO workspaces (id,owner_id,name) VALUES ('legacy-home-workspace','legacy-home-owner','Existing home workspace')");
  await database.pool.query("INSERT INTO listings (id,owner_id,workspace_id,title) VALUES ('legacy-home-listing','legacy-home-owner','legacy-home-workspace','Existing home draft')");
  await database.pool.query("INSERT INTO workspace_tasks (id,workspace_id,listing_id,creator_id,title,expected_evidence,checklist_source_id) VALUES ('legacy-home-task','legacy-home-workspace','legacy-home-listing','legacy-home-owner','Existing task','A note','01.07')");
  const before = (await database.pool.query("SELECT id,workspace_id,listing_id,title,status,created_at::text,updated_at::text FROM workspace_tasks")).rows;
  await database.migrate();
  assert.deepEqual((await database.pool.query("SELECT id,workspace_id,listing_id,title,status,created_at::text,updated_at::text FROM workspace_tasks")).rows, before);
  assert.equal(await database.prisma.workspaceLaunchMilestone.count(), 0);
  const home = createHomeRepository(database.prisma);
  const actor = { id: "legacy-home-owner", role: "seller", emailVerified: true };
  assert.equal((await home.get(actor, "legacy-home-workspace")).milestone, null);
  const selected = await home.setMilestone(actor, "legacy-home-workspace", { taskId: "legacy-home-task" });
  assert.equal(selected.milestone?.taskId, "legacy-home-task");
  assert.equal((await database.prisma.workspaceLaunchMilestone.findUniqueOrThrow({ where: { workspaceId: "legacy-home-workspace" } })).selectedById, actor.id);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], {
    cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true,
  });
});
