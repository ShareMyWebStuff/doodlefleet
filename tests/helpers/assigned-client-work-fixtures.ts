import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createDoodleFleetAuth, type AuthEmail } from "../../lib/auth/config";
import { getDatabase } from "../../lib/db";
import { resolvePersonalWorkspace } from "../../lib/data/workspaces";
import type { WorkspaceActor } from "../../lib/workspaces/access";
import { createInvitationService } from "../../lib/workspaces/invitations";
import { createDraftRepository } from "../../lib/workspaces/drafts";
import { createTaskRepository } from "../../lib/workspaces/tasks";
import { createApprovalRepository } from "../../lib/workspaces/approvals";
import { createShopRepository } from "../../lib/workspaces/shops";
import { readyBuyerProofCatalogue, currentBuyerProof } from "./buyer-proof-fixtures";
import { renderFixtureStorage } from "./render-storage";
import { createTestDatabase } from "./database";

export const ASSIGNED_WORK_FIXTURE_ORIGIN = "https://doodlefleet.example.test";
export type AssignedWorkIdentity = WorkspaceActor & { email: string; cookie: string };

/** Genuine verified accounts and single-use PP003 invitation acceptance. Every
 * record, email and object lives in a dedicated disposable fixture database. */
export async function createAssignedWorkFixtureBase(baseURL = ASSIGNED_WORK_FIXTURE_ORIGIN, options: { proof?: boolean } = {}) {
  const database = await createTestDatabase();
  const names = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  const originalFetch = globalThis.fetch, secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "true" });
  let closed = false, externalCalls = 0;
  async function close() {
    if (closed) return; closed = true; globalThis.fetch = originalFetch;
    await getDatabase().$disconnect(); await database.close();
    for (const [name, value] of Object.entries(previous)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
  try {
    const emails: AuthEmail[] = [], invitationEmails: AuthEmail[] = [];
    const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, trustRailwayProxy: true, sendEmail: async (message) => { emails.push(message); } });
    let serial = 0;
    async function identity(key: string, name = key): Promise<AssignedWorkIdentity> {
      const email = `${key}@example.test`, ip = `192.0.2.${++serial}`;
      const signup = await auth.handler(new Request(baseURL + "/api/auth/sign-up/email", { method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify({ name, email, password: "AssignedFixture1234!", callbackURL: "/dashboard" }) }));
      assert.equal(signup.status, 200); const { user } = await signup.json();
      const link = emails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/u)?.[0]; assert.ok(link, "Verification email is captured locally.");
      const verified = await auth.handler(new Request(link, { headers: { origin: baseURL, "x-real-ip": ip } })); assert.equal(verified.status, 302);
      return { id: user.id, email, role: "seller", emailVerified: true, cookie: verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ") };
    }
    const cosy = await identity("assigned-cosy", "CosyHousePrints merchant"), botanical = await identity("assigned-botanical", "Botanical Prints merchant"), hidden = await identity("assigned-hidden", "Unassigned third merchant");
    const operator = await identity("assigned-operator", "Assigned client operator"), outsider = await identity("assigned-outsider"), admin = await identity("assigned-admin");
    await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
    const [cosyResolved, botanicalResolved, hiddenResolved, personalResolved] = await Promise.all([resolvePersonalWorkspace(database.prisma, cosy), resolvePersonalWorkspace(database.prisma, botanical), resolvePersonalWorkspace(database.prisma, hidden), resolvePersonalWorkspace(database.prisma, operator)]);
    const cosyWorkspace = { ...cosyResolved, name: "CosyHousePrints" }, botanicalWorkspace = { ...botanicalResolved, name: "Botanical Prints" }, hiddenWorkspace = { ...hiddenResolved, name: "PP041-HIDDEN-THIRD-MERCHANT" }, personalWorkspace = { ...personalResolved, name: "Operator personal workspace" };
    for (const [workspace, name] of [[cosyWorkspace, "CosyHousePrints"], [botanicalWorkspace, "Botanical Prints"], [hiddenWorkspace, "PP041-HIDDEN-THIRD-MERCHANT"], [personalWorkspace, "Operator personal workspace"]] as const) {
      await database.prisma.workspace.update({ where: { id: workspace.id }, data: { name } }); workspace.name = name;
    }
    const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async (message) => { invitationEmails.push(message); } });
    async function invite(owner: AssignedWorkIdentity, workspaceId: string) {
      await invitations.invite(owner, workspaceId, operator.email, "operator");
      const raw = invitationEmails.findLast((message) => message.to.toLowerCase() === operator.email)?.text.match(/https?:\/\/\S+/u)?.[0]; assert.ok(raw);
      const link = new URL(raw), token = link.searchParams.get("token") ?? link.pathname.split("/").filter(Boolean).at(-1); assert.ok(token);
      const accepted = await invitations.accept(operator, token); assert.equal(accepted.workspaceId, workspaceId);
    }
    await invite(cosy, cosyWorkspace.id); await invite(botanical, botanicalWorkspace.id);
    let instant = new Date("2026-12-03T12:00:00Z"); const now = () => new Date(instant), tick = (milliseconds = 1001) => { instant = new Date(instant.getTime() + milliseconds); };
    const drafts = createDraftRepository(database.prisma), tasks = createTaskRepository(database.prisma, { now }), approvals = createApprovalRepository(database.prisma, { now });
    const cosyDraft = await drafts.create(cosy, cosyWorkspace.id, { title: "CosyHousePrints nursery launch" }), botanicalDraft = await drafts.create(botanical, botanicalWorkspace.id, { title: "Botanical nursery launch" }), hiddenDraft = await drafts.create(hidden, hiddenWorkspace.id, { title: "PP041-HIDDEN-LISTING" }), personalDraft = await drafts.create(operator, personalWorkspace.id, { title: "Operator personal project" });
    const cosyTasks = [], botanicalTasks = [];
    for (let index = 0; index < 16; index++) {
      cosyTasks.push(await tasks.create(cosy, cosyWorkspace.id, { checklistSourceId: "01.07", listingId: cosyDraft.id, title: "Collect nursery launch assets", expectedEvidence: "Record the source master asset reference supplied for this merchant.", evidenceRequired: true, dueDate: "2026-12-03", assigneeId: operator.id }));
      botanicalTasks.push(await tasks.create(botanical, botanicalWorkspace.id, { checklistSourceId: "01.07", listingId: botanicalDraft.id, title: "Collect nursery launch assets", expectedEvidence: "Record the source master asset reference supplied for this merchant.", evidenceRequired: true, dueDate: "2026-12-02", assigneeId: operator.id }));
    }
    const hiddenTask = await tasks.create(hidden, hiddenWorkspace.id, { checklistSourceId: "01.07", listingId: hiddenDraft.id, title: "PP041-HIDDEN-THIRD-TASK", expectedEvidence: "A third merchant's private work evidence.", evidenceRequired: true, dueDate: "2026-12-01", assigneeId: hidden.id });
    const personalTask = await tasks.create(operator, personalWorkspace.id, { checklistSourceId: "16.03", listingId: personalDraft.id, title: "Operator personal assets", expectedEvidence: "Private personal workspace evidence.", evidenceRequired: true, dueDate: "2026-12-01", assigneeId: operator.id });
    const approval = await approvals.request(cosy, cosyWorkspace.id, cosyDraft.id, { titleVersion: 1, approverId: cosy.id, dueDate: "2026-12-04", changeSummary: "Merchant reviews the exact saved nursery title." });
    globalThis.fetch = async () => { externalCalls++; throw new Error("Live external providers are disabled in assigned client work fixtures."); };
    const store = renderFixtureStorage();
    let proof: Awaited<ReturnType<typeof readyBuyerProofCatalogue>> | null = null;
    let proofVersionId: string | null = null;
    if (options.proof) {
      const shop = await createShopRepository(database.prisma).create(cosy, cosyWorkspace.id, { name: "CosyHousePrints proof fixture" });
      proof = await readyBuyerProofCatalogue({ database: database.prisma, actor: cosy, workspaceId: cosyWorkspace.id, store, now }, shop.id);
      await proof.generate(null); const ready = await proof.drain(); proofVersionId = currentBuyerProof(ready).id;
    }
    return { database, auth, baseURL, secret, emails, invitationEmails, cosy, botanical, hidden, operator, outsider, admin, cosyWorkspace, botanicalWorkspace, hiddenWorkspace, personalWorkspace, cosyDraft, botanicalDraft, hiddenDraft, personalDraft, cosyTasks, botanicalTasks, hiddenTask, personalTask, approval, invitations, invite, drafts, tasks, approvals, store, proof, proofVersionId, now, tick, close, externalCalls: () => externalCalls };
  } catch (error) { await close(); throw error; }
}
