import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createTestDatabase } from "./helpers/database";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createCustomerCaseService } from "../lib/customer-cases/service";

test("PP036 overdue and status filters intersect without exposing resolved cases as overdue", async (t) => {
  const database = await createTestDatabase();
  t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: randomUUID(), name: "Case queue merchant", email: "case-filter@example.test", emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, actor), shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "Case filter shop" });
  const service = createCustomerCaseService({ database: database.prisma, now: () => new Date("2026-12-03T12:00:00Z") });
  const opened = await service.create(actor, workspace.id, { shopId: shop.id, kind: "presale", title: "A3 frame question", enquiry: "Is an A3 light-oak frame available?", assigneeId: actor.id, responseDeadline: "2026-12-03T11:00:00Z", nextAction: "Reply to the frame question.", requestKey: randomUUID() });
  const filters = (status: string, view = "overdue") => service.list(actor, workspace.id, { shopId: shop.id, status, view });
  assert.equal((await filters("open")).total, 1);
  assert.equal((await filters("resolved")).total, 0);
  await service.resolve(actor, workspace.id, opened.record.id, { revision: opened.record.revision, reason: "Recorded the fixture enquiry as resolved.", evidenceIds: [], requestKey: randomUUID() });
  assert.equal((await filters("resolved", "all")).total, 1);
  assert.equal((await filters("resolved")).total, 0);
  assert.equal((await filters("open")).total, 0);
  assert.equal(await database.prisma.order.count({ where: { workspaceId: workspace.id } }), 0);
});
