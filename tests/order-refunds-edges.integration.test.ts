import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { createOrderRefundService } from "../lib/order-refunds/service";
import { orderRefundMutationSource, refundJson } from "../lib/order-refunds/data";
import { refundHash } from "../lib/order-refunds/policy";
import { createEtsyReceiptService } from "../lib/etsy-receipts/service";
import { createEtsyReceiptWorker } from "../lib/etsy-receipts/worker";
import { createSupplierOrderService } from "../lib/supplier-orders/service";
import { createApprovalRepository } from "../lib/workspaces/approvals";
import { createTaskRepository } from "../lib/workspaces/tasks";
import { createHomeRepository } from "../lib/workspaces/home";
import { createCustomerCaseService } from "../lib/customer-cases/service";
import { WorkspaceAccessError, type WorkspaceActor } from "../lib/workspaces/access";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors } from "./helpers/listing-editor-fixtures";
import { etsyImportConnectionFixture } from "./helpers/etsy-import-fixtures";
import { etsyReceiptConnectionFixture, etsyRawReceipt, etsyRawTransaction } from "./helpers/etsy-receipt-fixtures";

const denied = (status: number) => (error: unknown) => error instanceof WorkspaceAccessError && error.status === status;
test("PP037 exact refund financial guards preserve original payments, concurrent reservations and unattributed receipt evidence", { timeout: 180_000 }, async (t) => {
  const database = await createTestDatabase(); t.after(() => database.close());
  const actors = await listingEditorActors(database, "https://doodlefleet.example.test", randomBytes(48).toString("hex")), { owner, operator, reviewer, stranger, workspace, shopB } = actors;
  let instant = new Date("2026-12-03T12:00:00Z"); const now = () => new Date(instant), wid = workspace.id;
  const linked = await etsyImportConnectionFixture({ database: database.prisma, actor: owner, workspaceId: wid, shopId: shopB.id, now, rows: [] }), connection = await etsyReceiptConnectionFixture({ database: database.prisma, actor: owner, workspaceId: wid, shopId: shopB.id, now }, linked, []);
  const receipts = createEtsyReceiptService({ database: database.prisma, checkConnection: (...args) => connection.connection.assertReceiptReadAllowed(...args), now, scheduleEnabled: false }), worker = createEtsyReceiptWorker({ database: database.prisma, withSession: connection.withSession, checkConnection: (...args) => connection.connection.assertReceiptReadAllowed(...args), now, scheduleEnabled: false, maxAttempts: 1, retryDelayMs: 0 });
  const refunds = createOrderRefundService({ database: database.prisma, now }), orders = createSupplierOrderService({ database: database.prisma, now }), approvals = createApprovalRepository(database.prisma, { now }), tasks = createTaskRepository(database.prisma, { now });
  await orders.grant(owner, wid, shopB.id, { userId: operator.id, expiresAt: "2026-12-05T12:00:00Z", reason: "Only this exact shop's order release and operational records; no financial approval authority.", confirmed: true, requestKey: randomUUID() });
  let serial = 0;
  async function ingest(raw: ReturnType<typeof etsyRawReceipt>) {
    const rows = connection.rows(), found = rows.findIndex((value) => value.receipt_id === raw.receipt_id); if (found < 0) rows.push(raw); else rows[found] = raw; connection.setRows(rows);
    const job = await receipts.refreshCurrentReceipt(owner, wid, shopB.id, { receiptId: String(raw.receipt_id), requestKey: randomUUID() });
    for (let index = 0; index < 8; index++) { const current = await receipts.job(owner, wid, job.job.id); if (current.job.status === "completed") break; assert.ok(["queued", "running"].includes(current.job.status), JSON.stringify(current.job)); await worker.runOnce(); }
    const current = await receipts.job(owner, wid, job.job.id); assert.equal(current.job.status, "completed", JSON.stringify(current.job));
    return database.prisma.etsyOrderReceipt.findUniqueOrThrow({ where: { workspaceId_externalShopId_receiptId: { workspaceId: wid, externalShopId: linked.externalShopId, receiptId: String(raw.receipt_id) } }, include: { transactions: true } });
  }
  async function sale() {
    const id = String(39100000 + ++serial), raw = etsyRawReceipt({ id, updated: Math.floor(instant.getTime() / 1000) - 20, transactions: [etsyRawTransaction({ id: String(49100000 + serial), receiptId: id, quantity: 2, priceMinor: 2000 })] });
    raw.grandtotal.amount = "4000"; raw.subtotal.amount = "4000"; raw.total_price.amount = "4000"; raw.total_shipping_cost.amount = "0";
    const receipt = await ingest(raw); return { raw, receipt, orderId: receipt.orderId, line: receipt.transactions[0] };
  }
  async function draft(orderId: string, amountMinor: number, actor: WorkspaceActor = owner) {
    const before = await refunds.detail(actor, wid, orderId), result = await refunds.save(actor, wid, orderId, { expectedRevision: 0, amountMinor, currency: "GBP", lines: [{ lineId: before.lines[0].id, quantity: 1 }], reason: "Exact fixture partial refund; no money moves through DoodleFleet.", requestKey: randomUUID() });
    const row = result.refunds.find((item) => !before.refunds.some((old) => old.id === item.id))!; return { row, revision: row.revisions[0] };
  }
  async function request(orderId: string, refundId: string, revision: number, actor: WorkspaceActor = owner) {
    await refunds.requestReview(actor, wid, orderId, refundId, { revision, approverId: owner.id, dueDate: "2026-12-04", changeSummary: "Inspect the original buyer payment and exact proposed amount.", requestKey: randomUUID() });
  }
  async function decide(orderId: string, revisionId: string, decision = "approved", actor: WorkspaceActor = owner) {
    const current = await refunds.review(actor, wid, orderId, revisionId); return refunds.decide(actor, wid, orderId, revisionId, { snapshotHash: current.revision.snapshotHash, decision, reason: decision === "approved" ? "Owner agrees the exact financial fixture only; no money moved." : "Return this reserved proposal for changes.", requestKey: randomUUID() });
  }
  async function completed(orderId: string, amountMinor: number, reference: string) {
    const proposal = await draft(orderId, amountMinor); await request(orderId, proposal.row.id, 1); await decide(orderId, proposal.revision.id);
    await refunds.recordExternal(owner, wid, orderId, proposal.revision.id, { snapshotHash: proposal.revision.snapshotHash, channel: "etsy_manual", externalReference: reference, outcome: "confirmed", completedAt: now().toISOString(), evidence: "Owner checked the exact externally completed local fixture reference; no provider call.", confirmed: true, requestKey: randomUUID() });
    return (await refunds.review(owner, wid, orderId, proposal.revision.id)).revision;
  }

  await t.test("concurrent review reservations cannot overcommit one original payment and raw snapshots are immutable", async () => {
    const target = await sale(), a = await draft(target.orderId, 3000), b = await draft(target.orderId, 3000);
    const outcomes = await Promise.allSettled([request(target.orderId, a.row.id, 1), request(target.orderId, b.row.id, 1)]); assert.equal(outcomes.filter((item) => item.status === "fulfilled").length, 1);
    const rejected = outcomes.find((item) => item.status === "rejected") as PromiseRejectedResult; assert.ok(denied(409)(rejected.reason));
    const view = await refunds.detail(owner, wid, target.orderId); assert.equal(view.balance.reservedMinor, 3000); assert.equal(view.balance.availableMinor, 1000);
    const reserved = view.refunds.find((item) => item.revisions[0].approval?.status === "pending")!.revisions[0]; await decide(target.orderId, reserved.id, "changes_requested"); assert.equal((await refunds.detail(owner, wid, target.orderId)).balance.availableMinor, 4000);
    await assert.rejects(database.prisma.orderRefundRevision.update({ where: { id: reserved.id }, data: { amountMinor: 1 } }));
    await assert.rejects(refunds.save(owner, wid, target.orderId, { expectedRevision: 0, amountMinor: 1000, currency: "USD", lines: [], reason: "A mismatched currency must never reserve GBP.", requestKey: randomUUID() }), denied(409));
  });

  await t.test("named financial reviews supersede exact old quantities; Operator and revoked Reviewer cannot decide", async () => {
    const target = await sale(), first = await draft(target.orderId, 1000, operator); await request(target.orderId, first.row.id, 1, operator);
    await assert.rejects(refunds.decide(operator, wid, target.orderId, first.revision.id, { snapshotHash: first.revision.snapshotHash, decision: "approved", reason: "An Operator cannot grant financial authority.", requestKey: randomUUID() }), denied(403));
    await assert.rejects(refunds.authorizeReview(operator, wid, target.orderId, first.revision.id, { approverId: reviewer.id, requestKey: randomUUID() }), denied(403));
    await refunds.authorizeReview(owner, wid, target.orderId, first.revision.id, { approverId: reviewer.id, requestKey: randomUUID() });
    const requestedApprovalId = (await refunds.review(reviewer, wid, target.orderId, first.revision.id)).revision.approval!.id;
    assert.equal((await createHomeRepository(database.prisma, { now }).get(reviewer, wid)).attention.some((item) => item.id === requestedApprovalId), true);
    await refunds.save(operator, wid, target.orderId, { refundId: first.row.id, expectedRevision: 1, amountMinor: 1200, currency: "GBP", lines: [{ lineId: target.line.id, quantity: 2 }], reason: "Updated exact amount and two affected copies need a fresh decision.", requestKey: randomUUID() });
    await assert.rejects(refunds.decide(reviewer, wid, target.orderId, first.revision.id, { snapshotHash: first.revision.snapshotHash, decision: "approved", reason: "This already-open review must be stale.", requestKey: randomUUID() }), denied(409));
    const second = (await refunds.detail(owner, wid, target.orderId)).refunds[0].revisions[0]; assert.equal(second.number, 2); assert.equal((await refunds.review(owner, wid, target.orderId, first.revision.id)).revision.approval!.status, "superseded");
    await request(target.orderId, first.row.id, 2); await refunds.authorizeReview(owner, wid, target.orderId, second.id, { approverId: reviewer.id, requestKey: randomUUID() });
    const review = await refunds.review(reviewer, wid, target.orderId, second.id); assert.equal(review.canDecide, true);
    await actors.invitations.revoke(owner, wid, reviewer.id);
    await assert.rejects(refunds.decide(reviewer, wid, target.orderId, second.id, { snapshotHash: second.snapshotHash, decision: "approved", reason: "Revocation wins over an open review.", requestKey: randomUUID() }), denied(403));
    await refunds.authorizeReview(owner, wid, target.orderId, second.id, { approverId: owner.id, requestKey: randomUUID() }); const current = await decide(target.orderId, second.id);
    await assert.rejects(approvals.decide(owner, wid, current.revision.approval!.id, { titleVersion: 2, decision: "approved", reason: "Generic decision cannot bypass the financial boundary." }), denied(403));
    await assert.rejects(tasks.complete(owner, wid, (await database.prisma.approvalRequest.findUniqueOrThrow({ where: { id: current.revision.approval!.id } })).taskId, { version: 1, evidence: "Ordinary completion cannot approve or execute a refund." }), denied(403));
    await assert.rejects(refunds.recordExternal(operator, wid, target.orderId, second.id, { snapshotHash: second.snapshotHash, channel: "etsy_manual", externalReference: "OPERATOR-CANNOT-REFUND", outcome: "confirmed", completedAt: now().toISOString(), evidence: "No financial execution authority.", confirmed: true, requestKey: randomUUID() }), denied(403));
    await assert.rejects(refunds.review(stranger, wid, target.orderId, second.id), denied(403));
  });

  await t.test("pending/duplicate receipt multiset amounts require exact Owner reconciliation and never add refund executions", async () => {
    const target = await sale(), a = await completed(target.orderId, 1000, "EXTERNAL-PARTIAL-A"), b = await completed(target.orderId, 500, "EXTERNAL-PARTIAL-B");
    const before = await refunds.detail(owner, wid, target.orderId); assert.equal(before.balance.refundedMinor, 1500); assert.equal(before.balance.remainingMinor, 2500);
    const refundA = { amount: { amount: "1000", divisor: 100, currency_code: "GBP" }, created_timestamp: 1796299100, status: "pending" }, refundB = { amount: { amount: "500", divisor: 100, currency_code: "GBP" }, created_timestamp: 1796299200, status: "refunded" };
    instant = new Date(instant.getTime() + 10_000); const raw = { ...target.raw, refunds: [refundA, refundB], updated_timestamp: Math.floor(instant.getTime() / 1000), update_timestamp: Math.floor(instant.getTime() / 1000) }; await ingest(raw);
    let observed = await refunds.detail(owner, wid, target.orderId); assert.equal(observed.balance.externalUnmatchedMinor, 1500); assert.ok(observed.balance.blockers.length); const count = observed.observations.length;
    const proposal = await draft(target.orderId, 500); await assert.rejects(request(target.orderId, proposal.row.id, 1), denied(409));
    await ingest({ ...raw, refunds: [refundB, refundA] }); await ingest(raw); observed = await refunds.detail(owner, wid, target.orderId); assert.equal(observed.observations.length, count); assert.equal(await database.prisma.orderRefundExecution.count({ where: { orderId: target.orderId } }), 2);
    const snapshot = observed.observations.find((item) => item.totalMinor === 1500)!;
    await refunds.reconcileObservation(owner, wid, target.orderId, { observationId: snapshot.id, allocations: [{ executionId: a.execution!.id, amountMinor: 1000 }], reason: "Owner first verified only the first exact external reference; the other amount remains unresolved.", confirmed: true, requestKey: randomUUID() });
    assert.equal((await refunds.detail(owner, wid, target.orderId)).balance.externalUnmatchedMinor, 500);
    await refunds.reconcileObservation(owner, wid, target.orderId, { observationId: snapshot.id, allocations: [{ executionId: a.execution!.id, amountMinor: 1000 }, { executionId: b.execution!.id, amountMinor: 500 }], reason: "Owner checked these exact references manually; the id-less Etsy entries represent the same already-recorded amounts, not new refunds.", confirmed: true, requestKey: randomUUID() });
    observed = await refunds.detail(owner, wid, target.orderId); assert.equal(observed.balance.externalUnmatchedMinor, 0); assert.equal(observed.balance.refundedMinor, 1500); assert.equal(observed.balance.remainingMinor, 2500); await request(target.orderId, proposal.row.id, 1);
    const reconciliations = await database.prisma.orderRefundReconciliation.findMany({ where: { observationId: snapshot.id } }); assert.equal(reconciliations.length, 2); assert.equal(reconciliations[0].createdAt.getTime(), reconciliations[1].createdAt.getTime()); assert.equal((observed.observations.find((item) => item.id === snapshot.id)!.reconciliation!.allocations as unknown[]).length, 2, "Latest event sequence wins even when immutable allocation snapshots share one server timestamp.");
  });

  await t.test("an uncertain external reference holds its exact amount until one explicit immutable resolution", async () => {
    const target = await sale(), proposal = await draft(target.orderId, 1000); await request(target.orderId, proposal.row.id, 1); await decide(target.orderId, proposal.revision.id);
    await assert.rejects(refunds.recordExternal(owner, wid, target.orderId, proposal.revision.id, { snapshotHash: proposal.revision.snapshotHash, channel: "etsy_manual", externalReference: "INVALID-BEFORE-PURCHASE", outcome: "confirmed", completedAt: "2000-01-01T00:00:00Z", evidence: "This false chronology must be rejected before any ledger entry.", confirmed: true, requestKey: randomUUID() }), denied(400));
    await refunds.recordExternal(owner, wid, target.orderId, proposal.revision.id, { snapshotHash: proposal.revision.snapshotHash, channel: "etsy_manual", externalReference: "UNCERTAIN-ORIGINAL-REFERENCE", outcome: "uncertain", evidence: "The merchant cannot establish the original external result. No second refund may be attempted.", confirmed: true, requestKey: randomUUID() });
    const uncertain = await refunds.detail(owner, wid, target.orderId), execution = uncertain.refunds[0].revisions[0].execution!; assert.equal(uncertain.balance.refundedMinor, 0); assert.equal(uncertain.balance.reservedMinor, 1000);
    await assert.rejects(refunds.resolveExternal(owner, wid, target.orderId, execution.id, { outcome: "confirmed", completedAt: "2000-01-01T00:00:00Z", evidence: "Resolving uncertainty cannot invent completion before purchase.", confirmed: true, requestKey: randomUUID() }), denied(400));
    await assert.rejects(refunds.recordExternal(owner, wid, target.orderId, proposal.revision.id, { snapshotHash: proposal.revision.snapshotHash, channel: "etsy_manual", externalReference: "BLIND-SECOND-REFERENCE", outcome: "confirmed", completedAt: now().toISOString(), evidence: "This must not become another execution.", confirmed: true, requestKey: randomUUID() }), denied(409));
    const input = { outcome: "confirmed", completedAt: now().toISOString(), evidence: "Merchant checked the original reference and confirmed one completed external £10 refund.", confirmed: true, requestKey: randomUUID() };
    await Promise.all([refunds.resolveExternal(owner, wid, target.orderId, execution.id, input), refunds.resolveExternal(owner, wid, target.orderId, execution.id, input)]);
    const resolved = await refunds.detail(owner, wid, target.orderId); assert.equal(resolved.balance.refundedMinor, 1000); assert.equal(resolved.balance.remainingMinor, 3000); assert.equal(resolved.balance.reservedMinor, 0); assert.equal(resolved.history.filter((item) => item.event === "external_resolved").length, 1); assert.equal(await database.prisma.orderRefundExecution.count({ where: { orderId: target.orderId } }), 1);
    await assert.rejects(refunds.resolveExternal(owner, wid, target.orderId, execution.id, { outcome: "not_completed", evidence: "A confirmed reference cannot be reversed to free money.", confirmed: true, requestKey: randomUUID() }), denied(409));
  });
  await t.test("an already-completed historical Etsy refund can be explicitly referenced without fabricating retrospective approval", async () => {
    const target = await sale(); instant = new Date(instant.getTime() + 10_000);
    const raw = { ...target.raw, refunds: [{ amount: { amount: "1000", divisor: 100, currency_code: "GBP" }, created_timestamp: 1796299200, status: "refunded" }], updated_timestamp: Math.floor(instant.getTime() / 1000), update_timestamp: Math.floor(instant.getTime() / 1000) }; await ingest(raw);
    const input = { amountMinor: 1000, currency: "GBP", lines: [{ lineId: target.line.id, quantity: 1 }], reason: "This refund already happened outside DoodleFleet before its local remedy workflow.", channel: "etsy_manual", externalReference: "HISTORICAL-ORIGINAL-ETSY-REFERENCE", outcome: "confirmed", completedAt: now().toISOString(), evidence: "Owner inspected the actual prior external reference and amount. This attests to an existing fact, not a new payment or retrospective approval.", confirmed: true, requestKey: randomUUID() };
    await assert.rejects(refunds.recordExternalFact(operator, wid, target.orderId, input), denied(403));
    await Promise.all([refunds.recordExternalFact(owner, wid, target.orderId, input), refunds.recordExternalFact(owner, wid, target.orderId, input)]);
    let view = await refunds.detail(owner, wid, target.orderId); assert.equal(view.refunds.length, 1); const revision = view.refunds[0].revisions[0]; assert.equal(revision.snapshot.externalRecordOnly, true); assert.equal(revision.approval, null); assert.equal(view.balance.refundedMinor, 1000); assert.equal(view.balance.externalUnmatchedMinor, 1000); assert.ok(view.balance.blockers.length);
    const forgedId = randomUUID(), forged = { ...revision.snapshot, refundId: forgedId, amountMinor: 1 };
    await assert.rejects(database.prisma.$transaction(async (tx) => { await orderRefundMutationSource(tx, wid, operator.id, now()); await tx.orderRefund.create({ data: { id: forgedId, workspaceId: wid, shopId: shopB.id, orderId: target.orderId, currentRevision: 1, createdAt: now() } }); await tx.orderRefundRevision.create({ data: { workspaceId: wid, refundId: forgedId, number: 1, snapshot: refundJson(forged), snapshotHash: refundHash(forged), amountMinor: 1, currency: "GBP", divisor: 100, creatorId: operator.id, creatorName: "An Operator cannot forge a historical external financial fact", requestKey: randomUUID(), createdAt: now() } }); }));
    const observation = view.observations.find((item) => item.totalMinor === 1000)!;
    await refunds.reconcileObservation(owner, wid, target.orderId, { observationId: observation.id, allocations: [{ executionId: revision.execution!.id, amountMinor: 1000 }], reason: "Owner explicitly confirms this id-less receipt amount and the historical reference are the same already-completed refund.", confirmed: true, requestKey: randomUUID() });
    view = await refunds.detail(owner, wid, target.orderId); assert.equal(view.balance.refundedMinor, 1000); assert.equal(view.balance.remainingMinor, 3000); assert.equal(view.balance.externalUnmatchedMinor, 0); assert.equal(view.history.filter((item) => item.event === "external_fact_recorded").length, 1);
    const proposal = await draft(target.orderId, 500); await request(target.orderId, proposal.row.id, 1); assert.equal((await refunds.detail(owner, wid, target.orderId)).balance.availableMinor, 2500);
  });
  await t.test("a cancelled Etsy quantity of zero preserves selected-line refunds against the original purchased copies and original case", async () => {
    const target = await sale(), cases = createCustomerCaseService({ database: database.prisma, now });
    const openCase = (title: string) => cases.create(owner, wid, { shopId: shopB.id, kind: "delivery", title, enquiry: "The fixture merchant will cancel this original purchased line; no buyer message or supplier request is sent.", orderId: target.orderId, lineId: target.line.id, assigneeId: owner.id, responseDeadline: "2026-12-04T12:00:00Z", nextAction: "Inspect the exact original purchase and financial remedy.", requestKey: randomUUID() });
    const firstCase = await openCase("Original cancelled-sale case"), otherCase = await openCase("Separate case for the same sale");
    instant = new Date(instant.getTime() + 10_000); const raw = { ...target.raw, status: "canceled", transactions: target.raw.transactions.map((line) => ({ ...line, quantity: 0 })), updated_timestamp: Math.floor(instant.getTime() / 1000), update_timestamp: Math.floor(instant.getTime() / 1000) }; await ingest(raw);
    const view = await refunds.detail(owner, wid, target.orderId); assert.equal(view.lines[0].quantity, 2); assert.equal(view.lines[0].currentQuantity, 0); assert.equal(view.balance.paidMinor, 4000);
    let saved = await refunds.save(owner, wid, target.orderId, { expectedRevision: 0, caseId: firstCase.record.id, amountMinor: 1000, currency: "GBP", lines: [{ lineId: target.line.id, quantity: 1 }], reason: "Refund one original purchased copy even though Etsy's current cancelled quantity is zero.", requestKey: randomUUID() });
    const refund = saved.refunds[0], revision = refund.revisions[0]; assert.equal(revision.snapshot.lines[0].purchasedQuantity, 2);
    await assert.rejects(refunds.save(owner, wid, target.orderId, { refundId: refund.id, expectedRevision: 1, caseId: otherCase.record.id, amountMinor: 1000, currency: "GBP", lines: [{ lineId: target.line.id, quantity: 1 }], reason: "A revision cannot silently change its original case identity.", requestKey: randomUUID() }), denied(409));
    saved = await refunds.detail(owner, wid, target.orderId); assert.equal(saved.refunds[0].caseId, firstCase.record.id); assert.equal(saved.refunds[0].currentRevision, 1); await request(target.orderId, refund.id, 1); await decide(target.orderId, revision.id);
    await refunds.recordExternal(owner, wid, target.orderId, revision.id, { snapshotHash: revision.snapshotHash, channel: "etsy_manual", externalReference: "CANCELLED-ORIGINAL-ONE-COPY-REFUND", outcome: "confirmed", completedAt: now().toISOString(), evidence: "Merchant checked one actual external partial refund against the original purchased quantity.", confirmed: true, requestKey: randomUUID() });
    assert.equal((await refunds.detail(owner, wid, target.orderId)).balance.remainingMinor, 3000);
  });
  assert.ok(connection.calls.every((call) => call.method === "GET"));
  assert.equal(await database.prisma.supplierSubmissionIntent.count(), 0);
});
