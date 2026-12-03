import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServiceInvoiceService } from "../../lib/service-invoices/service";
import type { DeliveredWork, InvoiceLineInput, ServiceInvoiceDetail, ServiceInvoiceEngagement } from "../../lib/service-invoices/policy";
import { createServiceInvoiceFixtureBase, SERVICE_INVOICE_FIXTURE_ORIGIN } from "./service-invoice-fixtures";
import { installServiceInvoiceFixture } from "./service-invoice-runtime";
import { serviceInvoiceFixtureHttp } from "./service-invoice-http";

export const invoiceRoute = "[engagementId]/[invoiceId]";
export async function createServiceInvoiceFixture(baseURL = SERVICE_INVOICE_FIXTURE_ORIGIN) {
  const base = await createServiceInvoiceFixtureBase(baseURL);
  try {
    const service = createServiceInvoiceService({ database: base.database.prisma, now: base.now }); installServiceInvoiceFixture(service);
    const http = serviceInvoiceFixtureHttp(base.coordinator, baseURL), params = { engagementId: base.main.id };
    const engagement = () => http.call<ServiceInvoiceEngagement>("[engagementId]", "GET", params);
    async function recordWork(input: Record<string, unknown>, engagementId = base.main.id) {
      await http.call("[engagementId]/work", "POST", { engagementId }, { ...input, requestKey: randomUUID() });
      const context = await http.call<ServiceInvoiceEngagement>("[engagementId]", "GET", { engagementId });
      const work = context.work.find((row) => row.reference === input.reference); assert.ok(work); return work;
    }
    const feeWork = await recordWork({ kind: "service", title: "December managed listing service delivered", reference: "FIXTURE-DEC-PACKAGE", completedDate: "2026-12-03", quantity: 1 });
    const revisionWork: DeliveredWork[] = [];
    for (const [index, task] of base.revisions.entries()) revisionWork.push(await recordWork({ kind: "revision", title: task.title, reference: `FIXTURE-REVISION-${index + 1}`, completedDate: "2026-12-03", listingId: base.listing.id, taskId: task.id, quantity: 1 }));
    function lines(): InvoiceLineInput[] { return [{ workId: feeWork.id, kind: "recurring_fee", quantity: 1, unitRateMinor: 6000 }, ...revisionWork.map((work) => ({ workId: work.id, kind: "revision" as const, quantity: 1, unitRateMinor: 1500 }))]; }
    async function create(reference: string, source: "peppypress" | "external" = "peppypress", person = base.coordinator, engagementId = base.main.id) {
      return http.call<ServiceInvoiceDetail>("[engagementId]", "POST", { engagementId }, { source, reference, issueDate: base.now().toISOString().slice(0, 10), periodStart: "2026-12-01", periodEnd: "2026-12-31", currency: "GBP", requestKey: randomUUID() }, person);
    }
    const get = (invoiceId: string, person = base.coordinator, engagementId = base.main.id) => http.call<ServiceInvoiceDetail>(invoiceRoute, "GET", { engagementId, invoiceId }, undefined, person);
    const save = (detail: ServiceInvoiceDetail, nextLines: InvoiceLineInput[]) => http.call<ServiceInvoiceDetail>(invoiceRoute, "PATCH", { engagementId: detail.context.engagementId, invoiceId: detail.invoice.id }, { expectedRevision: detail.invoice.revision, lines: nextLines, requestKey: randomUUID() });
    return { ...base, service, http, params, engagement, recordWork, feeWork, revisionWork, lines, create, get, save };
  } catch (error) { await base.close(); throw error; }
}
export type ServiceInvoiceFixture = Awaited<ReturnType<typeof createServiceInvoiceFixture>>;

/** The same route-handler journey powers the test and documented CLI. */
export async function executeServiceInvoiceJourney(fixture: ServiceInvoiceFixture) {
  const { http, main, coordinator, merchant } = fixture;
  let detail = await fixture.create("PP040-DEC-001");
  detail = await fixture.save(detail, fixture.lines());
  assert.equal(detail.balance.totalMinor, 7500);
  const revisions = detail.lines.filter((line) => line.kind === "revision");
  assert.equal(revisions.reduce((sum, line) => sum + line.includedQuantity, 0), 2);
  assert.equal(revisions.reduce((sum, line) => sum + line.chargeableQuantity, 0), 1);
  assert.equal(revisions.filter((line) => line.needsApproval).length, 1);
  const params = { engagementId: main.id, invoiceId: detail.invoice.id };
  const refused = await http.response(invoiceRoute + "/issue", "POST", params, { fingerprint: detail.fingerprint, confirmed: true, requestKey: randomUUID() }); assert.equal(refused.status, 409);
  fixture.tick();
  detail = await http.call<ServiceInvoiceDetail>(invoiceRoute + "/request-approval", "POST", params, { fingerprint: detail.fingerprint, note: "Approve only the third completed revision at the agreed GBP15 extra rate.", requestKey: randomUUID() });
  const approval = detail.approvals.find((item) => item.isCurrent && item.status === "pending"); assert.ok(approval);
  assert.equal((await fixture.get(detail.invoice.id, merchant)).permissions.canDecide, true);
  const unauthorised = await http.response(invoiceRoute + "/decision", "POST", params, { approvalId: approval.id, fingerprint: approval.fingerprint, decision: "approved", evidence: "The requester cannot authorise its own additional charge.", requestKey: randomUUID() }, coordinator); assert.equal(unauthorised.status, 403);
  fixture.tick();
  detail = await http.call<ServiceInvoiceDetail>(invoiceRoute + "/decision", "POST", params, { approvalId: approval.id, fingerprint: approval.fingerprint, decision: "approved", evidence: "The merchant explicitly authorises one additional completed revision at GBP15, beyond the two included revisions.", requestKey: randomUUID() }, merchant);
  fixture.tick();
  const issue = { fingerprint: detail.fingerprint, confirmed: true, requestKey: randomUUID() };
  const [issued, duplicate] = await Promise.all([http.call<ServiceInvoiceDetail>(invoiceRoute + "/issue", "POST", params, issue), http.call<ServiceInvoiceDetail>(invoiceRoute + "/issue", "POST", params, issue)]);
  assert.equal(issued.invoice.status, "issued"); assert.equal(duplicate.invoice.id, issued.invoice.id); assert.equal(issued.balance.totalMinor, 7500);
  fixture.tick(86_400_000);
  detail = await http.call<ServiceInvoiceDetail>(invoiceRoute + "/movements", "POST", params, { kind: "credit", reference: "FIXTURE-CREDIT-DEC-10", occurredDate: "2026-12-04", amountMinor: 1000, currency: "GBP", evidence: "Fixture external service credit confirmed. This records evidence and moves no money.", requestKey: randomUUID() });
  fixture.tick(86_400_000);
  const payment = { kind: "payment", reference: "FIXTURE-PAYMENT-DEC-40", occurredDate: "2026-12-05", amountMinor: 4000, currency: "GBP", evidence: "Fixture external service payment of GBP40 confirmed. This records evidence and initiates no charge.", requestKey: randomUUID() };
  await Promise.all([http.call<ServiceInvoiceDetail>(invoiceRoute + "/movements", "POST", params, payment), http.call<ServiceInvoiceDetail>(invoiceRoute + "/movements", "POST", params, payment)]);
  detail = await fixture.get(detail.invoice.id, coordinator);
  const merchantView = await fixture.get(detail.invoice.id, merchant);
  assert.deepEqual(detail.balance, { totalMinor: 7500, paidMinor: 4000, creditedMinor: 1000, outstandingMinor: 2500 });
  assert.deepEqual(merchantView.balance, detail.balance); assert.equal(detail.movements.length, 2);
  assert.ok(merchantView.lines.some((line) => line.chargeableQuantity === 1 && line.taskId === fixture.revisions[2].id));
  assert.ok(detail.approvals.some((item) => item.decision?.decision === "approved" && item.decision.evidence));
  assert.equal(fixture.providerCalls(), 0);
  return { detail, merchantView, approvalId: approval.id, params, report: { mode: "fixture", engagementId: main.id, workspaceId: main.workspaceId, invoiceId: detail.invoice.id, reference: detail.invoice.reference, currency: detail.invoice.currency, agreementVersion: detail.agreement.version, totalMinor: detail.balance.totalMinor, includedRevisions: 2, extraRevisions: 1, extraRateMinor: 1500, authorisedExtraApprovalId: approval.id, paidMinor: detail.balance.paidMinor, creditedMinor: detail.balance.creditedMinor, outstandingMinor: detail.balance.outstandingMinor, authenticatedHandlerRequests: http.count(), externalProviderRequests: fixture.providerCalls(), lines: detail.lines.map((line) => ({ workId: line.workId, taskId: line.taskId, kind: line.kind, quantity: line.quantity, unitRateMinor: line.unitRateMinor, includedQuantity: line.includedQuantity, chargeableQuantity: line.chargeableQuantity, amountMinor: line.amountMinor, authorisation: line.authorisation })), movements: detail.movements.map((movement) => ({ kind: movement.kind, reference: movement.reference, occurredDate: movement.occurredDate, amountMinor: movement.amountMinor, currency: movement.currency })) } };
}
