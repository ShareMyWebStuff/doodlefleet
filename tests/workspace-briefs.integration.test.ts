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
import { normalizeBriefContent, safeBriefUrl } from "../lib/workspaces/brief-policy";
import { createBriefService } from "../lib/workspaces/briefs";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createInvitationService } from "../lib/workspaces/invitations";
import { createTaskRepository } from "../lib/workspaces/tasks";
import { createTestDatabase } from "./helpers/database";

register(new URL("./helpers/next-server-loader.mjs", import.meta.url));
const baseURL = "http://localhost:3000";
type Identity = WorkspaceActor & { email: string; cookie: string };
type Brief = Awaited<ReturnType<ReturnType<typeof createBriefService>["get"]>>;
type Version = NonNullable<Brief["selectedVersion"]>;
const statusError = (status: number) => (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === status);
const json = (value: unknown) => JSON.parse(JSON.stringify(value));
const content = {
  intendedBuyers: "UK parents and gift buyers furnishing a young child's nursery.",
  purchaseOccasions: "A new baby, nursery refresh and birthday gifts.",
  positioningReason: "A calm, coordinated set of friendly nursery characters with clear print choices.",
  initialChannels: "Etsy UK; no paid advertising at launch.",
  deliveryCountries: "United Kingdom initially.",
  marketReasons: "A focused UK delivery offer makes the first three print listings manageable.",
  proposedName: "CosyHousePrints",
  voice: "Warm, clear, reassuring and playful without promising developmental benefits.",
  palette: "Muted cool blue, sage green and cream.",
  visualReferences: "Soft-edged hand drawn characters, uncluttered backgrounds and generous cream space.",
};
const rangeInput = {
  description: "A provisional A4 and A3 nursery art print; these are planning notes rather than a live marketplace offer.",
  launchPriority: 1, formats: "Unframed A4 and A3 print", variants: "Cream or sage background",
  rationale: "Offer a friendly focal point and coordinate with the other two nursery prints.",
  salesChannels: "Etsy UK", deliveryCountries: "United Kingdom", listingId: null,
};

test("brief drafts allow missing creative details while rejecting unsafe or forged source fields", () => {
  const incomplete = normalizeBriefContent({ proposedName: "  CosyHousePrints  ", palette: "" });
  assert.equal(incomplete.proposedName, "CosyHousePrints");
  assert.equal(incomplete.palette, null);
  assert.equal(incomplete.intendedBuyers, null);
  assert.throws(() => normalizeBriefContent({ palette: "x".repeat(4001) }), statusError(400));
  assert.throws(() => normalizeBriefContent({ checkerId: "forged-checker" }), statusError(400));
  assert.equal(safeBriefUrl(null), null);
  assert.equal(safeBriefUrl("https://example.test/comparable?format=A4"), "https://example.test/comparable?format=A4");
  for (const url of ["javascript:alert(1)", "data:text/html,unsafe", "/relative-source", "https://user:password@example.test/source", "https://example.test/line\nsource"]) {
    assert.throws(() => safeBriefUrl(url), statusError(400));
  }
});

test("PP-009 preserves PP-008 accepted terms and all earlier workspace records during additive migration", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202010000_service_plan_agreements" });
  t.after(() => database.close());
  const enquiryId = "f9000000-0000-4000-8000-000000000001";
  await database.pool.query('INSERT INTO "user" (id,name,email,role,"emailVerified") VALUES (\'legacy-brief-owner\',\'Legacy brief owner\',\'legacy-brief-owner@example.test\',\'seller\',true),(\'legacy-brief-representative\',\'Legacy representative\',\'legacy-brief-representative@example.test\',\'seller\',true)');
  await database.pool.query("INSERT INTO workspaces (id,owner_id,name) VALUES ('legacy-brief-workspace','legacy-brief-owner','CosyHousePrints existing workspace')");
  await database.pool.query("INSERT INTO listings (id,owner_id,workspace_id,title,created_at,updated_at) VALUES ('legacy-brief-listing','legacy-brief-owner','legacy-brief-workspace','Existing T-Rex nursery print','2026-11-29T01:02:03.123456Z','2026-11-29T01:02:03.654321Z')");
  await database.pool.query("INSERT INTO workspace_tasks (id,workspace_id,listing_id,creator_id,assignee_id,checklist_source_id,title,expected_evidence,evidence_required,created_at) VALUES ('legacy-brief-task','legacy-brief-workspace','legacy-brief-listing','legacy-brief-owner','legacy-brief-owner','01.07','Existing artwork task','Existing artwork reference',true,'2026-11-29T01:03:00.123456Z')");
  await database.pool.query("INSERT INTO shop_enquiries (id,name,email,stage,message,created_at) VALUES ($1,'Legacy merchant','legacy-brief-owner@example.test','starting','The original public enquiry must remain unchanged.','2026-11-29T01:04:00.123456Z')", [enquiryId]);
  await database.pool.query("INSERT INTO enquiry_workflows (enquiry_id,status,version) VALUES ($1,'accepted',7)", [enquiryId]);
  await database.pool.query("INSERT INTO service_proposals (id,enquiry_id,summary,merchant_owner_name,merchant_owner_email,sent_at) VALUES ('legacy-brief-proposal',$1,'Original launch proposal','Legacy brief owner','legacy-brief-owner@example.test','2026-11-29T01:05:00Z')", [enquiryId]);
  await database.pool.query("INSERT INTO proposal_acceptances (proposal_id,evidence,actor_id,actor_name) VALUES ('legacy-brief-proposal','Existing intake acceptance','legacy-brief-representative','Legacy representative')");
  await database.pool.query("INSERT INTO service_engagements (id,enquiry_id,proposal_id,workspace_id,merchant_user_id,created_by_id,created_by_name) VALUES ('legacy-brief-engagement',$1,'legacy-brief-proposal','legacy-brief-workspace','legacy-brief-owner','legacy-brief-representative','Legacy representative')", [enquiryId]);
  await database.pool.query("INSERT INTO service_representative_grants (engagement_id,user_id) VALUES ('legacy-brief-engagement','legacy-brief-representative')");
  await database.pool.query("INSERT INTO service_plans (engagement_id) VALUES ('legacy-brief-engagement')");
  await database.pool.query("INSERT INTO service_plan_versions (engagement_id,version,status,terms,created_at,updated_at) VALUES ('legacy-brief-engagement',1,'accepted',$1::jsonb,'2026-11-29T01:06:00.123456Z','2026-11-29T01:07:00.654321Z')", [JSON.stringify({ package: "launch", listingAllowance: 3, revisionAllowance: 1, currency: "GBP", advertisingSpendLimitAmount: "0.00", goals: "The accepted commercial wording is not a creative brief." })]);
  await database.pool.query("INSERT INTO service_plan_submissions (engagement_id,version,actor_id,actor_name,evidence) VALUES ('legacy-brief-engagement',1,'legacy-brief-representative','Legacy representative','Original representative submission')");
  await database.pool.query("INSERT INTO service_plan_decisions (engagement_id,version,decision,actor_id,actor_name,evidence) VALUES ('legacy-brief-engagement',1,'accepted','legacy-brief-owner','Legacy brief owner','Original explicit merchant agreement')");
  await database.pool.query("UPDATE service_plans SET current_accepted_version=1 WHERE engagement_id='legacy-brief-engagement'");
  const tables = ["user", "workspaces", "listings", "workspace_tasks", "shop_enquiries", "enquiry_workflows", "service_proposals", "proposal_acceptances", "service_engagements", "service_representative_grants", "service_plans", "service_plan_versions", "service_plan_submissions", "service_plan_decisions"];
  // Compare every pre-existing column while permitting additive nullable metadata.
  const columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => row.column_name));
  async function snapshot() {
    const result: Record<string, unknown[]> = {};
    for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => ({ data: Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]])) })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return result;
  }
  const before = await snapshot();
  await database.migrate();
  assert.deepEqual(await snapshot(), before, "No earlier data, precision, ownership, accepted terms or task state may change.");
  assert.equal(await database.prisma.brandBrief.count(), 0, "Migration must not fabricate an approved brief from existing commercial terms.");
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});

test("PP-009 creative briefs use fresh workspace grants, immutable reviewed versions and separate task completion", async (t) => {
  const database = await createTestDatabase();
  const savedEnvironment = Object.fromEntries(["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"].map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => {
    await getDatabase().$disconnect();
    await database.close();
    for (const [key, value] of Object.entries(savedEnvironment)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  });
  const verificationEmails: AuthEmail[] = [];
  const invitationEmails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, trustRailwayProxy: true, sendEmail: async (email) => { verificationEmails.push(email); } });
  const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async (email) => { invitationEmails.push(email); } });
  let profile = 0;
  async function identity(name: string): Promise<Identity> {
    const email = `${name}@example.test`;
    // Separate browser profiles use distinct fixture edge IPs; keep the real
    // signup rate limiter enabled while creating six verified accounts.
    const ip = `192.0.2.${++profile}`;
    const signup = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, { method: "POST", headers: { origin: baseURL, "x-real-ip": ip, "content-type": "application/json" }, body: JSON.stringify({ name, email, password: "Workspace1234!", callbackURL: "/dashboard" }) }));
    assert.equal(signup.status, 200);
    const { user } = await signup.json();
    const link = verificationEmails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/)?.[0];
    assert.ok(link, "Verification email must be captured locally.");
    const verified = await auth.handler(new Request(link, { headers: { origin: baseURL, "x-real-ip": ip } }));
    assert.equal(verified.status, 302);
    const cookie = verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    assert.ok(cookie.includes("session_token="));
    return { id: user.id, email, role: "seller", emailVerified: true, cookie };
  }
  const owner = await identity("brief-owner");
  const operator = await identity("brief-operator");
  const reviewer = await identity("brief-reviewer");
  const otherReviewer = await identity("brief-other-reviewer");
  const stranger = await identity("brief-unrelated-seller");
  const admin = await identity("brief-platform-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner);
  await database.prisma.workspace.update({ where: { id: workspace.id }, data: { name: "CosyHousePrints" } });
  const otherWorkspace = await resolvePersonalWorkspace(database.prisma, stranger);
  const operatorWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  for (const [person, role] of [[operator, "operator"], [reviewer, "reviewer"], [otherReviewer, "reviewer"]] as const) {
    await invitations.invite(owner, workspace.id, person.email, role);
    const link = invitationEmails.findLast((message) => message.to === person.email)?.text.match(/https?:\/\/\S+/)?.[0];
    assert.ok(link, "Workspace invitation emails must stay local.");
    await invitations.accept(person, new URL(link).pathname.split("/").at(-1)!);
  }
  const drafts = createDraftRepository(database.prisma);
  const tasks = createTaskRepository(database.prisma);
  const listing = await drafts.create(operator, workspace.id, { title: "T-Rex nursery print" });
  const foreignListing = await drafts.create(stranger, otherWorkspace.id, { title: "Other workspace confidential art" });
  let clock = new Date("2026-12-01T12:00:00Z");
  const briefs = createBriefService({ database: database.prisma, now: () => clock });
  const collection = await import("../app/api/workspaces/[workspaceId]/briefs/route");
  const detail = await import("../app/api/workspaces/[workspaceId]/briefs/[briefId]/route");
  const taskDetail = await import("../app/api/workspaces/[workspaceId]/tasks/[id]/route");
  function request(method: string, actor?: Identity, body?: unknown, path = `/api/workspaces/${workspace.id}/briefs`, origin = baseURL) {
    return new Request(`${baseURL}${path}`, { method, headers: { origin, ...(actor ? { cookie: actor.cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  }
  async function list(actor?: Identity, workspaceId = workspace.id) {
    const response = await collection.GET(request("GET", actor, undefined, `/api/workspaces/${workspaceId}/briefs`), { params: Promise.resolve({ workspaceId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/); return response;
  }
  async function create(actor: Identity, input: unknown, workspaceId = workspace.id, origin = baseURL) {
    return collection.POST(request("POST", actor, input, `/api/workspaces/${workspaceId}/briefs`, origin), { params: Promise.resolve({ workspaceId }) });
  }
  async function get(actor: Identity | undefined, briefId: string, workspaceId = workspace.id, query = "") {
    const response = await detail.GET(request("GET", actor, undefined, `/api/workspaces/${workspaceId}/briefs/${briefId}${query}`), { params: Promise.resolve({ workspaceId, briefId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/); return response;
  }
  async function command(actor: Identity, briefId: string, input: unknown, workspaceId = workspace.id, origin = baseURL) {
    const response = await detail.PATCH(request("PATCH", actor, input, `/api/workspaces/${workspaceId}/briefs/${briefId}`, origin), { params: Promise.resolve({ workspaceId, briefId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/); return response;
  }
  async function state(briefId = briefIdMain, actor = operator) { return briefs.get(actor, workspace.id, briefId); }
  async function createComplete(title: string, actor = operator) {
    const created = await briefs.create(actor, workspace.id, { title });
    const id = created.id;
    let current = await state(id, actor);
    await briefs.saveDraft(actor, workspace.id, id, { editRevision: current.brief.editRevision, title, content });
    current = await state(id, actor);
    await briefs.saveRangeItem(actor, workspace.id, id, { ...rangeInput, editRevision: current.brief.editRevision, title: "Provisional nursery print" });
    return id;
  }
  async function submitToReviewer(briefId: string, scope = "All creative direction and provisional range items in this exact version.") {
    const current = await state(briefId);
    const submitted = await briefs.submit(operator, workspace.id, briefId, { editRevision: current.brief.editRevision, reviewerId: owner.id, scope, changeSummary: "Review the current creative direction and provisional range." });
    return briefs.authorizeReviewer(owner, workspace.id, briefId, { version: submitted.version, reviewerId: reviewer.id });
  }
  let briefIdMain: string;
  let trexId: string;
  let fontIssueId: string;
  let first: Version;
  let accepted: Version;

  await t.test("briefs require an actual workspace grant and no commercial plan is needed", async () => {
    assert.equal(await database.prisma.servicePlanVersion.count(), 0);
    assert.equal((await list(owner)).status, 200);
    assert.equal((await list(operator)).status, 200);
    assert.equal((await list(undefined)).status, 401);
    for (const actor of [stranger, admin]) {
      assert.equal((await list(actor)).status, 403);
      assert.equal((await create(actor, { title: "Denied brief" })).status, 403);
    }
    assert.equal((await create(reviewer, { title: "Reviewer cannot create" })).status, 403);
    assert.equal((await create(operator, { title: "Cross-site request" }, workspace.id, "https://untrusted.example.test")).status, 403);
    for (const extra of [{ ownerId: stranger.id }, { workspaceId: otherWorkspace.id }, { role: "owner" }]) {
      assert.equal((await create(operator, { title: "Forged authority", ...extra })).status, 400);
    }
    const response = await create(operator, { title: "CosyHousePrints UK nursery launch" });
    assert.equal(response.status, 201);
    briefIdMain = (await response.json()).record.id;
    const operatorState = await state();
    assert.equal(operatorState.brief.title, "CosyHousePrints UK nursery launch");
    assert.equal(operatorState.permissions.canEdit, true);
    assert.equal(operatorState.permissions.canAuthorize, false);
    assert.deepEqual(operatorState.options.reviewers.map((person) => person.id), [owner.id]);
    assert.ok((await state(briefIdMain, owner)).options.reviewers.some((person) => person.id === reviewer.id));
    assert.equal((await get(stranger, briefIdMain)).status, 403);
    assert.equal((await get(admin, briefIdMain)).status, 403);
    assert.equal((await get(reviewer, briefIdMain)).status, 403);
    assert.equal((await get(owner, briefIdMain, otherWorkspace.id)).status, 403);
    assert.equal((await get(undefined, briefIdMain)).status, 401);
  });

  await t.test("an Operator records a provisional three-print UK Etsy range without creating fake listings", async () => {
    let current = await state();
    const saved = await command(operator, briefIdMain, { action: "save", editRevision: current.brief.editRevision, title: current.brief.title, content });
    assert.equal(saved.status, 200);
    for (const [index, title] of ["T-Rex nursery print", "Rainbow nursery print", "Sleepy bear nursery print"].entries()) {
      current = await state();
      const response = await command(operator, briefIdMain, { action: "range", ...rangeInput, title, launchPriority: index + 1, editRevision: current.brief.editRevision });
      assert.equal(response.status, 200);
    }
    current = await state();
    assert.equal(current.rangeItems.length, 3);
    trexId = current.rangeItems.find((item) => item.title === "T-Rex nursery print")!.id;
    assert.ok(trexId);
    assert.ok(current.rangeItems.every((item) => item.listingId === null));
    assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), 1, "Planning a range must not create placeholder listings.");
    assert.equal(await database.prisma.servicePlanVersion.count(), 0);
    assert.equal(current.brief.content.initialChannels, content.initialChannels);
    assert.equal(current.brief.content.deliveryCountries, content.deliveryCountries);
  });

  await t.test("research distinguishes observations, comparables and assumptions while name checks use server provenance", async () => {
    for (const finding of [
      { type: "buyer_observation", basis: "evidence", statement: "Two recorded nursery gift buyers preferred calm colours and clear print-size choices.", source: "Recorded buyer conversations, 1 December 2026", url: null },
      { type: "comparable_product", basis: "evidence", statement: "A comparable UK Etsy nursery print offers A4 and A3 formats; this is an observation rather than a sales claim.", source: "Comparable public product page", url: "https://example.test/comparable-nursery-print" },
      { type: "competitor_observation", basis: "assumption", statement: "A warmer palette may help this collection feel more welcoming; conversion impact has not been tested.", source: "Creative hypothesis for later validation", url: null },
    ]) {
      const current = await state();
      await briefs.saveFinding(operator, workspace.id, briefIdMain, { ...finding, editRevision: current.brief.editRevision });
    }
    const before = await state();
    const check = { kind: "name", value: "CosyHousePrints", result: "Search observed no exact match in the checked sample; this is not legal clearance.", source: "UK business-name search checked manually", url: "https://example.test/observed-name-search" };
    const recorded = await briefs.recordNameCheck(operator, workspace.id, briefIdMain, { ...check, editRevision: before.brief.editRevision });
    assert.ok(recorded);
    let current = await state();
    assert.equal(current.findings.length, 3);
    assert.equal(current.findings.filter((finding) => finding.basis === "evidence").length, 2);
    assert.equal(current.findings.filter((finding) => finding.basis === "assumption").length, 1);
    assert.equal(current.nameChecks.length, 1);
    assert.equal(current.nameChecks[0].checkedById, operator.id);
    assert.ok(current.nameChecks[0].checkedByName);
    assert.equal(json(current.nameChecks[0].checkedAt), clock.toISOString());
    assert.ok(JSON.stringify(current.nameChecks).includes("not legal clearance"));
    for (const forged of [{ checkerId: owner.id }, { checkedAt: "2000-01-01T00:00:00Z" }, { actorId: owner.id }]) {
      assert.equal((await command(operator, briefIdMain, { action: "check", ...check, editRevision: current.brief.editRevision, ...forged })).status, 400);
    }
    current = await state();
    assert.equal(current.nameChecks.length, 1);
  });

  await t.test("an unresolved font licence remains owned operational work without an artificial task or legal assurance", async () => {
    const beforeTasks = await database.prisma.workspaceTask.count();
    const input = {
      requestKey: randomUUID(), rangeItemId: trexId, kind: "unresolved_right", title: "Font licence not supplied",
      assigneeId: owner.id, nextAction: "Owner to obtain the font licence and confirm the permitted commercial print use.", expectedEvidence: "A copy or stable reference to the applicable font licence and permitted use.",
    };
    const issue = await briefs.createIssue(operator, workspace.id, briefIdMain, input);
    fontIssueId = issue.id;
    const repeated = await briefs.createIssue(operator, workspace.id, briefIdMain, input);
    assert.equal(repeated.id, fontIssueId, "One request key must not duplicate the outstanding work.");
    const current = await state();
    assert.ok(current.issues.some((item) => item.id === fontIssueId));
    assert.equal(await database.prisma.workspaceTask.count(), beforeTasks, "An unlinked provisional item must not invent a PP-004 listing task.");
    assert.ok(JSON.stringify(current.issues).includes(owner.id));
    assert.ok(JSON.stringify(current.issues).includes("obtain the font licence"));
    assert.ok(!JSON.stringify(current).includes("legally cleared"));
  });

  await t.test("Operator submission defaults to Owner and Reviewer authority requires an explicit Owner action", async () => {
    const current = await state();
    const input = { editRevision: current.brief.editRevision, reviewerId: owner.id, scope: "The UK Etsy launch direction and the three provisional nursery prints.", changeSummary: "First creative review, with the font licence still unresolved." };
    await assert.rejects(briefs.submit(operator, workspace.id, briefIdMain, { ...input, reviewerId: reviewer.id }), statusError(403));
    first = await briefs.submit(operator, workspace.id, briefIdMain, input);
    assert.equal(first.version, 1);
    assert.equal(first.status, "pending");
    assert.equal(first.reviewer.id, owner.id);
    assert.equal(first.submittedBy.id, operator.id);
    assert.equal(first.snapshot.rangeItems.length, 3);
    assert.ok(JSON.stringify(first.snapshot.outstandingItems).includes("Font licence not supplied"));
    const repeat = await briefs.submit(operator, workspace.id, briefIdMain, input);
    assert.deepEqual(repeat, first, "A double-click must preserve the first immutable submission.");
    assert.equal((await get(reviewer, briefIdMain)).status, 403);
    assert.equal((await command(operator, briefIdMain, { action: "authorize", version: first.version, reviewerId: reviewer.id })).status, 403);
    first = await briefs.authorizeReviewer(owner, workspace.id, briefIdMain, { version: first.version, reviewerId: reviewer.id });
    assert.equal(first.reviewer.id, reviewer.id);
    assert.equal((await get(reviewer, briefIdMain)).status, 200);
    assert.equal((await get(otherReviewer, briefIdMain)).status, 403);
    const reviewerState = await briefs.get(reviewer, workspace.id, briefIdMain);
    assert.equal(reviewerState.permissions.canDecide, true);
    assert.equal(reviewerState.permissions.canEdit, false);
    assert.equal(reviewerState.permissions.canManageWork, false);
    assert.equal(reviewerState.permissions.canViewTasks, false);
    assert.deepEqual(reviewerState.options, { assignees: [], reviewers: [], drafts: [] });
    assert.ok(!JSON.stringify(reviewerState.options).includes(operator.email));
    for (const actor of [owner, operator, otherReviewer, stranger, admin]) {
      assert.equal((await command(actor, briefIdMain, { action: "decide", version: first.version, decision: "accepted", comments: "No decision grant." })).status, 403);
    }
  });

  await t.test("Reviewer requests a warmer palette and records the actual actor, comments and time", async () => {
    clock = new Date("2026-12-01T13:00:00Z");
    const comments = "Please use a warmer terracotta and honey palette while keeping cream space; retain the open font licence question.";
    const decision = await briefs.decide(reviewer, workspace.id, briefIdMain, { version: first.version, decision: "changes_requested", comments });
    assert.equal(decision.status, "changes_requested");
    assert.equal(decision.decision?.actorId, reviewer.id);
    assert.ok(decision.decision?.actorName);
    assert.equal(decision.decision?.comments, comments);
    assert.equal(json(decision.decision!.createdAt), clock.toISOString());
    assert.equal((await state()).currentAcceptedVersion, null);
    assert.equal((await state()).issues.find((issue) => issue.id === fontIssueId)?.status, "open");
    first = decision;
  });

  await t.test("the revised exact second version is accepted with prior feedback and unresolved work preserved on refresh", async () => {
    clock = new Date("2026-12-01T14:00:00Z");
    const current = await state();
    const saved = await command(operator, briefIdMain, { action: "save", editRevision: current.brief.editRevision, title: current.brief.title, content: { ...content, palette: "Warm terracotta, honey yellow and cream with soft sage accents." } });
    assert.equal(saved.status, 200);
    const submitted = await submitToReviewer(briefIdMain);
    assert.equal(submitted.version, 2);
    assert.ok(submitted.changesSincePrevious.some((change) => JSON.stringify(change).includes("Warm terracotta")));
    const response = await command(reviewer, briefIdMain, { action: "decide", version: submitted.version, decision: "accepted", comments: "Accepted this warmer three-print UK Etsy direction. The font licence is still an open action, not cleared by this review." });
    assert.equal(response.status, 200);
    accepted = (await response.json()).result;
    assert.equal(accepted.status, "accepted");
    const refreshed = await briefs.get(owner, workspace.id, briefIdMain);
    assert.equal(refreshed.currentAcceptedVersion?.version, 2);
    assert.equal(refreshed.currentAcceptedVersion?.snapshot.content.palette, "Warm terracotta, honey yellow and cream with soft sage accents.");
    assert.equal(refreshed.currentAcceptedVersion?.decision?.actorId, reviewer.id);
    assert.equal(refreshed.history.total, 2);
    const previous = await briefs.get(owner, workspace.id, briefIdMain, { version: 1 });
    assert.equal(previous.selectedVersion?.decision?.comments, first.decision?.comments);
    assert.equal(previous.selectedVersion?.snapshot.content.palette, content.palette);
    assert.ok(JSON.stringify(refreshed.currentAcceptedVersion?.snapshot.outstandingItems).includes("Font licence not supplied"));
    assert.equal(refreshed.issues.find((issue) => issue.id === fontIssueId)?.status, "open");
    const retry = await command(reviewer, briefIdMain, { action: "decide", version: 2, decision: "accepted", comments: "A retry must preserve the original decision comments." });
    assert.equal(retry.status, 200);
    assert.deepEqual((await retry.json()).result, accepted);
    assert.equal((await command(reviewer, briefIdMain, { action: "decide", version: 2, decision: "changes_requested", comments: "Conflicting retry" })).status, 409);
    await assert.rejects(briefs.authorizeReviewer(owner, workspace.id, briefIdMain, { version: 2, reviewerId: otherReviewer.id }), statusError(409));
    await assert.rejects(database.prisma.briefVersion.update({ where: { briefId_version: { briefId: briefIdMain, version: 2 } }, data: { snapshot: { title: "A direct write cannot replace accepted creative direction." } } }));
    assert.deepEqual(json((await briefs.get(owner, workspace.id, briefIdMain, { version: 2 })).selectedVersion), accepted);
    assert.equal(await database.prisma.servicePlanVersion.count(), 0);
  });

  await t.test("optional real draft links reuse normal PP-004 work and completing work never accepts a brief", async () => {
    let current = await state();
    const beforeTasks = await database.prisma.workspaceTask.count();
    const item = current.rangeItems.find((entry) => entry.id === trexId)!;
    await briefs.saveRangeItem(operator, workspace.id, briefIdMain, { ...rangeInput, id: item.id, title: item.title, editRevision: current.brief.editRevision, listingId: listing.id });
    const linked = await briefs.linkIssueTask(operator, workspace.id, briefIdMain, fontIssueId);
    assert.ok(linked);
    assert.equal(await database.prisma.workspaceTask.count(), beforeTasks + 1);
    await briefs.linkIssueTask(operator, workspace.id, briefIdMain, fontIssueId);
    assert.equal(await database.prisma.workspaceTask.count(), beforeTasks + 1, "Repeated linkage must reuse the same task.");
    const task = await database.prisma.workspaceTask.findFirstOrThrow({ where: { workspaceId: workspace.id, listingId: listing.id, title: "Font licence not supplied" } });
    assert.equal(task.kind, "checklist");
    assert.equal(task.assigneeId, owner.id);
    const taskResponse = await taskDetail.GET(request("GET", reviewer, undefined, `/api/workspaces/${workspace.id}/tasks/${task.id}`), { params: Promise.resolve({ workspaceId: workspace.id, id: task.id }) });
    assert.equal(taskResponse.status, 403);
    const pending = await submitToReviewer(briefIdMain);
    await tasks.complete(owner, workspace.id, task.id, { version: task.version, evidence: "Owner supplied a licence reference confirming the specific font and permitted print use." });
    current = await state();
    assert.equal(current.issues.find((issue) => issue.id === fontIssueId)?.status, "completed");
    assert.equal(current.selectedVersion?.status, "pending");
    assert.equal(current.currentAcceptedVersion?.version, 2, "Task completion must not change the accepted brief pointer.");
    assert.equal(current.selectedVersion?.version, pending.version);
    const reviewerState = await briefs.get(reviewer, workspace.id, briefIdMain);
    assert.ok(reviewerState.issues.every((issue) => issue.taskHref === null));
    const reviewerIssue = reviewerState.issues.find((issue) => issue.id === fontIssueId)!;
    assert.equal(reviewerIssue.evidence, null, "Brief review does not grant access to PP-004 task evidence.");
    assert.ok(!JSON.stringify(reviewerState).includes("Owner supplied a licence reference confirming the specific font and permitted print use."));
    assert.equal("completions" in reviewerIssue, false, "Do not expose the linked task's full completion history.");
    assert.equal((await briefs.get(owner, workspace.id, briefIdMain, { version: 2 })).selectedVersion?.snapshot.rangeItems.find((entry) => entry.id === trexId)?.listingId, null, "The old accepted range link remains immutable.");
  });

  await t.test("material edits supersede stale review forms while accepted snapshots stay exact and unchanged saves preserve review", async () => {
    let current = await state();
    const pending = current.selectedVersion!;
    await briefs.saveDraft(operator, workspace.id, briefIdMain, { editRevision: current.brief.editRevision, title: current.brief.title, content: current.brief.content });
    current = await state();
    assert.equal(current.selectedVersion?.status, "pending");
    assert.equal(current.brief.editRevision, pending.sourceRevision);
    await briefs.saveDraft(operator, workspace.id, briefIdMain, { editRevision: current.brief.editRevision, title: current.brief.title, content: { ...current.brief.content, voice: "An updated playful and warm voice requiring another explicit review." } });
    const before = await state();
    assert.equal(before.selectedVersion?.status, "superseded");
    assert.equal((await command(reviewer, briefIdMain, { action: "decide", version: pending.version, decision: "accepted", comments: "Stale open review form" })).status, 409);
    assert.equal((await state()).selectedVersion?.decision, null);
    assert.deepEqual(json((await briefs.get(owner, workspace.id, briefIdMain, { version: 2 })).selectedVersion), accepted);
    const stale = await command(operator, briefIdMain, { action: "save", editRevision: pending.sourceRevision, title: "Stale overwrite", content });
    assert.equal(stale.status, 409);
    assert.equal((await state()).brief.title, before.brief.title);
    assert.equal((await state()).brief.editRevision, before.brief.editRevision);
  });

  await t.test("concurrent submissions and decisions yield one immutable outcome with no duplicate history", async () => {
    const id = await createComplete("Concurrent nursery review");
    const current = await state(id);
    const input = { editRevision: current.brief.editRevision, reviewerId: owner.id, scope: "The exact provisional range.", changeSummary: "One review despite two submit requests." };
    const submissions = await Promise.all([briefs.submit(operator, workspace.id, id, input), briefs.submit(operator, workspace.id, id, input)]);
    assert.equal(submissions[0].version, submissions[1].version);
    assert.deepEqual(submissions[0], submissions[1]);
    assert.equal((await state(id)).history.total, 1);
    const results = await Promise.all([
      command(owner, id, { action: "decide", version: submissions[0].version, decision: "accepted", comments: "Accept current exact version." }),
      command(owner, id, { action: "decide", version: submissions[0].version, decision: "changes_requested", comments: "Request another palette revision." }),
    ]);
    assert.deepEqual(results.map((response) => response.status).sort(), [200, 409]);
    const final = (await state(id)).selectedVersion!;
    assert.ok(["accepted", "changes_requested"].includes(final.status));
    const repeat = await briefs.decide(owner, workspace.id, id, { version: final.version, decision: final.decision!.decision, comments: "Duplicate request cannot rewrite the record." });
    assert.deepEqual(repeat, final);
    assert.equal((await state(id)).history.total, 1);
  });

  await t.test("unlinked outstanding work uses evidence and optimistic versions without implying creative acceptance", async () => {
    const before = await state();
    const issue = await briefs.createIssue(operator, workspace.id, briefIdMain, {
      requestKey: randomUUID(), rangeItemId: null, kind: "missing_asset", title: "Obtain original master artwork",
      assigneeId: operator.id, nextAction: "Upload the original layered source file.", expectedEvidence: "A source-file location and the exact artwork version.",
    });
    assert.equal((await state()).brief.editRevision, before.brief.editRevision);
    const payload = { version: issue.version, assigneeId: operator.id, status: "completed", nextAction: "Source supplied; retain the source reference for the handoff.", evidence: "" };
    await assert.rejects(briefs.updateIssue(operator, workspace.id, briefIdMain, issue.id, payload), statusError(400));
    const completed = await briefs.updateIssue(operator, workspace.id, briefIdMain, issue.id, { ...payload, evidence: "Master artwork stored in the private asset folder, source version 3." });
    assert.equal(completed.status, "completed");
    assert.ok(JSON.stringify(completed).includes(operator.id));
    assert.ok(JSON.stringify(completed).includes("source version 3"));
    const completion = await database.prisma.briefIssueCompletion.findFirstOrThrow({ where: { issueId: issue.id } });
    assert.equal(completion.actorId, operator.id);
    assert.ok(completion.actorName);
    await assert.rejects(briefs.updateIssue(operator, workspace.id, briefIdMain, issue.id, { ...payload, status: "open", nextAction: "Stale reopening" }), statusError(409));
    assert.equal((await state()).selectedVersion?.status, before.selectedVersion?.status);
    assert.equal((await state()).currentAcceptedVersion?.version, 2);
  });

  await t.test("completed standalone work must be explicitly reopened before a real draft task can replace its operational state", async () => {
    const id = await createComplete("Completed artwork evidence before draft linkage");
    let current = await state(id);
    const item = current.rangeItems[0];
    const issue = await briefs.createIssue(operator, workspace.id, id, {
      requestKey: randomUUID(), rangeItemId: item.id, kind: "missing_asset", title: "Confirm the master artwork source",
      assigneeId: operator.id, nextAction: "Supply the original source artwork.", expectedEvidence: "A stable original artwork location and version.",
    });
    const completed = await briefs.updateIssue(operator, workspace.id, id, issue.id, {
      version: issue.version, assigneeId: operator.id, status: "completed", nextAction: "Source reference retained for the handoff.", evidence: "Original layered artwork, version 5, supplied by the merchant.",
    });
    current = await state(id);
    await briefs.saveRangeItem(operator, workspace.id, id, { ...rangeInput, id: item.id, title: item.title, editRevision: current.brief.editRevision, listingId: listing.id });
    const before = await database.prisma.briefIssue.findUniqueOrThrow({ where: { id: issue.id } });
    const evidenceBefore = await database.prisma.briefIssueCompletion.findMany({ where: { issueId: issue.id } });
    const tasksBefore = await database.prisma.workspaceTask.count();
    const eventsBefore = await database.prisma.briefEvent.count({ where: { briefId: id } });
    const response = await command(operator, id, { action: "link-task", issueId: issue.id });
    assert.equal(response.status, 409, "Linking must not silently turn completed standalone work into a new open task.");
    assert.deepEqual(await database.prisma.briefIssue.findUniqueOrThrow({ where: { id: issue.id } }), before);
    assert.deepEqual(await database.prisma.briefIssueCompletion.findMany({ where: { issueId: issue.id } }), evidenceBefore);
    assert.equal(await database.prisma.workspaceTask.count(), tasksBefore);
    assert.equal(await database.prisma.briefEvent.count({ where: { briefId: id } }), eventsBefore);
    const reopened = await briefs.updateIssue(operator, workspace.id, id, issue.id, {
      version: completed.version, assigneeId: operator.id, status: "open", nextAction: "Recheck the master artwork against the newly linked draft.",
    });
    assert.equal(reopened.status, "open");
    const linked = await briefs.linkIssueTask(operator, workspace.id, id, issue.id);
    assert.ok(linked.taskId);
    assert.equal(linked.status, "open");
    assert.equal(await database.prisma.workspaceTask.count(), tasksBefore + 1);
    assert.deepEqual(await database.prisma.briefIssueCompletion.findMany({ where: { issueId: issue.id } }), evidenceBefore, "Explicit reopening preserves the original completed evidence.");
  });

  await t.test("later task linkage preserves in-progress, waiting and blocked work without changing creative review", async () => {
    const id = await createComplete("Preserve existing operational state when artwork becomes a draft");
    let current = await state(id);
    const item = current.rangeItems[0];
    const issues: Brief["issues"] = [];
    for (const status of ["in_progress", "waiting_on_client", "blocked"] as const) {
      const nextAction = `Retain the ${status} action while the merchant supplies the outstanding artwork reference.`;
      const issue = await briefs.createIssue(operator, workspace.id, id, {
        requestKey: randomUUID(), rangeItemId: item.id, kind: "missing_asset", title: `Artwork work already ${status}`,
        assigneeId: operator.id, nextAction, expectedEvidence: "The artwork reference and exact version supplied by the merchant.",
      });
      const updated = await briefs.updateIssue(operator, workspace.id, id, issue.id, { version: issue.version, assigneeId: operator.id, status, nextAction });
      assert.equal(updated.taskId, null);
      assert.equal(updated.status, status);
      issues.push(updated);
    }
    current = await state(id);
    await briefs.saveRangeItem(operator, workspace.id, id, { ...rangeInput, id: item.id, title: item.title, editRevision: current.brief.editRevision, listingId: listing.id });
    current = await state(id);
    await briefs.submit(operator, workspace.id, id, { editRevision: current.brief.editRevision, reviewerId: owner.id, scope: "The current creative direction with outstanding work clearly identified.", changeSummary: "Review the exact direction while artwork work retains its existing state." });
    const before = await state(id);
    const decisionsBefore = await database.prisma.briefDecision.count({ where: { briefId: id } });
    for (const issue of issues) {
      const linked = await briefs.linkIssueTask(operator, workspace.id, id, issue.id);
      assert.ok(linked.taskId);
      assert.equal(linked.status, issue.status);
      assert.equal(linked.nextAction, issue.nextAction);
      assert.equal(linked.assignee?.id, operator.id);
      const task = await tasks.get(operator, workspace.id, linked.taskId);
      assert.equal(task.status, issue.status);
      assert.equal(task.nextAction, issue.nextAction);
      assert.equal(task.assigneeId, operator.id);
      assert.equal(task.listingId, listing.id);
      assert.deepEqual(task.completions, []);
      const createdEvent = task.events.find((event) => event.event === "created");
      assert.ok(createdEvent);
      assert.equal(createdEvent.actorId, operator.id);
      assert.equal(json(createdEvent.details).status, issue.status);
      assert.equal(json(createdEvent.details).nextAction, issue.nextAction);
    }
    const after = await state(id);
    assert.deepEqual(after.brief, before.brief);
    assert.deepEqual(after.selectedVersion, before.selectedVersion);
    assert.equal(after.selectedVersion?.status, "pending");
    assert.equal(after.currentAcceptedVersion, null);
    assert.equal(await database.prisma.briefDecision.count({ where: { briefId: id } }), decisionsBefore);
    const publicInput = { checklistSourceId: "01.07", listingId: listing.id, title: "A normal task still begins open", expectedEvidence: "An artwork reference.", evidenceRequired: true, dueDate: null, assigneeId: operator.id };
    const ordinary = await tasks.create(operator, workspace.id, publicInput);
    assert.equal(ordinary.status, "open");
    assert.equal(ordinary.nextAction, null);
    await assert.rejects(tasks.create(operator, workspace.id, { ...publicInput, initialStatus: "blocked", initialNextAction: "Forged internal state" }), statusError(400));
  });

  await t.test("review change summaries expose priority, draft link, research URL and type, and check-source provenance changes", async () => {
    let observedAt = new Date("2026-12-01T15:00:00Z");
    const changes = createBriefService({ database: database.prisma, now: () => observedAt });
    const created = await changes.create(operator, workspace.id, { title: "Creative changes need visible review context" });
    const id = created.id;
    const getCurrent = () => changes.get(operator, workspace.id, id);
    let current = await getCurrent();
    await changes.saveDraft(operator, workspace.id, id, { editRevision: current.brief.editRevision, title: current.brief.title, content });
    current = await getCurrent();
    let item = await changes.saveRangeItem(operator, workspace.id, id, { ...rangeInput, editRevision: current.brief.editRevision, title: "A provisional nursery range item" });
    const findingInput = { type: "buyer_observation", basis: "evidence", statement: "A recorded buyer preferred a coordinated nursery range.", source: "Buyer research notes", url: "https://example.test/buyer-research-original" };
    current = await getCurrent();
    let finding = await changes.saveFinding(operator, workspace.id, id, { ...findingInput, editRevision: current.brief.editRevision });
    const checkInput = { kind: "name", value: "CosyHousePrints", result: "An observed name-search result, not clearance.", source: "Original observed source", url: "https://example.test/name-search-original" };
    current = await getCurrent();
    const originalCheck = await changes.recordNameCheck(operator, workspace.id, id, { ...checkInput, editRevision: current.brief.editRevision });
    const submitCurrent = async () => {
      const live = await getCurrent();
      return changes.submit(operator, workspace.id, id, { editRevision: live.brief.editRevision, reviewerId: owner.id, scope: "The current creative direction and research.", changeSummary: "Review the recorded material change." });
    };
    await submitCurrent();

    current = await getCurrent();
    item = await changes.saveRangeItem(operator, workspace.id, id, { ...rangeInput, id: item.id, title: item.title, launchPriority: 7, editRevision: current.brief.editRevision });
    const priorityReview = await submitCurrent();
    assert.equal(priorityReview.snapshot.rangeItems[0].launchPriority, 7);
    const priorityDifference = priorityReview.changesSincePrevious.find((change) => change.field === "Opening range");
    assert.ok(priorityDifference, "A priority-only edit must produce a visible range difference.");
    assert.ok(priorityDifference.before.includes("Launch priority: 1"));
    assert.ok(priorityDifference.after.includes("Launch priority: 7"));

    current = await getCurrent();
    await changes.saveRangeItem(operator, workspace.id, id, { ...rangeInput, id: item.id, title: item.title, launchPriority: 7, listingId: listing.id, editRevision: current.brief.editRevision });
    const linkReview = await submitCurrent();
    assert.equal(linkReview.snapshot.rangeItems[0].listingId, listing.id);
    const linkDifference = linkReview.changesSincePrevious.find((change) => change.field === "Opening range");
    assert.ok(linkDifference, "A draft-link-only edit must produce a visible range difference.");
    assert.ok(linkDifference.after.includes(listing.title));
    assert.ok(!linkDifference.after.includes(listing.id), "A review shows the draft name instead of its internal identifier.");
    assert.notEqual(linkDifference.before, linkDifference.after);

    const sameTitleDraft = await drafts.create(owner, workspace.id, { title: listing.title });
    current = await getCurrent();
    await changes.saveRangeItem(operator, workspace.id, id, { ...rangeInput, id: item.id, title: item.title, launchPriority: 7, listingId: sameTitleDraft.id, editRevision: current.brief.editRevision });
    const identityReview = await submitCurrent();
    assert.equal(identityReview.snapshot.rangeItems[0].listingId, sameTitleDraft.id);
    const identityDifference = identityReview.changesSincePrevious.find((change) => change.field === "Opening range");
    assert.ok(identityDifference, "Switching between two same-named drafts remains a material review difference.");
    assert.notEqual(identityDifference.before, identityDifference.after);
    assert.ok(!identityDifference.after.includes(sameTitleDraft.id));

    current = await getCurrent();
    finding = await changes.saveFinding(operator, workspace.id, id, { ...findingInput, id: finding.id, url: "https://example.test/buyer-research-rechecked", editRevision: current.brief.editRevision });
    const urlReview = await submitCurrent();
    assert.ok(urlReview.changesSincePrevious.some((change) => change.field === "Research" && change.before.includes(findingInput.url) && change.after.includes("https://example.test/buyer-research-rechecked")), "A source label must not hide a changed research URL.");

    current = await getCurrent();
    await changes.saveFinding(operator, workspace.id, id, { ...findingInput, id: finding.id, type: "competitor_observation", url: "https://example.test/buyer-research-rechecked", editRevision: current.brief.editRevision });
    const typeReview = await submitCurrent();
    assert.equal(typeReview.snapshot.findings[0].type, "competitor_observation");
    const typeDifference = typeReview.changesSincePrevious.find((change) => change.field === "Research");
    assert.ok(typeDifference, "Reclassifying a research observation must be visible even when its wording stays unchanged.");
    assert.ok(typeDifference.before.includes("buyer_observation"));
    assert.ok(typeDifference.after.includes("competitor_observation"));

    observedAt = new Date("2026-12-01T16:00:00Z");
    current = await getCurrent();
    const updatedCheck = await changes.recordNameCheck(owner, workspace.id, id, { ...checkInput, source: "Owner rechecked an additional register", url: "https://example.test/name-search-rechecked", editRevision: current.brief.editRevision });
    const checkReview = await submitCurrent();
    const checkDifference = checkReview.changesSincePrevious.find((change) => change.after.includes("Owner rechecked an additional register"));
    assert.ok(checkDifference, "The review must show the added check's actual source, not only repeat its conclusion.");
    assert.equal(checkDifference.field, "Name and handle checks");
    assert.ok(checkDifference.before.includes(checkInput.source));
    assert.ok(checkDifference.after.includes("https://example.test/name-search-rechecked"));
    assert.ok(checkDifference.after.includes(updatedCheck.checkedByName));
    assert.ok(!checkDifference.after.includes(owner.id), "Check provenance shows the person's name without their internal identifier.");
    assert.ok(checkDifference.after.includes(json(updatedCheck.checkedAt)));
    assert.ok(checkDifference.before.includes(originalCheck.checkedByName));
    assert.ok(checkDifference.before.includes(json(originalCheck.checkedAt)));
  });

  await t.test("forged work owners, cross-workspace listing links, actor fields and invalid input cannot alter a brief", async () => {
    let current = await state();
    for (const assigneeId of [stranger.id, reviewer.id, admin.id, "missing-user"]) {
      const response = await command(operator, briefIdMain, { action: "issue", requestKey: randomUUID(), rangeItemId: trexId, kind: "missing_asset", title: "Invalid assignee", assigneeId, nextAction: "Obtain the artwork.", expectedEvidence: "Source artwork file." });
      assert.ok([400, 403, 404].includes(response.status));
    }
    const foreign = await command(operator, briefIdMain, { action: "range", ...rangeInput, title: "Invalid foreign linked item", editRevision: current.brief.editRevision, listingId: foreignListing.id });
    assert.ok([400, 404].includes(foreign.status));
    await assert.rejects(database.prisma.briefRangeItem.update({ where: { id: trexId }, data: { listingId: foreignListing.id } }),
      (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P2003"));
    const foreignBrief = await briefs.create(stranger, otherWorkspace.id, { title: "Confidential other-seller brief" });
    const foreignState = await briefs.get(stranger, otherWorkspace.id, foreignBrief.id);
    const foreignItem = await briefs.saveRangeItem(stranger, otherWorkspace.id, foreignBrief.id, { ...rangeInput, title: "Private foreign range item", editRevision: foreignState.brief.editRevision, listingId: foreignListing.id });
    const foreignIssue = await command(operator, briefIdMain, { action: "issue", requestKey: randomUUID(), rangeItemId: foreignItem.id, kind: "open_decision", title: "Invalid foreign range", assigneeId: owner.id, nextAction: "Decide", expectedEvidence: "Recorded decision" });
    assert.ok([400, 404].includes(foreignIssue.status));
    for (const extra of [{ ownerId: owner.id }, { workspaceId: otherWorkspace.id }, { actorId: reviewer.id }, { status: "accepted" }]) {
      assert.equal((await command(operator, briefIdMain, { action: "save", editRevision: current.brief.editRevision, title: "Forged write", content, ...extra })).status, 400);
    }
    assert.equal((await command(operator, briefIdMain, { action: "save", editRevision: current.brief.editRevision, title: "Cross-site write", content }, workspace.id, "https://untrusted.example.test")).status, 403);
    assert.equal((await command(operator, briefIdMain, { action: "unknown" })).status, 400);
    assert.equal((await command(operator, briefIdMain, { action: "save", title: "Missing concurrency version", content })).status, 400);
    assert.equal((await command(reviewer, briefIdMain, { action: "save", editRevision: current.brief.editRevision, title: "Reviewer cannot edit", content })).status, 403);
    assert.equal((await command(reviewer, briefIdMain, { action: "issue", requestKey: randomUUID(), rangeItemId: null, kind: "open_decision", title: "Reviewer cannot assign", assigneeId: owner.id, nextAction: "Review", expectedEvidence: "Decision" })).status, 403);
    await database.prisma.user.update({ where: { id: operator.id }, data: { emailVerified: false } });
    assert.equal((await get(operator, briefIdMain)).status, 403);
    await assert.rejects(briefs.get(operator, workspace.id, briefIdMain), statusError(403));
    await database.prisma.user.update({ where: { id: operator.id }, data: { emailVerified: true } });
    current = await state();
    assert.equal(current.brief.title, "CosyHousePrints UK nursery launch");
    const invalid = await briefs.create(operator, workspace.id, { title: "Incomplete direction" });
    const empty = await state(invalid.id);
    await assert.rejects(briefs.submit(operator, workspace.id, invalid.id, { editRevision: empty.brief.editRevision, reviewerId: owner.id, scope: "Incomplete", changeSummary: "Cannot submit incomplete direction." }), statusError(400));
  });

  await t.test("revocation blocks the next Reviewer decision request from an already-open form without changing the snapshot", async () => {
    const pending = await submitToReviewer(briefIdMain);
    const open = await get(reviewer, briefIdMain);
    assert.equal(open.status, 200);
    const stale = (await open.json()).selectedVersion as Version;
    const before = await state();
    await invitations.revoke(owner, workspace.id, reviewer.id);
    assert.equal((await command(reviewer, briefIdMain, { action: "decide", version: stale.version, decision: "accepted", comments: "A revoked signed-in session must not decide." })).status, 403);
    assert.equal((await get(reviewer, briefIdMain)).status, 403);
    assert.equal((await list(reviewer)).status, 403);
    const after = await state();
    assert.equal(after.selectedVersion?.version, pending.version);
    assert.equal(after.selectedVersion?.status, "pending");
    assert.equal(after.selectedVersion?.decision, null);
    assert.deepEqual(after.selectedVersion, before.selectedVersion);
    assert.equal(after.currentAcceptedVersion?.version, 2);
  });

  await t.test("revoked Operator cannot save an open form and their personal workspace remains available", async () => {
    const opened = await get(operator, briefIdMain);
    assert.equal(opened.status, 200);
    const stale = (await opened.json()).brief as Brief["brief"];
    const before = await state();
    await invitations.revoke(owner, workspace.id, operator.id);
    assert.equal((await command(operator, briefIdMain, { action: "save", editRevision: stale.editRevision, title: "Revoked stale write", content })).status, 403);
    assert.equal((await get(operator, briefIdMain)).status, 403);
    const after = await state(briefIdMain, owner);
    assert.deepEqual(after.brief, before.brief);
    assert.deepEqual(after.currentAcceptedVersion, before.currentAcceptedVersion);
    const personal = await drafts.create(operator, operatorWorkspace.id, { title: "Personal nursery work still works" });
    assert.equal(personal.title, "Personal nursery work still works");
    const ownBrief = await briefs.create(operator, operatorWorkspace.id, { title: "Personal creative direction" });
    assert.equal((await briefs.get(operator, operatorWorkspace.id, ownBrief.id)).brief.title, "Personal creative direction");
    assert.equal(await database.prisma.servicePlanVersion.count(), 0);
  });
});
