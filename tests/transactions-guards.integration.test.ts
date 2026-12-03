import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createTransactionService } from "../lib/transactions/service";
import { transactionMutationSource } from "../lib/transactions/data";
import { lockWorkspace } from "../lib/workspaces/access";
import { createTestDatabase } from "./helpers/database";
import { readyTransactionSources } from "./helpers/transaction-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP038 raw financial guards preserve one charge, complete immutable allocations and exact shop/order identities", { timeout: 180_000 }, async (t) => {
  const database = await createTestDatabase(); t.after(() => database.close());
  const owner = await database.prisma.user.create({ data: { id: randomUUID(), name: "Financial guard merchant", email: `financial-guard-${randomUUID()}@example.test`, role: "seller", emailVerified: true, banned: false } }), workspace = await resolvePersonalWorkspace(database.prisma, owner), shops = createShopRepository(database.prisma), firstShop = await shops.create(owner, workspace.id, { name: "Guard fixture merchant" }), secondShop = await shops.create(owner, workspace.id, { name: "Same account, second shop" }), originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Financial guard verification cannot use live providers or move money."); }; t.after(() => { globalThis.fetch = originalFetch; });
  const fixture = await readyTransactionSources({ database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage() }, firstShop.id), service = createTransactionService({ database: database.prisma, now: fixture.now });
  const copy = structuredClone(fixture.raw); copy.receipt_id = 38138991; for (const line of copy.transactions) { line.receipt_id = copy.receipt_id; line.transaction_id = 48138991; } const secondOrder = await fixture.ingest(copy);
  const base = { shopId: firstShop.id, source: "supplier_statement", category: "supplier_charge", status: "confirmed", amountMinor: 1600, currency: "GBP", occurredAt: fixture.dates.charges, description: "One fixture bill covering production and supplier postage.", evidence: "Merchant inspected one exact original supplier statement; no actual charge was made.", confirmed: true };
  let chargeId = "";
  await t.test("an account charge cannot be recorded once per shop or overwritten on replay", async () => {
    const recorded = await service.record(owner, workspace.id, { ...base, reference: "WORKSPACE-SUPPLIER-ACCOUNT-BILL-16", requestKey: randomUUID() }); chargeId = recorded.entry.id;
    await assert.rejects(service.record(owner, workspace.id, { ...base, shopId: secondShop.id, reference: "WORKSPACE-SUPPLIER-ACCOUNT-BILL-16", requestKey: randomUUID() }), /already retained/u);
    await assert.rejects(service.record(owner, workspace.id, { ...base, amountMinor: 1700, reference: "WORKSPACE-SUPPLIER-ACCOUNT-BILL-16", requestKey: randomUUID() }), /different financial facts/u);
    assert.equal(await database.prisma.transactionEntry.count({ where: { workspaceId: workspace.id, reference: "WORKSPACE-SUPPLIER-ACCOUNT-BILL-16" } }), 1);
    assert.equal((await service.detail(owner, workspace.id, chargeId)).entry.amountMinor, 1600);
  });
  async function rawAllocation(parts: { orderId: string; lineId: string | null; category: string; amountMinor: number }[]) {
    return database.prisma.$transaction(async (tx) => {
      await lockWorkspace(tx, workspace.id); await transactionMutationSource(tx, workspace.id, owner.id, fixture.now());
      const allocation = await tx.transactionAllocation.create({ data: { workspaceId: workspace.id, entryId: chargeId, number: 1, reason: "Attempt exact financial attribution through the database guard.", actorId: owner.id, actorName: owner.name, requestKey: randomUUID(), fingerprint: "a".repeat(64) } });
      for (const part of parts) await tx.transactionAllocationPart.create({ data: { ...part, workspaceId: workspace.id, allocationId: allocation.id, componentKey: `${part.category}:${part.lineId ?? "order"}` } });
      await tx.transactionEntry.update({ where: { id: chargeId }, data: { currentAllocation: 1 } });
    });
  }
  await t.test("deferred reconciliation rejects an incomplete breakdown and a foreign order's line without modifying the last saved entry", async () => {
    await assert.rejects(rawAllocation([{ orderId: fixture.order.order.id, lineId: fixture.line.id, category: "supplier_production", amountMinor: 1200 }]));
    await assert.rejects(rawAllocation([{ orderId: fixture.order.order.id, lineId: secondOrder.lines[0].id, category: "supplier_production", amountMinor: 1600 }]));
    assert.equal((await service.detail(owner, workspace.id, chargeId)).entry.currentAllocation, 0); assert.equal(await database.prisma.transactionAllocation.count({ where: { entryId: chargeId } }), 0);
    const original = await database.prisma.transactionEntry.findUniqueOrThrow({ where: { id: chargeId } });
    await assert.rejects(database.prisma.transactionEntry.update({ where: { id: chargeId }, data: { amountMinor: 1500 } }));
    assert.deepEqual(await database.prisma.transactionEntry.findUniqueOrThrow({ where: { id: chargeId } }), original);
  });
  await t.test("a committed allocation cannot gain zero-value components without a new audited revision", async () => {
    const recorded = await service.allocate(owner, workspace.id, chargeId, { expectedRevision: 0, parts: [{ orderId: fixture.order.order.id, lineId: fixture.line.id, category: "supplier_production", amountMinor: 1200 }, { orderId: fixture.order.order.id, category: "supplier_postage", amountMinor: 400 }], reason: "The exact two components settle one supplier bill.", confirmed: true, requestKey: randomUUID() });
    const allocationId = recorded.allocations[0].id;
    await assert.rejects(database.prisma.$transaction(async (tx) => { await lockWorkspace(tx, workspace.id); await transactionMutationSource(tx, workspace.id, owner.id, fixture.now()); await tx.transactionAllocationPart.create({ data: { workspaceId: workspace.id, allocationId, orderId: secondOrder.order.id, lineId: secondOrder.lines[0].id, category: "supplier_production", amountMinor: 0, componentKey: `supplier_production:${secondOrder.lines[0].id}` } }); }));
    const after = await service.detail(owner, workspace.id, chargeId); assert.equal(after.entry.parts.length, 2); assert.equal(after.allocations.length, 1); assert.equal(after.entry.parts.reduce((sum, part) => sum + part.amountMinor, 0), 1600);
  });
  await t.test("competing reassignment decisions produce one next revision while preserving the previous complete allocation", async () => {
    const candidates = [fixture.order, secondOrder].map((order) => service.allocate(owner, workspace.id, chargeId, { expectedRevision: 1, parts: [{ orderId: order.order.id, lineId: order.lines[0].id, category: "supplier_production", amountMinor: 1200 }, { orderId: order.order.id, category: "supplier_postage", amountMinor: 400 }], reason: "Merchant explicitly checked this candidate order; only one concurrent decision may become current.", confirmed: true, requestKey: randomUUID() }));
    const settled = await Promise.allSettled(candidates); assert.equal(settled.filter((item) => item.status === "fulfilled").length, 1); assert.equal(settled.filter((item) => item.status === "rejected").length, 1);
    const current = await service.detail(owner, workspace.id, chargeId); assert.equal(current.entry.currentAllocation, 2); assert.equal(current.allocations.length, 2); assert.ok(current.allocations.every((allocation) => allocation.parts.reduce((sum, part) => sum + part.amountMinor, 0) === 1600));
    assert.equal(current.history.filter((event) => event.event === "allocated").length, 2); assert.equal(await database.prisma.transactionEntry.count({ where: { id: chargeId } }), 1);
  });
});
