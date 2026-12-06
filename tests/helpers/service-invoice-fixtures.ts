import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createDoodleFleetAuth, type AuthEmail } from "../../lib/auth/config";
import { getDatabase } from "../../lib/db";
import { resolvePersonalWorkspace } from "../../lib/data/workspaces";
import { createServiceDeskService } from "../../lib/service-desk/service";
import { createServicePlanService } from "../../lib/service-plans/service";
import type { ServicePlanTerms } from "../../lib/service-plans/policy";
import { createDraftRepository } from "../../lib/workspaces/drafts";
import { createTaskRepository } from "../../lib/workspaces/tasks";
import type { WorkspaceActor } from "../../lib/workspaces/access";
import { setIntakePermission } from "../../scripts/intake-access.mjs";
import { setServicePlanRepresentative } from "../../scripts/service-plan-access.mjs";
import { createTestDatabase } from "./database";

export const SERVICE_INVOICE_FIXTURE_ORIGIN = "https://doodlefleet.example.test";
export type ServiceInvoiceFixtureIdentity = WorkspaceActor & { email: string; cookie: string };
export const serviceInvoiceFixtureTerms: ServicePlanTerms = {
  package: "manage", currency: "GBP", feeAmount: "60.00", feeBasis: "Monthly service package for December 2026; two revisions per listing included. Additional revisions require merchant approval at GBP15 each.",
  goals: "Prepare the merchant's agreed nursery print listing revisions.", includedWork: "Two revisions per listing during the stated monthly service period.",
  excludedWork: "Additional revisions require explicit merchant authorisation of the exact quantity and agreed rate.",
  deliverables: "A prepared listing draft and records of completed revisions.", milestones: "Draft revision, merchant review, agreed delivery.",
  responsibilities: "Merchant supplies feedback and decides additional charges; representative records completed work and invoices.",
  serviceHours: "Monday to Friday 09:00 to 17:00 Europe/London.", responseTargets: "Respond within two working days.", escalationContact: "Named service representative through the agreed service channel.",
  listingAllowance: 1, revisionAllowance: 2, publicationAuthority: "Merchant alone authorises publication.",
  spendingAuthority: "No external spending delegated.", spendLimitAmount: "0.00", advertisingSpendLimitAmount: "0.00",
  refundAuthority: "Merchant alone authorises buyer refunds.", refundLimitAmount: "0.00",
};

/** Genuine verified accounts, PP007 acceptance/redemption and PP008 decisions.
 * Every database, email and work item is isolated from the developer's data. */
export async function createServiceInvoiceFixtureBase(baseURL = SERVICE_INVOICE_FIXTURE_ORIGIN, options: { migrateThrough?: string } = {}) {
  const database = await createTestDatabase(options);
  const names = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  const secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "true" });
  let closed = false, providerCalls = 0;
  async function close() {
    if (closed) return; closed = true; globalThis.fetch = originalFetch;
    await getDatabase().$disconnect(); await database.close();
    for (const [name, value] of Object.entries(previous)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
  try {
    const emails: AuthEmail[] = [], invitations: AuthEmail[] = [];
    // Each simulated browser has its own trusted-edge address; the real rate
    // limiter stays enabled instead of treating all fixture accounts as one IP.
    const auth = createDoodleFleetAuth({ database: database.prisma, baseURL: baseURL, secret, trustRailwayProxy: true, sendEmail: async (message) => { emails.push(message); } });
    let account = 0;
    async function identity(name: string): Promise<ServiceInvoiceFixtureIdentity> {
      const email = `${name}@example.test`, ip = `192.0.2.${++account}`;
      const signup = await auth.handler(new Request(baseURL + "/api/auth/sign-up/email", { method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify({ name, email, password: "InvoiceFixture1234!", callbackURL: "/dashboard" }) }));
      assert.equal(signup.status, 200); const { user } = await signup.json();
      const link = emails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/u)?.[0]; assert.ok(link, "Verification email is captured locally.");
      const verified = await auth.handler(new Request(link, { headers: { origin: baseURL, "x-real-ip": ip } })); assert.equal(verified.status, 302);
      return { id: user.id, email, role: "seller", emailVerified: true, cookie: verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ") };
    }
    const coordinator = await identity("invoice-coordinator"), merchant = await identity("invoice-merchant"), intake = await identity("invoice-intake"), operator = await identity("invoice-member"), stranger = await identity("invoice-other-merchant"), admin = await identity("invoice-platform-admin");
    await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
    await setIntakePermission(database.prisma, { userId: intake.id, email: intake.email, action: "grant" });
    let instant = new Date("2026-12-03T10:00:00.000Z"); const now = () => new Date(instant), tick = (milliseconds = 1001) => { instant = new Date(instant.getTime() + milliseconds); };
    const desk = createServiceDeskService({ database: database.prisma, baseURL: baseURL, sendEmail: async (message) => { invitations.push(message); }, now });
    const plans = createServicePlanService({ database: database.prisma, now });
    const publicEnquiry = await import("../../app/api/enquiries/route");
    async function engagementFor(person: ServiceInvoiceFixtureIdentity) {
      const response = await publicEnquiry.POST(new Request(baseURL + "/api/enquiries", { method: "POST", headers: { origin: baseURL, "content-type": "application/json" }, body: JSON.stringify({ name: person.id, email: person.email, stage: "starting", message: "I need monthly support preparing nursery print listing revisions.", website: "" }) })); assert.equal(response.status, 201);
      const enquiry = await database.prisma.shopEnquiry.findFirstOrThrow({ where: { email: person.email }, orderBy: { createdAt: "desc" } });
      let state = await desk.get(intake, enquiry.id);
      state = await desk.startQualification(intake, enquiry.id, { version: state.version });
      state = await desk.prepareProposal(intake, enquiry.id, { version: state.version, summary: "Monthly nursery listing service with a GBP60 package and separately authorised extras.", merchantOwnerName: person.id, merchantOwnerEmail: person.email });
      state = await desk.sendProposal(intake, enquiry.id, { version: state.version });
      await desk.recordAcceptance(intake, enquiry.id, { version: state.version, evidence: "Merchant explicitly accepted this fixture service enquiry proposal in the recorded conversation." });
      const converted = await desk.convert(intake, enquiry.id), link = invitations.findLast((message) => message.to === person.email)?.text.match(/https?:\/\/\S+/u)?.[0]; assert.ok(link);
      const token = new URL(link).pathname.split("/").at(-1)!;
      const existing = await desk.merchantWorkspace(person), accepted = await desk.acceptInvitation(person, token, { workspaceId: existing?.id ?? null });
      await setServicePlanRepresentative(database.prisma, { engagementId: converted.engagementId, userId: coordinator.id, email: coordinator.email, action: "assign" });
      let version = await plans.saveDraft(coordinator, converted.engagementId, { baseVersion: null, editRevision: null, terms: serviceInvoiceFixtureTerms });
      version = await plans.submit(coordinator, converted.engagementId, { version: version.version, editRevision: version.editRevision, evidence: "Representative submits the exact GBP60 service package and two included revisions." });
      version = await plans.decide(person, converted.engagementId, { version: version.version, decision: "accepted", evidence: "Merchant accepts GBP60 for the service period, two included revisions and a GBP15 rate for an extra revision subject to separate authorisation." });
      assert.equal(version.status, "accepted");
      return { id: converted.engagementId, workspaceId: accepted.workspaceId, accepted: version };
    }
    const main = await engagementFor(merchant), foreign = await engagementFor(stranger);
    await database.prisma.workspaceMembership.create({ data: { workspaceId: main.workspaceId, userId: operator.id, role: "operator" } });
    const workspace = await resolvePersonalWorkspace(database.prisma, merchant), foreignWorkspace = await resolvePersonalWorkspace(database.prisma, stranger);
    const drafts = createDraftRepository(database.prisma), tasks = createTaskRepository(database.prisma, { now });
    const listing = await drafts.create(merchant, main.workspaceId, { title: "T-Rex nursery print revisions" }), foreignListing = await drafts.create(stranger, foreign.workspaceId, { title: "Another merchant's private draft" });
    async function work(title: string, person = merchant, workspaceId = main.workspaceId, listingId = listing.id) {
      let task = await tasks.create(person, workspaceId, { checklistSourceId: "16.03", listingId, title, expectedEvidence: "Record the completed listing revision delivered to the merchant.", evidenceRequired: true, dueDate: "2026-12-03", assigneeId: person.id });
      tick(); task = await tasks.complete(person, workspaceId, task.id, { version: task.version, evidence: `The named merchant received the completed fixture work: ${title}.` }); return task;
    }
    const revisions = [];
    for (let number = 1; number <= 3; number++) revisions.push(await work(`Completed T-Rex revision ${number}`));
    globalThis.fetch = async () => { providerCalls++; throw new Error("No external provider request is permitted in the invoice fixture."); };
    return { database, auth, baseURL, secret, emails, invitations, coordinator, merchant, intake, operator, stranger, admin, main, foreign, workspace, foreignWorkspace, listing, foreignListing, revisions, desk, plans, drafts, tasks, work, now, tick, close, providerCalls: () => providerCalls };
  } catch (error) { await close(); throw error; }
}
