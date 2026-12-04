import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServiceInvoiceService } from "../../lib/service-invoices/service";
import type { ServiceInvoiceDetail, ServiceInvoiceEngagement } from "../../lib/service-invoices/policy";
import { createInvitationService } from "../../lib/workspaces/invitations";
import type { AuthEmail } from "../../lib/auth/config";
import { createPerformanceReviewFixture } from "./performance-review-fixtures";
import { installServiceInvoiceFixture } from "./service-invoice-runtime";
import { serviceWorkloadHttp } from "./service-workload-http";

/** Genuine accepted terms, an issued PP040 package invoice and actual PP038
 * retail entries let the workload journey prove that internal cost is separate
 * from the merchant's bill and retail contribution. All providers stay local. */
export async function createServiceWorkloadFixtureBase(options: { baseURL?: string; migrateThrough?: string } = {}) {
  const base = await createPerformanceReviewFixture(options.baseURL, options);
  try {
    await base.database.prisma.workspace.update({ where: { id: base.workspaceId }, data: { name: "CosyHousePrints" } });
    await base.database.prisma.workspace.update({ where: { id: base.foreign.workspaceId }, data: { name: "Botanical Prints" } });
    base.tick();
    let accepted = await base.plans.saveDraft(base.coordinator, base.main.id, { baseVersion: base.main.accepted.version, editRevision: base.main.accepted.editRevision, terms: { ...base.main.accepted.terms, feeAmount: "100.00", feeBasis: "GBP100 agreed service package for 1 to 31 December 2026. Internal effort costing does not change this fee." } });
    accepted = await base.plans.submit(base.coordinator, base.main.id, { version: accepted.version, editRevision: accepted.editRevision, evidence: "Representative submits the exact GBP100 December package; hourly cost remains internal." });
    accepted = await base.plans.decide(base.merchant, base.main.id, { version: accepted.version, decision: "accepted", evidence: "Merchant explicitly accepts the GBP100 service package. Effort logging cannot issue extra fees." }); assert.equal(accepted.status, "accepted");
    const invoiceService = createServiceInvoiceService({ database: base.database.prisma, now: base.now }); installServiceInvoiceFixture(invoiceService);
    const http = serviceWorkloadHttp(base.baseURL, base.coordinator), invoiceParams = { engagementId: base.main.id };
    await http.json<ServiceInvoiceEngagement>("service-invoices/[engagementId]/work", "POST", { kind: "service", title: "Agreed December service package", reference: "PP057-PACKAGE-DECEMBER", completedDate: "2026-12-03", quantity: 1, requestKey: randomUUID() }, base.coordinator, invoiceParams);
    const engagement = await http.json<ServiceInvoiceEngagement>("service-invoices/[engagementId]", "GET", undefined, base.coordinator, invoiceParams), delivered = engagement.work.find(row => row.reference === "PP057-PACKAGE-DECEMBER"); assert.ok(delivered);
    let invoice = await http.json<ServiceInvoiceDetail>("service-invoices/[engagementId]", "POST", { source: "peppypress", reference: "PP057-DECEMBER-100", issueDate: "2026-12-03", periodStart: "2026-12-01", periodEnd: "2026-12-31", currency: "GBP", requestKey: randomUUID() }, base.coordinator, invoiceParams);
    const savedInvoiceParams = { ...invoiceParams, invoiceId: invoice.invoice.id };
    invoice = await http.json<ServiceInvoiceDetail>("service-invoices/[engagementId]/[invoiceId]", "PATCH", { expectedRevision: invoice.invoice.revision, lines: [{ workId: delivered.id, kind: "recurring_fee", quantity: 1, unitRateMinor: 10000 }], requestKey: randomUUID() }, base.coordinator, savedInvoiceParams);
    invoice = await http.json<ServiceInvoiceDetail>("service-invoices/[engagementId]/[invoiceId]/issue", "POST", { fingerprint: invoice.fingerprint, confirmed: true, requestKey: randomUUID() }, base.coordinator, savedInvoiceParams); assert.equal(invoice.invoice.status, "issued"); assert.equal(invoice.balance.totalMinor, 10000);
    const invitationEmails: AuthEmail[] = [], invitations = createInvitationService({ database: base.database.prisma, baseURL: base.baseURL, sendEmail: async mail => { invitationEmails.push(mail); } });
    await invitations.invite(base.stranger, base.foreign.workspaceId, base.intake.email, "operator");
    const invitationLink = invitationEmails.at(-1)?.text.match(/https?:\/\/\S+/u)?.[0]; assert.ok(invitationLink); const token = new URL(invitationLink).pathname.split("/").at(-1)!; await invitations.accept(base.intake, token);
    const coverTask = await base.tasks.create(base.merchant, base.workspaceId, { checklistSourceId: "16.03", listingId: base.listing.id, title: "CosyHousePrints agreed client handover", expectedEvidence: "Record the checked source and the next safe action for this task.", evidenceRequired: true, dueDate: "2026-12-10", assigneeId: base.operator.id });
    const excludedTask = await base.tasks.create(base.merchant, base.workspaceId, { checklistSourceId: "01.07", listingId: base.listing.id, title: "CosyHousePrints unselected private source work", expectedEvidence: "This task is outside the temporary cover selection.", evidenceRequired: true, dueDate: "2026-12-10", assigneeId: base.operator.id });
    const foreignTask = await base.tasks.create(base.stranger, base.foreign.workspaceId, { checklistSourceId: "16.03", listingId: base.foreignListing.id, title: "Botanical independent permanent grant", expectedEvidence: "This existing second-merchant grant survives expiry of CosyHousePrints cover.", evidenceRequired: true, dueDate: "2026-12-10", assigneeId: base.intake.id });
    base.setTime("2026-12-03T12:00:00.000Z");
    return { ...base, owner: base.merchant, lead: base.coordinator, cover: base.intake, accepted, invoiceService, invoice, invoiceParams: savedInvoiceParams, http, invitations, invitationEmails, coverTask, excludedTask, foreignTask,
      async unchangedFinancials() { return { invoice: await base.database.prisma.serviceInvoice.findUniqueOrThrow({ where: { id: invoice.invoice.id } }), invoiceMovements: await base.database.prisma.serviceInvoiceMovement.findMany({ orderBy: { id: "asc" } }), invoiceConsumptions: await base.database.prisma.serviceInvoiceConsumption.findMany({ orderBy: { id: "asc" } }), retailEntries: await base.database.prisma.transactionEntry.findMany({ orderBy: { id: "asc" } }), retailAllocations: await base.database.prisma.transactionAllocation.findMany({ orderBy: { id: "asc" } }), retailParts: await base.database.prisma.transactionAllocationPart.findMany({ orderBy: { id: "asc" } }) }; },
    };
  } catch (error) { await base.close(); throw error; }
}
export type ServiceWorkloadFixtureBase = Awaited<ReturnType<typeof createServiceWorkloadFixtureBase>>;
