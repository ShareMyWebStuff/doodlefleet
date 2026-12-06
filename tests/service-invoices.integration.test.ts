import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import type { InvoiceLineInput, ServiceInvoiceDetail } from "../lib/service-invoices/policy";
import { createTransactionService } from "../lib/transactions/service";
import { setServicePlanRepresentative } from "../scripts/service-plan-access.mjs";

register(new URL("./helpers/service-invoice-runtime-loader.mjs", import.meta.url));

test("PP040 invoices retain exact work, allowances, merchant authority and separate service balances", { timeout: 240_000 }, async (t) => {
  const { createServiceInvoiceFixture, executeServiceInvoiceJourney, invoiceRoute } = await import("./helpers/service-invoice-journey");
  const fixture = await createServiceInvoiceFixture(); t.after(fixture.close);
  const result = await executeServiceInvoiceJourney(fixture);
  const { http, main, merchant, coordinator, intake, operator, stranger, admin, database } = fixture;
  const params = result.params;
  const movement = (reference: string, amountMinor: number, currency = "GBP", kind = "payment") => ({ kind, reference, occurredDate: "2026-12-05", amountMinor, currency, evidence: "Fixture confirmed external service balance evidence; no provider call.", requestKey: randomUUID() });

  await t.test("two included revisions and the authorised extra form GBP75, then credit and payment leave GBP25 after refresh", async () => {
    const rep = await fixture.get(result.detail.invoice.id), customer = await fixture.get(result.detail.invoice.id, merchant);
    assert.deepEqual(rep.balance, { totalMinor: 7500, paidMinor: 4000, creditedMinor: 1000, outstandingMinor: 2500 }); assert.deepEqual(customer.balance, rep.balance);
    assert.equal(rep.invoice.status, "issued"); assert.ok(rep.issuedAt); assert.ok(rep.issuedSnapshot);
    assert.equal(rep.lines.reduce((sum, line) => sum + line.amountMinor, 0), 7500);
    assert.equal(rep.approvals.filter((approval) => approval.decision?.decision === "approved").length, 1);
    assert.ok(rep.lines.some((line) => line.taskId === fixture.revisions[2].id && line.workReference === "FIXTURE-REVISION-3"));
    const work = (await fixture.engagement()).work.filter((row) => row.consumedInvoiceId === rep.invoice.id); assert.equal(work.length, 4);
    const before = JSON.stringify(rep.issuedSnapshot);
    const again = await http.response(invoiceRoute + "/issue", "POST", params, { fingerprint: rep.fingerprint, confirmed: true, requestKey: randomUUID() }); assert.equal(again.status, 200);
    assert.equal(JSON.stringify((await fixture.get(rep.invoice.id)).issuedSnapshot), before);
  });

  await t.test("service charges, credits and payments remain separate from merchant trading and Etsy payouts", async () => {
    const report = await createTransactionService({ database: database.prisma, now: fixture.now }).report(merchant, main.workspaceId, { startDate: "2026-12-01", endDate: "2026-12-31", currency: "GBP" }, { allRows: true });
    const fees = report.totals.find((row) => row.group === "service_charges" && row.currency === "GBP"), payments = report.totals.find((row) => row.group === "service_payments" && row.currency === "GBP");
    assert.equal(fees?.confirmedMinor, -6500); assert.equal(payments?.confirmedMinor, -4000);
    assert.ok(report.totals.filter((row) => ["merchant_trading", "payout_movements"].includes(row.group)).every((row) => row.confirmedMinor === 0));
    assert.equal(report.rows.filter((row) => row.category === "service_invoice_charge").length, 1);
    assert.equal(report.rows.filter((row) => row.category === "service_invoice_credit").length, 1);
    assert.equal(report.rows.filter((row) => row.category === "service_invoice_payment").length, 1);
    assert.ok(report.rows.every((row) => row.entryHref.includes(result.detail.invoice.id)));
    const { GET } = await import("../app/api/workspaces/[workspaceId]/transactions/export/route");
    const exported = await GET(new Request(`https://doodlefleet.example.test/api/workspaces/${main.workspaceId}/transactions/export?startDate=2026-12-01&endDate=2026-12-31&currency=GBP`, { headers: { cookie: merchant.cookie } }), { params: Promise.resolve({ workspaceId: main.workspaceId }) });
    assert.equal(exported.status, 200); assert.ok((await exported.text()).includes(result.detail.invoice.reference));
  });

  await t.test("currency, remaining balance and stable payment references are checked before any second financial effect", async () => {
    const replay = { ...movement("FIXTURE-PAYMENT-DEC-40", 4000), evidence: "Fixture external service payment of GBP40 confirmed. This records evidence and initiates no charge." };
    const [first, second] = await Promise.all([http.response(invoiceRoute + "/movements", "POST", params, replay), http.response(invoiceRoute + "/movements", "POST", params, { ...replay, requestKey: randomUUID() })]);
    assert.equal(first.status, 200); assert.equal(second.status, 200);
    for (const input of [movement("OVERPAY", 2501), movement("WRONG-CURRENCY", 100, "USD"), movement("NEGATIVE", -1), movement("FRACTION", 0.5), movement("TOO-MUCH-CREDIT", 2501, "GBP", "credit")]) {
      const response = await http.response(invoiceRoute + "/movements", "POST", params, input); assert.ok([400, 409].includes(response.status));
    }
    const after = await fixture.get(params.invoiceId); assert.equal(after.movements.length, 2); assert.equal(after.balance.outstandingMinor, 2500);
  });

  await t.test("Activity records the coordinator and merchant decision without granting general workspace history access to the representative", async () => {
    const [{ createGovernanceService }, { renderFixtureStorage }] = await Promise.all([import("../lib/governance/service"), import("./helpers/render-storage")]);
    const governance = createGovernanceService({ database: database.prisma, storage: renderFixtureStorage().storage, now: fixture.now });
    const history = await governance.list(merchant, main.workspaceId, { subjectType: "service_invoice" });
    const events = history.events.filter((event) => event.subjectId === result.detail.invoice.id);
    assert.ok(events.some((event) => event.actorId === coordinator.id && event.version && event.outcome === "confirmed"));
    assert.ok(events.some((event) => event.actorId === merchant.id && event.version && event.outcome === "confirmed"));
    await assert.rejects(() => governance.list(coordinator, main.workspaceId), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 403));
    for (const value of ["InvoiceFixture1234!", "FIXTURE-PAYMENT-DEC-40", "The merchant explicitly authorises one additional completed revision"]) assert.ok(!JSON.stringify(history.events).includes(value));
  });

  await t.test("an approved rate or replacement quantity cannot be issued under the earlier merchant decision", async () => {
    const work = await fixture.recordWork({ kind: "extra", title: "Additional completed listing revision", reference: "FIXTURE-EXTRA-RATE-REVIEW", completedDate: "2026-12-05", listingId: fixture.listing.id, quantity: 1 });
    let draft = await fixture.create("PP040-CHANGED-EXTRA");
    draft = await fixture.save(draft, [{ workId: work.id, kind: "extra", quantity: 1, unitRateMinor: 1500 }]);
    const scoped = { engagementId: main.id, invoiceId: draft.invoice.id };
    draft = await http.call<ServiceInvoiceDetail>(invoiceRoute + "/request-approval", "POST", scoped, { fingerprint: draft.fingerprint, note: "Review this exact one-item GBP15 proposal.", requestKey: randomUUID() });
    const approval = draft.approvals.find((item) => item.isCurrent && item.status === "pending")!; assert.ok(approval);
    draft = await http.call<ServiceInvoiceDetail>(invoiceRoute + "/decision", "POST", scoped, { approvalId: approval.id, fingerprint: approval.fingerprint, decision: "approved", evidence: "Merchant approves only one item at GBP15.", requestKey: randomUUID() }, merchant);
    const staleFingerprint = draft.fingerprint;
    draft = await fixture.save(draft, [{ workId: work.id, kind: "extra", quantity: 1, unitRateMinor: 1600 }]);
    assert.notEqual(draft.fingerprint, staleFingerprint); assert.ok(draft.approvals.some((item) => item.id === approval.id && item.decision?.decision === "approved" && !item.isCurrent));
    assert.equal((await http.response(invoiceRoute + "/issue", "POST", scoped, { fingerprint: draft.fingerprint, confirmed: true, requestKey: randomUUID() })).status, 409);
    const replacement = await fixture.recordWork({ kind: "extra", title: "Two additional completed revision deliveries", reference: "FIXTURE-EXTRA-QUANTITY-REVIEW", completedDate: "2026-12-05", listingId: fixture.listing.id, quantity: 2 });
    draft = await fixture.save(draft, [{ workId: replacement.id, kind: "extra", quantity: 2, unitRateMinor: 1500 }]);
    assert.equal(draft.balance.totalMinor, 3000); assert.ok(draft.blockers.length);
    assert.equal((await http.response(invoiceRoute + "/decision", "POST", scoped, { approvalId: approval.id, fingerprint: approval.fingerprint, decision: "approved", evidence: "Stale earlier tab cannot authorise the changed quantity.", requestKey: randomUUID() }, merchant)).status, 409);
    assert.equal((await http.response(invoiceRoute + "/issue", "POST", scoped, { fingerprint: draft.fingerprint, confirmed: true, requestKey: randomUUID() })).status, 409);
    assert.equal((await fixture.engagement()).work.find((row) => row.id === replacement.id)?.consumedInvoiceId, null);
  });

  await t.test("a canonical external reference converges on one invoice and its work is consumed once", async () => {
    const work = await fixture.recordWork({ kind: "extra", title: "External invoice's delivered support", reference: "FIXTURE-EXTERNAL-SUPPORT", completedDate: "2026-12-05", quantity: 1 });
    const [left, right] = await Promise.all([fixture.create("EXTERNAL-040-001", "external"), fixture.create("external-040-001", "external")]); assert.equal(left.invoice.id, right.invoice.id);
    let invoice = await fixture.save(left, [{ workId: work.id, kind: "extra", quantity: 1, unitRateMinor: 3000 }]);
    const scoped = { engagementId: main.id, invoiceId: invoice.invoice.id };
    invoice = await http.call<ServiceInvoiceDetail>(invoiceRoute + "/request-approval", "POST", scoped, { fingerprint: invoice.fingerprint, note: "Review the exact external service charge before recording issue.", requestKey: randomUUID() });
    const approval = invoice.approvals.find((item) => item.isCurrent && item.status === "pending")!;
    invoice = await http.call<ServiceInvoiceDetail>(invoiceRoute + "/decision", "POST", scoped, { approvalId: approval.id, fingerprint: approval.fingerprint, decision: "approved", evidence: "Merchant explicitly authorised the recorded external GBP30 invoice charge.", requestKey: randomUUID() }, merchant);
    invoice = await http.call<ServiceInvoiceDetail>(invoiceRoute + "/issue", "POST", scoped, { fingerprint: invoice.fingerprint, confirmed: true, requestKey: randomUUID() });
    const replay = await fixture.create(" External-040-001 ", "external"); assert.equal(replay.invoice.id, invoice.invoice.id); assert.equal(replay.balance.totalMinor, 3000);
    const context = await fixture.engagement(); assert.equal(context.invoices.filter((row) => row.reference.toUpperCase() === "EXTERNAL-040-001").length, 1); assert.equal(context.work.filter((row) => row.consumedInvoiceId === invoice.invoice.id).length, 1);
    const copy = await fixture.create("PP040-DUPLICATE-DELIVERY");
    const duplicate = await http.response(invoiceRoute, "PATCH", { engagementId: main.id, invoiceId: copy.invoice.id }, { expectedRevision: copy.invoice.revision, lines: [{ workId: work.id, kind: "extra", quantity: 1, unitRateMinor: 3000 }], requestKey: randomUUID() }); assert.ok([400, 409].includes(duplicate.status));
  });

  await t.test("a later accepted package cannot rewrite the issued rates, agreement, approval or balance", async () => {
    const before = await fixture.get(result.detail.invoice.id);
    const plan = await fixture.plans.get(coordinator, main.id); assert.ok(plan.selectedVersion);
    let revision = await fixture.plans.saveDraft(coordinator, main.id, { baseVersion: plan.selectedVersion.version, editRevision: plan.selectedVersion.editRevision, terms: { ...plan.selectedVersion.terms, feeAmount: "95.00", revisionAllowance: 20 } });
    revision = await fixture.plans.submit(coordinator, main.id, { version: revision.version, editRevision: revision.editRevision, evidence: "Representative submits a later package revision; no earlier invoice is changed." });
    await fixture.plans.decide(merchant, main.id, { version: revision.version, decision: "accepted", evidence: "Merchant accepts future package terms while retaining earlier issued invoices." });
    const after = await fixture.get(result.detail.invoice.id, merchant);
    assert.deepEqual(after.issuedSnapshot, before.issuedSnapshot); assert.equal(after.agreement.version, 1); assert.equal(after.agreement.terms.feeAmount, "60.00"); assert.equal(after.balance.totalMinor, 7500); assert.equal(after.lines.find((line) => line.kind === "recurring_fee")?.unitRateMinor, 6000);
    assert.equal((await http.response(invoiceRoute, "PATCH", params, { expectedRevision: after.invoice.revision, lines: [] as InvoiceLineInput[], requestKey: randomUUID() })).status, 409);
  });

  await t.test("merchant invoices are read-only and every direct route rechecks exact engagement authority and revocation", async () => {
    assert.equal((await http.response(invoiceRoute, "GET", params, undefined, null)).status, 401);
    for (const person of [intake, operator, stranger, admin]) assert.ok([403, 404].includes((await http.response(invoiceRoute, "GET", params, undefined, person)).status));
    for (const [path, method, body] of [[invoiceRoute, "PATCH", { expectedRevision: result.detail.invoice.revision, lines: [], requestKey: randomUUID() }], [invoiceRoute + "/issue", "POST", { fingerprint: result.detail.fingerprint, confirmed: true, requestKey: randomUUID() }], [invoiceRoute + "/movements", "POST", movement("MERCHANT-CANNOT-MARK-PAID", 1)]] as const) assert.equal((await http.response(path, method, params, body, merchant)).status, 403);
    const create = { source: "peppypress", reference: "MERCHANT-CANNOT-CREATE", issueDate: "2026-12-03", periodStart: "2026-12-01", periodEnd: "2026-12-31", currency: "GBP", requestKey: randomUUID() };
    assert.equal((await http.response("[engagementId]", "POST", { engagementId: main.id }, create, merchant)).status, 403);
    assert.equal((await http.response("[engagementId]", "POST", { engagementId: main.id }, create, coordinator, "https://untrusted.example.test")).status, 403);
    assert.ok([403, 404].includes((await http.response(invoiceRoute, "GET", { engagementId: fixture.foreign.id, invoiceId: result.detail.invoice.id }, undefined, stranger)).status));
    const foreignTask = await fixture.work("Foreign merchant completed work", stranger, fixture.foreign.workspaceId, fixture.foreignListing.id);
    const forged = await http.response("[engagementId]/work", "POST", { engagementId: main.id }, { kind: "revision", title: "Foreign work cannot be billed here", reference: "FOREIGN-WORK-REJECTED", completedDate: "2026-12-05", listingId: fixture.foreignListing.id, taskId: foreignTask.id, quantity: 1, requestKey: randomUUID() }); assert.ok([400, 403, 404].includes(forged.status));
    await setServicePlanRepresentative(database.prisma, { engagementId: main.id, userId: coordinator.id, email: coordinator.email, action: "revoke" });
    assert.equal((await http.response(invoiceRoute, "GET", params)).status, 403);
    assert.equal((await http.response(invoiceRoute + "/movements", "POST", params, movement("REVOKED-OPEN-FORM", 1))).status, 403);
    assert.equal((await fixture.get(result.detail.invoice.id, merchant)).balance.outstandingMinor, 2500);
    assert.equal(fixture.providerCalls(), 0);
  });
});
