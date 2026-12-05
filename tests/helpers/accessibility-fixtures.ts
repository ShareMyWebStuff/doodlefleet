import assert from "node:assert/strict";
import { supplierConnectionActors } from "./supplier-connection-fixtures";
import { readyOrderReadinessCatalogue, readinessFixtureIds } from "./order-readiness-fixtures";
import { renderFixtureStorage } from "./render-storage";
import type { TestDatabase } from "./database";
import { readyJobStatesFixture } from "./service-measurements-fixtures";
import { resolvePersonalWorkspace } from "../../lib/data/workspaces";
import { createDraftRepository } from "../../lib/workspaces/drafts";
import { createApprovalRepository } from "../../lib/workspaces/approvals";

/** Existing verified seller accounts, catalogue and imported receipts. All
 * provider/file bytes are fixture adapters; browser changes use normal routes. */
export async function accessibilityFixtures(database: TestDatabase, baseURL: string, secret: string) {
  const actors = await supplierConnectionActors(database, baseURL, secret);
  const store = renderFixtureStorage(), now = () => new Date();
  const readiness = await readyOrderReadinessCatalogue({ database: database.prisma, actor: actors.owner, workspaceId: actors.workspace.id, store, now }, actors.shopA.id);
  const detail = await readiness.readinessService.get(actors.owner, actors.workspace.id, readiness.order.order.id);
  const line = detail.lines.find((item) => item.transactionId === readinessFixtureIds.nurseryTransaction);
  const sibling = detail.lines.find((item) => item.transactionId === readinessFixtureIds.kingfisherTransaction);
  const mappingHold = line?.holds.find((hold) => hold.code === "supplier_mapping" && hold.status === "open");
  const wordingHold = line?.holds.find((hold) => hold.code === "buyer_wording" && hold.status === "open");
  assert.ok(line && sibling?.ready && mappingHold && wordingHold);
  const jobs = await readyJobStatesFixture(database, actors.owner, actors.workspace.id, store, now);
  async function emptySeller(name: string, address: number) {
    const email = `${name.toLowerCase().replaceAll(" ", "-")}@example.test`, ip = `192.0.2.${address}`;
    const signup = await actors.auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, {
      method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": ip },
      body: JSON.stringify({ name, email, password: "SupplierFixture1234!", callbackURL: "/dashboard" }),
    }));
    assert.equal(signup.status, 200);
    const { user } = await signup.json();
    const verificationURL = actors.emails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/u)?.[0];
    assert.ok(verificationURL, "First-run verification email is captured locally.");
    const verified = await actors.auth.handler(new Request(verificationURL, { headers: { origin: baseURL, "x-real-ip": ip } }));
    assert.equal(verified.status, 302);
    const identity = { id: user.id, email, role: "seller", emailVerified: true, cookie: verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ") };
    const personal = await resolvePersonalWorkspace(database.prisma, identity);
    const workspace = await database.prisma.workspace.findUniqueOrThrow({ where: { id: personal.id }, select: { id: true, name: true, ownerId: true } });
    return { identity, workspace };
  }
  const firstRun = await emptySeller("First-run seller", 21), shopFirst = await emptySeller("Shop-first seller", 22), unrelated = await emptySeller("Unrelated seller", 23);
  const reviewDraft = await createDraftRepository(database.prisma).create(actors.owner, actors.workspace.id, { title: "Fixture title awaiting reviewer" });
  const reviewerApproval = await createApprovalRepository(database.prisma).request(actors.owner, actors.workspace.id, reviewDraft.id, { titleVersion: 1, approverId: actors.reviewer.id, dueDate: now().toISOString().slice(0, 10), changeSummary: "Review the fixture seller's first proposed title." });
  return { ...actors, store, readiness, jobs, firstRun, shopFirst, unrelated, reviewDraft, reviewerApproval, lineId: line.id, mappingHoldId: mappingHold.id, wordingHoldId: wordingHold.id, siblingLineId: sibling.id, password: "SupplierFixture1234!" };
}
