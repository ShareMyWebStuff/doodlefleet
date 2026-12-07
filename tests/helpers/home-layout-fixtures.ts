import assert from "node:assert/strict";
import { createDoodleFleetAuth, type AuthEmail } from "../../lib/auth/config";
import { resolvePersonalWorkspace } from "../../lib/data/workspaces";
import { createDraftRepository } from "../../lib/workspaces/drafts";
import { createHomeRepository } from "../../lib/workspaces/home";
import { createShopRepository } from "../../lib/workspaces/shops";
import { createTaskRepository } from "../../lib/workspaces/tasks";
import type { TestDatabase } from "./database";

/** Verified fixture sessions and local drafts; never uses a live account or provider. */
export async function homeLayoutFixtures(database: TestDatabase, baseURL: string, secret: string) {
  const emails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, trustRailwayProxy: true, sendEmail: async (email) => { emails.push(email); } });
  let number = 0;
  async function seller(name: string) {
    const address = `192.0.2.${++number}`, email = `home-layout-${number}@example.test`;
    const response = await auth.handler(new Request(`${baseURL}/api/auth/sign-up/email`, {
      method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": address },
      body: JSON.stringify({ name, email, password: "HomeLayoutFixture1234!", callbackURL: "/dashboard" }),
    }));
    assert.equal(response.status, 200);
    const { user } = await response.json();
    const verification = emails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/u)?.[0];
    assert.ok(verification);
    const verified = await auth.handler(new Request(verification, { headers: { origin: baseURL, "x-real-ip": address } }));
    assert.equal(verified.status, 302);
    const identity = { id: user.id as string, name, email, role: "seller", emailVerified: true, cookie: verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ") };
    const personal = await resolvePersonalWorkspace(database.prisma, identity);
    const workspace = await database.prisma.workspace.findUniqueOrThrow({ where: { id: personal.id }, select: { id: true, name: true } });
    return { identity, workspace };
  }
  const returning = await seller("Returning seller"), empty = await seller("First-time seller"), shopOnly = await seller("Shop-first seller"), reviewer = await seller("Draft reviewer");
  const title = "Personalised sunshine safari nursery wall art for a welcoming gallery, with a very long collection reference " + "SUNSHINE".repeat(10);
  const draft = await createDraftRepository(database.prisma).create(returning.identity, returning.workspace.id, { title });
  const task = await createTaskRepository(database.prisma).create(returning.identity, returning.workspace.id, {
    checklistSourceId: "01.07", title: "Review the nursery print before launch", expectedEvidence: "A fixture review note.",
    evidenceRequired: false, dueDate: "2026-12-31", assigneeId: returning.identity.id, listingId: draft.id,
  });
  await createHomeRepository(database.prisma).setMilestone(returning.identity, returning.workspace.id, { taskId: task.id });
  const shops = createShopRepository(database.prisma);
  await shops.create(returning.identity, returning.workspace.id, { name: "Sunshine nursery prints" });
  await shops.create(shopOnly.identity, shopOnly.workspace.id, { name: "A shop awaiting its first draft" });
  await database.prisma.workspaceMembership.create({ data: { workspaceId: returning.workspace.id, userId: reviewer.identity.id, role: "reviewer" } });
  return { returning, empty, shopOnly, reviewer, draft, task };
}
