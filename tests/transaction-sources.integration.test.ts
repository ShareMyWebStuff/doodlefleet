import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { createApprovalRepository } from "../lib/workspaces/approvals";
import { createTransactionService } from "../lib/transactions/service";
import { collectTransactionSources } from "../lib/transactions/sources";
import { calculateTransactionContribution } from "../lib/transactions/calculations";
import type { FinancialContributionPart } from "../lib/transactions/source-policy";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors } from "./helpers/listing-editor-fixtures";
import { readyTransactionSources } from "./helpers/transaction-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";
import { receiptPrivateSentinels } from "./helpers/etsy-receipt-fixtures";

test("PP038 source reconciliation preserves purchased forecasts and rejects ambiguous receipt, tax and payment assumptions", { timeout: 240_000 }, async (t) => {
  const database = await createTestDatabase(), originalFetch = globalThis.fetch;
  t.after(async () => { globalThis.fetch = originalFetch; await database.close(); });
  globalThis.fetch = async () => { throw new Error("Source reconciliation verification uses only retained records and local fixtures."); };
  const { owner, workspace, shopA } = await listingEditorActors(database, "https://doodlefleet.example.test", randomBytes(36).toString("base64url")), fixture = await readyTransactionSources({ database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage() }, shopA.id), service = createTransactionService({ database: database.prisma, now: fixture.now });
  const collect = (orderId: string) => database.prisma.$transaction((tx) => collectTransactionSources(tx, workspace.id, shopA.id, orderId, fixture.now()));
  const calculate = (source: Awaited<ReturnType<typeof collect>>) => calculateTransactionContribution(source.entries.map((row, index) => ({ ...row, entryId: `source-${index}`, orderId: row.orderId!, lineId: row.lineId ?? null })) as FinancialContributionPart[], source.issues);
  let next = 38138901;
  async function receipt(change: (raw: typeof fixture.raw) => void) {
    const raw = structuredClone(fixture.raw), id = next++;
    raw.receipt_id = id; raw.transactions[0].receipt_id = id; raw.transactions[0].transaction_id = id + 10_000_000; change(raw);
    return fixture.ingest(raw);
  }
  await t.test("gross uses original unit price and quantity while subtotal is already discounted; PP023 shipping is never silently shared", async () => {
    const source = await collect(fixture.order.order.id), gross = source.entries.find((row) => row.category === "gross")!, discount = source.entries.find((row) => row.category === "discount")!, production = source.entries.find((row) => row.source === "pricing_estimate" && row.category === "supplier_production")!, shipping = source.entries.find((row) => row.source === "pricing_estimate" && row.category === "supplier_postage")!;
    assert.equal(gross.amountMinor, 4000); assert.equal(discount.amountMinor, 400); assert.equal(production.amountMinor, 1100); assert.equal(shipping.amountMinor, 800); assert.equal(calculate(source).currencies[0].confirmedMinor, 3900); assert.equal(source.issues.filter((issue) => issue.blocking !== false).length, 0);
    assert.ok(production.evidence.includes(fixture.approvedPrice.id)); assert.ok(production.evidence.includes("Purchased quantity 2")); assert.ok(shipping.evidence.includes("per-unit"));
    const serialized = JSON.stringify(source.entries); for (const sentinel of receiptPrivateSentinels) assert.ok(!serialized.includes(sentinel));
  });
  await t.test("a later retroactive price approval does not rewrite the already captured purchase-time forecast", async () => {
    const before = await service.order(owner, workspace.id, fixture.order.order.id), retained = before.entries.find((row) => row.category === "supplier_production" && row.status === "estimate")!; assert.equal(retained.amountMinor, 1100);
    const initial = await fixture.pricing.get(owner, workspace.id, fixture.profileId); fixture.setTime("2026-12-04T09:00:00Z");
    await fixture.pricing.save(owner, workspace.id, fixture.profileId, { expectedRevision: 1, requestKey: randomUUID(), costMode: "assumption", sourceReference: "A genuinely later revised estimate, deliberately effective before this test purchase. It must not rewrite the prior captured financial source.", effectiveFrom: "2026-12-03T07:00:00Z", inputs: { ...initial.current.snapshot.inputs, productionCostMinor: 700 } });
    const request = await fixture.pricing.requestApproval(owner, workspace.id, fixture.profileId, { revision: 2, dueDate: "2026-12-06", changeSummary: "The changed profile is a new immutable approval, not a rewrite of an earlier transaction estimate." });
    await createApprovalRepository(database.prisma, { now: fixture.now }).decide(owner, workspace.id, request.id, { titleVersion: request.titleVersion, pricingRevision: 2, decision: "approved", reason: "Owner accepts the later source version without changing old financial observations." });
    const after = await service.order(owner, workspace.id, fixture.order.order.id), original = after.entries.find((row) => row.id === retained.id)!;
    assert.equal(original.amountMinor, 1100); assert.equal(after.entries.filter((row) => row.category === "supplier_production" && row.status === "estimate").length, 1); assert.ok(original.evidence.includes(fixture.approvedPrice.id)); assert.ok(!after.sourceIssues.some((issue) => issue.code === "source_discrepancy"));
  });
  await t.test("a mismatched discounted subtotal is an explicit exception, never a second discount deduction", async () => {
    const order = await receipt((raw) => { raw.subtotal.amount = "4000"; }), source = await collect(order.order.id), result = calculate(source);
    assert.ok(source.issues.some((issue) => issue.code === "receipt_discount_mismatch")); assert.equal(result.currencies[0].confirmedMinor, 3900); assert.equal(result.complete, false);
  });
  await t.test("overlapping tax and VAT are not added, and tax is never treated as contribution", async () => {
    const order = await receipt((raw) => { raw.total_tax_cost.amount = "100"; raw.total_vat_cost.amount = "100"; raw.grandtotal.amount = "4000"; }), source = await collect(order.order.id), result = calculate(source);
    assert.ok(source.issues.some((issue) => issue.code === "receipt_tax_overlap")); assert.equal(source.entries.filter((row) => row.category === "tax").reduce((sum, row) => sum + (row.amountMinor ?? 0), 0), 100); assert.equal(result.currencies[0].confirmedMinor, 3900); assert.equal(result.complete, false);
  });
  await t.test("positive-tax refunds retain their real reference/date but cannot invent an unsupplied merchant/tax split", async () => {
    const order = await receipt((raw) => { raw.total_tax_cost.amount = "200"; raw.grandtotal.amount = "4100"; }); fixture.setTime("2026-12-04T12:00:00Z");
    await fixture.refunds.recordExternalFact(owner, workspace.id, order.order.id, { amountMinor: 500, currency: "GBP", lines: [{ lineId: order.lines[0].id, quantity: 1 }], reason: "Fixture refund already completed externally; no tax allocation was supplied.", channel: "etsy_manual", externalReference: "ETSY-TAXED-REFUND-ORIGINAL", outcome: "confirmed", completedAt: "2026-12-04T10:00:00Z", evidence: "Local evidence of the exact external refund only; no live API call or tax allocation.", confirmed: true, requestKey: randomUUID() });
    const source = await collect(order.order.id), refund = source.entries.find((row) => row.category === "refund")!;
    assert.equal(refund.reference, "ETSY-TAXED-REFUND-ORIGINAL"); assert.equal(refund.occurredAt.toISOString(), "2026-12-04T10:00:00.000Z"); assert.ok(source.issues.some((issue) => issue.code === "refund_tax_allocation")); assert.equal(calculate(source).complete, false);
  });
  await t.test("a never-paid initial receipt cannot manufacture confirmed income through verified ingestion", async () => {
    const receiptId = String(next);
    // PP031 deliberately discards a new unpaid receipt. The fixture helper's
    // final retained-order lookup therefore has no record to return.
    await assert.rejects(receipt((raw) => { raw.is_paid = false; raw.status = "open"; raw.transactions[0].paid_timestamp = null as unknown as number; }), (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P2025"));
    assert.equal(await database.prisma.etsyOrderReceipt.count({ where: { workspaceId: workspace.id, shopId: shopA.id, receiptId } }), 0);
    const source = await database.prisma.$transaction((tx) => collectTransactionSources(tx, workspace.id, shopA.id, undefined, fixture.now()));
    assert.ok(!source.entries.some((row) => row.source === "etsy_receipt" && row.reference.includes(`/${receiptId}/`)));
  });
});
