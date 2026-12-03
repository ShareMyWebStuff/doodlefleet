import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createTransactionService } from "../lib/transactions/service";
import { transactionMutationSource } from "../lib/transactions/data";
import { lockWorkspace } from "../lib/workspaces/access";
import { createTestDatabase } from "./helpers/database";

test("PP039 shop-wide payouts and service charges retain separate immutable financial facts", { timeout: 180_000 }, async (t) => {
  const database = await createTestDatabase(); t.after(() => database.close());
  const owner = await database.prisma.user.create({ data: { id: randomUUID(), name: "Period report merchant", email: `period-movements-${randomUUID()}@example.test`, role: "seller", emailVerified: true, banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, owner), shop = await createShopRepository(database.prisma).create(owner, workspace.id, { name: "Period report fixture" });
  const service = createTransactionService({ database: database.prisma, now: () => new Date("2026-12-03T12:00:00Z") });
  const base = { shopId: shop.id, source: "merchant_record", status: "confirmed", amountMinor: 1200, currency: "GBP", occurredAt: "2026-12-01T09:00:00Z", description: "Merchant records an external movement or charge; no money is moved.", evidence: "Fixture reference inspected locally.", confirmed: true };
  let payoutId = "";
  await t.test("actual movements and service charges are retained once and are not unmatched trading exceptions", async () => {
    for (const category of ["payout_in", "payout_out", "peppypress_service_charge"]) {
      const results = await Promise.all([1, 2].map(() => service.record(owner, workspace.id, { ...base, category, reference: `PERIOD-${category}`, requestKey: randomUUID() })));
      assert.equal(results[0].entry.id, results[1].entry.id);
      assert.equal(results[0].entry.unallocated, false); assert.equal(results[0].canAllocate, false);
      if (category === "payout_in") payoutId = results[0].entry.id;
    }
    const result = await service.list(owner, workspace.id);
    assert.equal(result.entries.length, 3); assert.equal(result.counts.unallocated, 0); assert.equal(result.counts.exceptions, 0);
    assert.equal(await database.prisma.transactionAllocation.count({ where: { workspaceId: workspace.id } }), 0);
  });
  await t.test("direct requests cannot estimate shop-wide movements or attach an order or line claim", async () => {
    await assert.rejects(async () => service.record(owner, workspace.id, { ...base, category: "payout_in", status: "estimate", reference: "ESTIMATED-PAYOUT", requestKey: randomUUID() }), /cannot be estimated/u);
    for (const field of ["orderId", "lineId", "replacementRevisionId", "externalOrderReference", "supplierOrderId", "externalTransactionId"]) {
      await assert.rejects(async () => service.record(owner, workspace.id, { ...base, category: "peppypress_service_charge", reference: `FORBIDDEN-${field}`, [field]: randomUUID(), requestKey: randomUUID() }), /shop-wide entries/u);
    }
    assert.equal(await database.prisma.transactionEntry.count({ where: { workspaceId: workspace.id } }), 3);
  });
  await t.test("the database also rejects allocation of a payout and retains its original observation", async () => {
    const previous = await database.prisma.transactionEntry.findUniqueOrThrow({ where: { id: payoutId } });
    await assert.rejects(database.prisma.$transaction(async (tx) => {
      await lockWorkspace(tx, workspace.id); await transactionMutationSource(tx, workspace.id, owner.id, new Date("2026-12-03T12:00:00Z"));
      await tx.transactionAllocation.create({ data: { workspaceId: workspace.id, entryId: payoutId, number: 1, reason: "Attempt to turn a payout into merchant order income.", actorId: owner.id, actorName: owner.name, requestKey: randomUUID(), fingerprint: "a".repeat(64) } });
    }));
    assert.deepEqual(await database.prisma.transactionEntry.findUniqueOrThrow({ where: { id: payoutId } }), previous);
    assert.equal(await database.prisma.transactionAllocation.count({ where: { entryId: payoutId } }), 0);
  });
  await t.test("reusing a movement reference with a changed amount cannot rewrite the retained period", async () => {
    await assert.rejects(async () => service.record(owner, workspace.id, { ...base, category: "payout_in", amountMinor: 1300, reference: "PERIOD-payout_in", requestKey: randomUUID() }), /different financial facts/u);
    assert.equal((await service.detail(owner, workspace.id, payoutId)).entry.amountMinor, 1200);
  });
});
