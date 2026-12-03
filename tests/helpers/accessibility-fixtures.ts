import assert from "node:assert/strict";
import { supplierConnectionActors } from "./supplier-connection-fixtures";
import { readyOrderReadinessCatalogue, readinessFixtureIds } from "./order-readiness-fixtures";
import { renderFixtureStorage } from "./render-storage";
import type { TestDatabase } from "./database";
import { readyJobStatesFixture } from "./service-measurements-fixtures";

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
  return { ...actors, store, readiness, jobs, lineId: line.id, mappingHoldId: mappingHold.id, wordingHoldId: wordingHold.id, siblingLineId: sibling.id, password: "SupplierFixture1234!" };
}
