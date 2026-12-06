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
import { createServiceDeskService } from "../lib/service-desk/service";
import { normalizeServicePlanTerms, type ServicePlanTerms } from "../lib/service-plans/policy";
import { createServicePlanService } from "../lib/service-plans/service";
import { setIntakePermission } from "../scripts/intake-access.mjs";
import { setServicePlanRepresentative } from "../scripts/service-plan-access.mjs";
import { createTestDatabase } from "./helpers/database";

register(new URL("./helpers/next-server-loader.mjs", import.meta.url));
const baseURL = "http://localhost:3000";
type Identity = WorkspaceActor & { email: string; cookie: string };
type PlanVersion = Awaited<ReturnType<ReturnType<typeof createServicePlanService>["saveDraft"]>>;
const statusError = (status: number) => (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === status);
const launchTerms: ServicePlanTerms = {
  package: "launch", goals: "Launch a nursery art print shop on Etsy.",
  includedWork: "Prepare three Etsy listing drafts, with one revision per listing.",
  excludedWork: "Additional listings, additional revisions, paid advertising and marketplace publication.",
  deliverables: "Three Etsy listing drafts and a launch handoff note.",
  milestones: "Master artwork received; drafts ready; merchant review; launch handoff.",
  responsibilities: "Merchant supplies artwork and approves wording; representative prepares the agreed drafts.",
  serviceHours: "Monday to Friday, 09:00 to 17:00 Europe/London.",
  responseTargets: "Respond within two working days.", escalationContact: "The named representative through the agreed support email.",
  currency: "GBP", feeAmount: "150.00", feeBasis: "One-off fixed launch service fee.",
  listingAllowance: 3, revisionAllowance: 1,
  publicationAuthority: "Merchant approval is required before any marketplace publication.",
  spendingAuthority: "No spending authority is delegated.", spendLimitAmount: "0.00", advertisingSpendLimitAmount: "0.00",
  refundAuthority: "The merchant alone decides refunds.", refundLimitAmount: "0.00",
};

test("service-plan money preserves explicit zero, missing values and exact decimal boundaries", () => {
  const incomplete = normalizeServicePlanTerms({ package: "launch", advertisingSpendLimitAmount: null });
  assert.equal(incomplete.advertisingSpendLimitAmount, null);
  assert.equal(incomplete.feeAmount, null);
  assert.throws(() => normalizeServicePlanTerms(incomplete, { complete: true }), statusError(400));
  const zero = normalizeServicePlanTerms({ ...launchTerms, advertisingSpendLimitAmount: "0" }, { complete: true });
  assert.equal(zero.advertisingSpendLimitAmount, "0.00");
  assert.equal(normalizeServicePlanTerms({ ...launchTerms, feeAmount: "999999999.99" }, { complete: true }).feeAmount, "999999999.99");
  for (const value of [0, "-0.01", "1e2", "0.001", "1000000000.00", "Infinity"]) {
    assert.throws(() => normalizeServicePlanTerms({ ...launchTerms, advertisingSpendLimitAmount: value }), statusError(400));
  }
  for (const listingAllowance of [-1, 1.5, 1_000_001]) assert.throws(() => normalizeServicePlanTerms({ ...launchTerms, listingAllowance }), statusError(400));
});

test("PP-008 preserves a redeemed PP-007 engagement without inventing accepted commercial terms", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261201230000_service_desk_intake" });
  t.after(() => database.close());
  const enquiryId = "f8000000-0000-4000-8000-000000000001";
  await database.pool.query('INSERT INTO "user" (id,name,email,role,"emailVerified") VALUES ($1,$1,$2,\'seller\',true),($3,$3,$4,\'seller\',true)', ["legacy-plan-merchant", "legacy-plan-merchant@example.test", "legacy-plan-intake", "legacy-plan-intake@example.test"]);
  await database.pool.query("INSERT INTO workspaces (id,owner_id,name) VALUES ('legacy-plan-workspace','legacy-plan-merchant','Existing merchant workspace')");
  await database.pool.query("INSERT INTO shop_enquiries (id,name,email,stage,message,created_at) VALUES ($1,'Legacy plan merchant','legacy-plan-merchant@example.test','starting','Original enquiry retained alongside the later service plan.','2026-11-29T01:02:03.123456Z')", [enquiryId]);
  await database.pool.query("INSERT INTO enquiry_workflows (enquiry_id,status,version) VALUES ($1,'accepted',7)", [enquiryId]);
  await database.pool.query("INSERT INTO service_proposals (id,enquiry_id,summary,merchant_owner_name,merchant_owner_email,sent_at) VALUES ('legacy-plan-proposal',$1,'Original accepted intake proposal','Legacy plan merchant','legacy-plan-merchant@example.test','2026-11-29T01:03:00Z')", [enquiryId]);
  await database.pool.query("INSERT INTO proposal_acceptances (proposal_id,evidence,actor_id,actor_name) VALUES ('legacy-plan-proposal','Original intake acceptance evidence','legacy-plan-intake','Legacy intake staff')");
  await database.pool.query("INSERT INTO service_engagements (id,enquiry_id,proposal_id,workspace_id,merchant_user_id,created_by_id,created_by_name,created_at) VALUES ('legacy-plan-engagement',$1,'legacy-plan-proposal','legacy-plan-workspace','legacy-plan-merchant','legacy-plan-intake','Legacy intake staff','2026-11-29T01:04:00.123456Z')", [enquiryId]);
  await database.pool.query("INSERT INTO service_invitations (id,engagement_id,email,token_hash,issued_by_id,issued_by_name,expires_at,delivery_status,accepted_at,accepted_by_id) VALUES ('legacy-plan-invitation','legacy-plan-engagement','legacy-plan-merchant@example.test',$1,'legacy-plan-intake','Legacy intake staff','2026-12-06T00:00:00Z','sent','2026-11-29T01:05:00Z','legacy-plan-merchant')", ["a".repeat(64)]);
  const before = (await database.pool.query("SELECT id,enquiry_id,proposal_id,workspace_id,merchant_user_id,created_by_id,created_by_name,created_at::text FROM service_engagements")).rows;
  const originalEnquiry = (await database.pool.query("SELECT id,name,email,stage,message,created_at::text FROM shop_enquiries")).rows;
  await database.migrate();
  assert.deepEqual((await database.pool.query("SELECT id,enquiry_id,proposal_id,workspace_id,merchant_user_id,created_by_id,created_by_name,created_at::text FROM service_engagements")).rows, before);
  assert.deepEqual((await database.pool.query("SELECT id,name,email,stage,message,created_at::text FROM shop_enquiries")).rows, originalEnquiry);
  assert.equal(await database.prisma.servicePlanVersion.count(), 0);
  assert.equal(await database.prisma.serviceRepresentativeGrant.count(), 0);
  const context = await createServicePlanService({ database: database.prisma }).get({ id: "legacy-plan-merchant", role: "seller", emailVerified: true }, "legacy-plan-engagement");
  assert.equal(context.role, "merchant"); assert.equal(context.engagement.workspaceId, "legacy-plan-workspace");
  assert.equal(context.currentAcceptedVersion, null); assert.equal(context.selectedVersion, null); assert.equal(context.history.total, 0);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});

test("PP-008 service plans require named representatives and explicit consent from the redeemed PP-007 merchant", async (t) => {
  const database = await createTestDatabase();
  const savedEnvironment = Object.fromEntries(["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"].map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => {
    await getDatabase().$disconnect(); await database.close();
    for (const [key, value] of Object.entries(savedEnvironment)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  });
  const authEmails: AuthEmail[] = [];
  const invitations: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, sendEmail: async (email) => { authEmails.push(email); } });
  const desk = createServiceDeskService({ database: database.prisma, baseURL, sendEmail: async (email) => { invitations.push(email); } });
  const plans = createServicePlanService({ database: database.prisma });
  async function identity(name: string): Promise<Identity> {
    const email = `${name}@example.test`;
    const signup = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, { method: "POST", headers: { origin: baseURL, "content-type": "application/json" }, body: JSON.stringify({ name, email, password: "Workspace1234!", callbackURL: "/dashboard" }) }));
    assert.equal(signup.status, 200); const { user } = await signup.json();
    const link = authEmails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link, "Verification email must be captured locally.");
    const verified = await auth.handler(new Request(link, { headers: { origin: baseURL } })); assert.equal(verified.status, 302);
    return { id: user.id, email, role: "seller", emailVerified: true, cookie: verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ") };
  }
  const intake = await identity("plan-intake-only");
  const representative = await identity("plan-representative");
  const merchant = await identity("plan-named-merchant");
  const member = await identity("plan-workspace-member");
  const admin = await identity("plan-platform-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
  await setIntakePermission(database.prisma, { userId: intake.id, email: intake.email, action: "grant" });
  const publicRoute = await import("../app/api/enquiries/route");
  const invitationRoute = await import("../app/api/service-invitations/accept/route");
  const collection = await import("../app/api/service-plans/route");
  const detail = await import("../app/api/service-plans/[engagementId]/route");
  const sellerListings = await import("../app/api/seller/[resource]/route");
  const homeRoute = await import("../app/api/workspaces/[workspaceId]/home/route");
  function request(method: string, actor?: Identity, body?: unknown, path = "/api/service-plans", origin = baseURL) {
    return new Request(`${baseURL}${path}`, { method, headers: { origin, ...(actor ? { cookie: actor.cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  }
  async function get(actor: Identity | undefined, engagementId: string, query = "") {
    const response = await detail.GET(request("GET", actor, undefined, `/api/service-plans/${engagementId}${query}`), { params: Promise.resolve({ engagementId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/); return response;
  }
  async function command(actor: Identity, engagementId: string, input: unknown, origin = baseURL) {
    const response = await detail.PATCH(request("PATCH", actor, input, `/api/service-plans/${engagementId}`, origin), { params: Promise.resolve({ engagementId }) });
    assert.match(response.headers.get("cache-control") ?? "", /no-store/); return response;
  }
  async function engagementFor(owner: Identity, redeem = true) {
    const submitted = await publicRoute.POST(request("POST", undefined, { name: owner.id, email: owner.email, stage: "starting", message: "I would like help preparing a nursery art print range for an Etsy launch.", website: "" }, "/api/enquiries"));
    assert.equal(submitted.status, 201);
    const enquiry = await database.prisma.shopEnquiry.findFirstOrThrow({ where: { email: owner.email }, orderBy: { createdAt: "desc" } });
    let state = await desk.get(intake, enquiry.id);
    state = await desk.startQualification(intake, enquiry.id, { version: state.version });
    state = await desk.addNote(intake, enquiry.id, { version: state.version, body: "PRIVATE intake qualification note outside the service plan." });
    state = await desk.prepareProposal(intake, enquiry.id, { version: state.version, summary: "Launch support for an Etsy nursery art print range.", merchantOwnerName: owner.id, merchantOwnerEmail: owner.email });
    state = await desk.sendProposal(intake, enquiry.id, { version: state.version });
    await desk.recordAcceptance(intake, enquiry.id, { version: state.version, evidence: "Merchant confirmed the intake proposal in the recorded conversation." });
    const converted = await desk.convert(intake, enquiry.id);
    const link = invitations.findLast((email) => email.to === owner.email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link, "Conversion invitation must be captured locally.");
    const token = new URL(link).pathname.split("/").at(-1)!;
    let workspaceId: string | null = null;
    if (redeem) { const existing = await desk.merchantWorkspace(owner); workspaceId = (await desk.acceptInvitation(owner, token, { workspaceId: existing?.id ?? null })).workspaceId; }
    return { id: converted.engagementId, enquiryId: enquiry.id, token, workspaceId };
  }
  const main = await engagementFor(merchant, false);
  let workspaceId: string;
  let pending: PlanVersion;
  let corrected: PlanVersion;
  let accepted: PlanVersion;
  let amendment: PlanVersion;

  await t.test("self-service sellers create drafts without a plan and no existing role implicitly grants plan access", async () => {
    const selfService = await sellerListings.POST(request("POST", member, { title: "Self-service draft without a commercial plan" }, "/api/seller/listings"), { params: Promise.resolve({ resource: "listings" }) });
    assert.equal(selfService.status, 201);
    const selfServiceId = (await selfService.json()).record.id;
    const personal = await resolvePersonalWorkspace(database.prisma, member);
    assert.equal((await database.prisma.listing.findUniqueOrThrow({ where: { id: selfServiceId } })).workspaceId, personal.id);
    assert.equal(await database.prisma.servicePlanVersion.count(), 0);
    for (const actor of [intake, representative, member, admin, merchant]) {
      assert.equal((await get(actor, main.id)).status, 403);
      assert.equal((await collection.GET(request("GET", actor))).status, 403);
      assert.deepEqual(await plans.navigation(actor), { hasPlans: false, isRepresentative: false, workspaceIds: [] });
    }
    assert.equal((await get(undefined, main.id)).status, 401);
    await assert.rejects(setServicePlanRepresentative(database.prisma, { engagementId: main.id, userId: merchant.id, email: merchant.email, action: "assign" }));
    assert.equal(await database.prisma.serviceRepresentativeGrant.count(), 0);
    await setServicePlanRepresentative(database.prisma, { engagementId: main.id, userId: representative.id, email: representative.email, action: "assign" });
    const context = await plans.get(representative, main.id);
    assert.equal(context.role, "representative"); assert.equal(context.permissions.canPrepare, true);
    assert.equal(context.engagement.workspaceId, null); assert.equal(context.engagement.merchant.id, null);
    assert.equal(context.currentAcceptedVersion, null); assert.equal(context.latestVersion, null);
    const filtered = await collection.GET(request("GET", representative, undefined, `/api/service-plans?workspace=${personal.id}`));
    assert.equal(filtered.status, 200);
    const filteredBody = await filtered.json();
    assert.deepEqual(filteredBody.records, []); assert.equal(filteredBody.total, 0);
    assert.equal((await plans.navigation(representative)).isRepresentative, true);
    await assert.rejects(desk.get(representative, main.enquiryId), statusError(403));
    assert.ok(!JSON.stringify(context).includes("PRIVATE intake qualification note"));
  });

  await t.test("representative saves an incomplete pre-redemption draft but must complete every term before submission", async () => {
    const incomplete = await plans.saveDraft(representative, main.id, { baseVersion: null, editRevision: null, terms: { package: "launch" } });
    assert.equal(incomplete.status, "draft"); assert.equal(incomplete.terms.advertisingSpendLimitAmount, null);
    assert.equal(incomplete.terms.listingAllowance, null); assert.equal(incomplete.submitted, null);
    await assert.rejects(plans.submit(representative, main.id, { version: incomplete.version, editRevision: incomplete.editRevision, evidence: "Incomplete draft must not be offered." }), statusError(400));
    const saved = await command(representative, main.id, { action: "save", baseVersion: incomplete.version, editRevision: incomplete.editRevision, terms: { ...launchTerms, advertisingSpendLimitAmount: "0" } });
    assert.equal(saved.status, 200); pending = (await saved.json()).result;
    assert.equal(pending.terms.listingAllowance, 3); assert.equal(pending.terms.revisionAllowance, 1);
    assert.equal(pending.terms.advertisingSpendLimitAmount, "0.00"); assert.equal(pending.terms.feeAmount, "150.00");
    await assert.rejects(plans.saveDraft(representative, main.id, { baseVersion: incomplete.version, editRevision: incomplete.editRevision, terms: { ...launchTerms, goals: "Stale form edit" } }), statusError(409));
    await assert.rejects(plans.submit(representative, main.id, { version: incomplete.version, editRevision: incomplete.editRevision, evidence: "Stale submit form." }), statusError(409));
    pending = await plans.submit(representative, main.id, { version: pending.version, editRevision: pending.editRevision, evidence: "Representative submitted the complete three-listing Launch offer." });
    assert.equal(pending.status, "pending"); assert.equal(pending.submitted?.actorId, representative.id);
    assert.equal((await get(merchant, main.id)).status, 403);
    assert.equal((await database.prisma.serviceEngagement.findUniqueOrThrow({ where: { id: main.id } })).workspaceId, null);
  });

  await t.test("PP-007 invitation redemption unlocks the named merchant but does not accept a pending service plan", async () => {
    const before = await plans.get(representative, main.id);
    const redeemed = await invitationRoute.POST(request("POST", merchant, { token: main.token, workspaceId: null }, "/api/service-invitations/accept"));
    assert.equal(redeemed.status, 200); workspaceId = (await redeemed.json()).workspaceId;
    const context = await plans.get(merchant, main.id);
    assert.equal(context.role, "merchant"); assert.equal(context.engagement.workspaceId, workspaceId);
    assert.equal(context.selectedVersion?.status, "pending"); assert.equal(context.selectedVersion?.decision, null);
    assert.equal(context.currentAcceptedVersion, null);
    assert.deepEqual(context.selectedVersion?.terms, before.selectedVersion?.terms);
    assert.equal(await database.prisma.servicePlanDecision.count({ where: { engagementId: main.id } }), 0);
    await database.prisma.workspaceMembership.create({ data: { workspaceId, userId: member.id, role: "operator" } });
    for (const actor of [intake, member, admin]) assert.equal((await get(actor, main.id)).status, 403);
    assert.equal((await homeRoute.GET(request("GET", representative), { params: Promise.resolve({ workspaceId }) })).status, 403);
    assert.equal((await get(merchant, main.id)).status, 200);
  });

  await t.test("merchant requests a correction and the representative submits a new immutable Launch version", async () => {
    const originalTerms = pending.terms;
    const invalid = await command(merchant, main.id, { action: "decide", version: pending.version, decision: "changes_requested", evidence: " " });
    assert.equal(invalid.status, 400);
    const response = await command(merchant, main.id, { action: "decide", version: pending.version, decision: "changes_requested", evidence: "Please clarify that the revision allowance is per listing and advertising spend is zero." });
    assert.equal(response.status, 200); pending = (await response.json()).result;
    assert.equal(pending.status, "changes_requested");
    assert.equal(pending.decision?.actorId, merchant.id);
    assert.equal(pending.decision?.decision, "changes_requested");
    assert.equal((await plans.get(merchant, main.id)).currentAcceptedVersion, null);
    corrected = await plans.saveDraft(representative, main.id, {
      baseVersion: pending.version, editRevision: pending.editRevision,
      terms: { ...launchTerms, includedWork: "Prepare three Etsy listing drafts. One revision per listing is included. No paid advertising is authorised." },
    });
    assert.ok(corrected.version > pending.version); assert.equal(corrected.status, "draft");
    assert.deepEqual((await plans.get(merchant, main.id, { version: pending.version })).selectedVersion?.terms, originalTerms);
    const submission = { version: corrected.version, editRevision: corrected.editRevision, evidence: "Submitted corrected three-listing Launch scope with one revision per listing and zero advertising spend." };
    corrected = await plans.submit(representative, main.id, submission);
    const eventsBefore = await database.prisma.servicePlanEvent.count({ where: { engagementId: main.id } });
    const retries = await Promise.all(Array.from({ length: 6 }, () => plans.submit(representative, main.id, submission)));
    assert.ok(retries.every((version) => version.version === corrected.version && version.status === "pending"));
    assert.equal(await database.prisma.servicePlanSubmission.count({ where: { engagementId: main.id, version: corrected.version } }), 1);
    assert.equal(await database.prisma.servicePlanEvent.count({ where: { engagementId: main.id } }), eventsBefore);
  });

  await t.test("merchant acceptance persists exact terms and duplicate decisions cannot replace consent or repeat events", async () => {
    const evidence = "I accept this Launch plan for three Etsy listings, one revision per listing and £0 advertising spend.";
    const response = await command(merchant, main.id, { action: "decide", version: corrected.version, decision: "accepted", evidence });
    assert.equal(response.status, 200); accepted = (await response.json()).result;
    assert.equal(accepted.status, "accepted"); assert.equal(accepted.decision?.actorId, merchant.id); assert.equal(accepted.decision?.evidence, evidence);
    const refreshedResponse = await get(merchant, main.id); assert.equal(refreshedResponse.status, 200);
    const refreshed = await refreshedResponse.json();
    assert.equal(refreshed.currentAcceptedVersion.version, accepted.version);
    assert.equal(refreshed.currentAcceptedVersion.terms.listingAllowance, 3);
    assert.equal(refreshed.currentAcceptedVersion.terms.revisionAllowance, 1);
    assert.equal(refreshed.currentAcceptedVersion.terms.advertisingSpendLimitAmount, "0.00");
    assert.equal(refreshed.currentAcceptedVersion.terms.currency, "GBP");
    const before = await plans.get(merchant, main.id);
    const eventCount = await database.prisma.servicePlanEvent.count({ where: { engagementId: main.id } });
    const decisions = await Promise.all(Array.from({ length: 6 }, () => plans.decide(merchant, main.id, { version: accepted.version, decision: "accepted", evidence })));
    assert.ok(decisions.every((version) => version.version === accepted.version && version.status === "accepted"));
    assert.deepEqual(await plans.get(merchant, main.id), before);
    assert.equal(await database.prisma.servicePlanEvent.count({ where: { engagementId: main.id } }), eventCount);
    assert.equal(await database.prisma.servicePlanDecision.count({ where: { engagementId: main.id, version: accepted.version } }), 1);
    await assert.rejects(plans.decide(merchant, main.id, { version: accepted.version, decision: "changes_requested", evidence: "A conflicting outcome must not replace an accepted signature." }), statusError(409));
    assert.equal(await database.prisma.workspaceTask.count(), 0, "A commercial agreement must not create fabricated operational tasks.");
  });

  await t.test("a fourth-listing change keeps accepted three-listing terms in force until revised terms are explicitly accepted", async () => {
    const changeInput = { requestKey: randomUUID(), baseVersion: accepted.version, proposedWork: "Prepare a fourth Etsy listing.", feeEffect: "Increase the launch fee by £50, subject to acceptance.", allowanceEffect: "Increase the listing allowance from three to four; retain one revision per listing.", dateEffect: "Extend the launch handoff by two working days." };
    const changeResponse = await command(merchant, main.id, { action: "change", ...changeInput });
    assert.equal(changeResponse.status, 200); const change = (await changeResponse.json()).result;
    assert.equal(change.status, "open"); assert.equal(change.baseVersion, accepted.version);
    assert.equal((await plans.raiseChange(merchant, main.id, changeInput)).id, change.id);
    assert.equal(await database.prisma.servicePlanChange.count({ where: { engagementId: main.id } }), 1);
    assert.equal((await plans.get(merchant, main.id)).currentAcceptedVersion?.terms.listingAllowance, 3);
    const changedTerms = { ...accepted.terms, listingAllowance: 4, includedWork: "Prepare four Etsy listing drafts with one revision per listing.", feeAmount: "200.00" };
    amendment = await plans.saveDraft(representative, main.id, { baseVersion: accepted.version, editRevision: accepted.editRevision, terms: changedTerms, changeRequestId: change.id });
    assert.equal(amendment.status, "draft");
    assert.equal((await plans.get(merchant, main.id)).currentAcceptedVersion?.version, accepted.version);
    amendment = await plans.submit(representative, main.id, { version: amendment.version, editRevision: amendment.editRevision, evidence: "Proposed four-listing scope; existing three-listing agreement remains in force pending acceptance." });
    assert.equal((await plans.get(merchant, main.id)).currentAcceptedVersion?.terms.listingAllowance, 3);
    const unchanged = await plans.saveDraft(representative, main.id, { baseVersion: amendment.version, editRevision: amendment.editRevision, terms: { ...changedTerms, advertisingSpendLimitAmount: "0" }, changeRequestId: change.id });
    assert.equal(unchanged.version, amendment.version); assert.equal(unchanged.status, "pending");
    const staleVersion = amendment;
    amendment = await plans.saveDraft(representative, main.id, { baseVersion: staleVersion.version, editRevision: staleVersion.editRevision, terms: { ...changedTerms, feeAmount: "210.00" }, changeRequestId: change.id });
    assert.ok(amendment.version > staleVersion.version); assert.equal(amendment.status, "draft");
    assert.equal((await plans.get(merchant, main.id, { version: staleVersion.version })).selectedVersion?.status, "superseded");
    await assert.rejects(plans.decide(merchant, main.id, { version: staleVersion.version, decision: "accepted", evidence: "Old open review form" }), statusError(409));
    assert.equal((await plans.get(merchant, main.id)).currentAcceptedVersion?.version, accepted.version);
    amendment = await plans.submit(representative, main.id, { version: amendment.version, editRevision: amendment.editRevision, evidence: "Updated amendment with the agreed four-listing fee." });
    amendment = await plans.decide(merchant, main.id, { version: amendment.version, decision: "accepted", evidence: "I accept the revised four-listing scope and fee; no advertising spend is authorised." });
    const final = await plans.get(merchant, main.id);
    assert.equal(final.currentAcceptedVersion?.version, amendment.version);
    assert.equal(final.currentAcceptedVersion?.terms.listingAllowance, 4);
    assert.equal(final.currentAcceptedVersion?.terms.advertisingSpendLimitAmount, "0.00");
    const linked = await database.prisma.servicePlanChange.findUniqueOrThrow({ where: { id: change.id } });
    assert.equal(linked.status, "accepted"); assert.equal(linked.acceptedVersion, amendment.version);
    const historical = await plans.get(merchant, main.id, { version: accepted.version });
    assert.equal(historical.selectedVersion?.terms.listingAllowance, 3);
    assert.equal(historical.currentAcceptedVersion?.terms.listingAllowance, 4);
    assert.ok(final.history.records.some((version) => version.version === pending.version && version.status === "changes_requested"));
  });

  await t.test("merchant, representative, intake, workspace member and admin permissions remain independent", async () => {
    const context = await plans.get(merchant, main.id);
    const latest = context.selectedVersion!;
    assert.equal((await command(merchant, main.id, { action: "save", baseVersion: latest.version, editRevision: latest.editRevision, terms: launchTerms })).status, 403);
    assert.equal((await command(merchant, main.id, { action: "submit", version: latest.version, editRevision: latest.editRevision, evidence: "Merchant cannot submit for representative." })).status, 403);
    assert.equal((await command(representative, main.id, { action: "decide", version: latest.version, decision: "accepted", evidence: "Representative cannot consent for merchant." })).status, 403);
    for (const actor of [intake, member, admin]) {
      assert.equal((await get(actor, main.id)).status, 403);
      assert.equal((await command(actor, main.id, { action: "decide", version: latest.version, decision: "accepted", evidence: "No plan authority." })).status, 403);
    }
    assert.equal((await command(representative, main.id, { action: "save", baseVersion: latest.version, editRevision: latest.editRevision, terms: launchTerms }, "https://untrusted.example.test")).status, 403);
    assert.equal((await command(merchant, main.id, { action: "change", requestKey: randomUUID(), baseVersion: latest.version, proposedWork: "CSRF", feeEffect: "None", allowanceEffect: "None", dateEffect: "None" }, "https://untrusted.example.test")).status, 403);
    assert.equal((await command(merchant, main.id, { action: "decide", version: latest.version, decision: "accepted", evidence: "Forged actor", actorId: representative.id })).status, 400);
    await database.prisma.user.update({ where: { id: merchant.id }, data: { emailVerified: false } });
    assert.equal((await get(merchant, main.id)).status, 403);
    await database.prisma.user.update({ where: { id: merchant.id }, data: { emailVerified: true } });
    assert.ok(!JSON.stringify(await plans.get(representative, main.id)).includes("PRIVATE intake qualification note"));
  });

  await t.test("cross-engagement requests stay scoped and concurrent submissions or conflicting decisions have one immutable outcome", async () => {
    const other = await engagementFor(member);
    assert.equal((await get(representative, other.id)).status, 403);
    assert.equal((await get(merchant, other.id)).status, 403);
    assert.equal((await get(member, main.id)).status, 403);
    await setServicePlanRepresentative(database.prisma, { engagementId: other.id, userId: representative.id, email: representative.email, action: "assign" });
    let draft = await plans.saveDraft(representative, other.id, { baseVersion: null, editRevision: null, terms: launchTerms });
    const submission = { version: draft.version, editRevision: draft.editRevision, evidence: "Concurrent offer submission for this engagement only." };
    const submitted = await Promise.all(Array.from({ length: 6 }, () => plans.submit(representative, other.id, submission)));
    assert.ok(submitted.every((version) => version.version === draft.version && version.status === "pending"));
    assert.equal(await database.prisma.servicePlanSubmission.count({ where: { engagementId: other.id } }), 1);
    const outcomes = await Promise.allSettled([
      plans.decide(member, other.id, { version: draft.version, decision: "accepted", evidence: "Accept this version." }),
      plans.decide(member, other.id, { version: draft.version, decision: "changes_requested", evidence: "A competing requested correction." }),
    ]);
    assert.equal(outcomes.filter((result) => result.status === "fulfilled").length, 1);
    for (const result of outcomes) if (result.status === "rejected") assert.ok(statusError(409)(result.reason));
    assert.equal(await database.prisma.servicePlanDecision.count({ where: { engagementId: other.id } }), 1);
    const decided = (await plans.get(member, other.id)).selectedVersion!;
    assert.ok(["accepted", "changes_requested"].includes(decided.status));
    if (decided.status !== "accepted") {
      draft = await plans.saveDraft(representative, other.id, { baseVersion: decided.version, editRevision: decided.editRevision, terms: { ...launchTerms, goals: "Corrected goals for the other engagement." } });
      draft = await plans.submit(representative, other.id, { version: draft.version, editRevision: draft.editRevision, evidence: "Corrected other engagement offer." });
      await plans.decide(member, other.id, { version: draft.version, decision: "accepted", evidence: "Accept corrected offer." });
    }
    const otherCurrent = (await plans.get(member, other.id)).currentAcceptedVersion!;
    const foreignChange = await plans.raiseChange(member, other.id, { requestKey: randomUUID(), baseVersion: otherCurrent.version, proposedWork: "Other merchant extra work", feeEffect: "To agree", allowanceEffect: "One more listing", dateEffect: "To agree" });
    const mainContext = await plans.get(representative, main.id);
    await assert.rejects(plans.saveDraft(representative, main.id, { baseVersion: mainContext.selectedVersion!.version, editRevision: mainContext.selectedVersion!.editRevision, terms: { ...launchTerms, goals: "Foreign change link must not apply." }, changeRequestId: foreignChange.id }), (error: unknown) => statusError(404)(error) || statusError(409)(error));
    const listResponse = await collection.GET(request("GET", merchant)); assert.equal(listResponse.status, 200);
    const listJson = await listResponse.json(); assert.ok(JSON.stringify(listJson).includes(main.id)); assert.ok(!JSON.stringify(listJson).includes(other.id));
    assert.equal((await plans.get(merchant, main.id)).currentAcceptedVersion?.version, amendment.version);
    const latestOther = (await plans.get(representative, other.id)).selectedVersion!;
    const malformed = await plans.saveDraft(representative, other.id, { baseVersion: latestOther.version, editRevision: latestOther.editRevision, terms: { ...latestOther.terms, goals: "Defensive malformed pending-record fixture." } });
    await setServicePlanRepresentative(database.prisma, { engagementId: other.id, userId: representative.id, email: representative.email, action: "revoke" });
    // Model inconsistent/manual data with neither submission nor current rep.
    // Missing actor IDs must never compare equal and accidentally authorise it.
    await database.prisma.servicePlanVersion.update({ where: { engagementId_version: { engagementId: other.id, version: malformed.version } }, data: { status: "pending" } });
    const invalidContext = await plans.get(member, other.id);
    assert.equal(invalidContext.engagement.representative, null);
    assert.equal(invalidContext.selectedVersion?.submitted, null);
    assert.equal(invalidContext.permissions.canDecide, false);
    await assert.rejects(plans.decide(member, other.id, { version: malformed.version, decision: "accepted", evidence: "There is no valid representative submission." }), statusError(409));
    assert.equal((await plans.get(member, other.id)).currentAcceptedVersion?.version, otherCurrent.version);
  });

  await t.test("representative revocation denies an already-open form and preserves the last accepted agreement", async () => {
    const before = await plans.get(representative, main.id);
    const latest = before.selectedVersion!;
    let next = await plans.saveDraft(representative, main.id, { baseVersion: latest.version, editRevision: latest.editRevision, terms: { ...latest.terms, responseTargets: "A proposed new response target, not yet accepted." } });
    next = await plans.submit(representative, main.id, { version: next.version, editRevision: next.editRevision, evidence: "Proposed future amendment before assignment revocation." });
    const acceptedBefore = (await plans.get(merchant, main.id)).currentAcceptedVersion;
    await setServicePlanRepresentative(database.prisma, { engagementId: main.id, userId: representative.id, email: representative.email, action: "revoke" });
    assert.equal((await get(representative, main.id)).status, 403);
    assert.equal((await command(representative, main.id, { action: "save", baseVersion: next.version, editRevision: next.editRevision, terms: { ...next.terms, goals: "Revoked stale form write" } })).status, 403);
    const after = await plans.get(merchant, main.id);
    assert.deepEqual(after.currentAcceptedVersion, acceptedBefore);
    assert.equal(after.selectedVersion?.status, "superseded");
    await assert.rejects(plans.decide(merchant, main.id, { version: next.version, decision: "accepted", evidence: "Former representative's stale offer." }), statusError(409));
    assert.equal((await homeRoute.GET(request("GET", merchant), { params: Promise.resolve({ workspaceId }) })).status, 200);
    assert.equal(await database.prisma.workspaceMembership.count({ where: { workspaceId, userId: representative.id } }), 0);
  });
});
