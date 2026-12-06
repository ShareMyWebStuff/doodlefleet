import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { currentRepresentative, isLinkedMerchant, planEngagementSelect, verifiedPlanActor, type PlanAccess, type ServicePlanActor } from "@/lib/service-plans/access";
import { invoiceContext, requireInvoiceCoordinator, withInvoiceAccess } from "./access";
import { acceptedInvoiceAgreement, deliveredWork, invoiceDay, invoiceDetail, invoiceInclude, invoiceJson, invoiceSnapshot, storedInvoice } from "./data";
import { invoiceAmount, invoiceCurrency, invoiceDate, invoiceDivisor, invoiceFields, invoiceHash, invoiceId, invoiceQuantity, invoiceReference, invoiceText, invoiceUuid, ServiceInvoiceError, type InvoiceLineInput, type ServiceInvoiceEngagement, type ServiceInvoiceList } from "./policy";

export function createServiceInvoiceService(configuration: { database: PrismaClient; now?: () => Date }) {
  const { database } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new ServiceInvoiceError("date", "A valid server timestamp is required."); return at; }
  async function event(tx: Prisma.TransactionClient, access: PlanAccess, invoiceId: string, action: string, revision: number, fingerprint: string, requestKey?: string, outcome = "confirmed") {
    return tx.serviceInvoiceEvent.create({ data: { invoiceId, engagementId: access.engagement.id, action, version: revision, fingerprint, requestKey, actorId: access.user.id, actorName: access.user.name, outcome, createdAt: now() } });
  }
  async function retry(tx: Prisma.TransactionClient, engagementId: string, requestKey: string, action: string, fingerprint: string) {
    const prior = await tx.serviceInvoiceEvent.findUnique({ where: { engagementId_requestKey: { engagementId, requestKey } } });
    if (prior && (prior.action !== action || prior.fingerprint !== fingerprint)) throw new ServiceInvoiceError("requestKey", "This retry belongs to another exact invoice action.", 409);
    return prior;
  }
  async function engagementDetail(tx: Prisma.TransactionClient, access: PlanAccess): Promise<ServiceInvoiceEngagement> {
    const context = invoiceContext(access), rows = await tx.serviceInvoice.findMany({ where: { engagementId: context.engagementId }, include: invoiceInclude, orderBy: [{ issueDate: "desc" }, { id: "desc" }], take: 200 }), invoices = [];
    for (const row of rows) invoices.push((await invoiceDetail(tx, access, row.id)).invoice);
    const agreement = await acceptedInvoiceAgreement(tx, access), canCoordinate = access.role === "representative";
    return { context, agreement, work: await deliveredWork(tx, context.engagementId), invoices, permissions: { canCoordinate, canCreate: canCoordinate && Boolean(agreement), canRecordWork: canCoordinate && Boolean(agreement) } };
  }
  return {
    async list(actor: ServicePlanActor, filters?: unknown): Promise<ServiceInvoiceList> {
      const input = invoiceFields(filters ?? {}, ["workspaceId"]), person = await verifiedPlanActor(database, actor), workspaceId = input.workspaceId ? invoiceId(input.workspaceId, "workspaceId") : null;
      const rows = await database.serviceEngagement.findMany({ where: { ...(workspaceId ? { workspaceId } : {}), OR: [{ representativeGrant: { is: { userId: person.id, active: true } } }, { merchantUserId: person.id }] }, select: planEngagementSelect, orderBy: { id: "asc" }, take: 200 });
      const engagements: ServiceInvoiceList["engagements"] = [], invoices: ServiceInvoiceList["invoices"] = [];
      for (const row of rows) {
        if (!row.workspace || !row.merchantUserId || !(isLinkedMerchant(row, person) || currentRepresentative(row)?.id === person.id)) continue;
        try {
          const detail = await withInvoiceAccess(database, actor, row.id, engagementDetail);
          engagements.push({ id: row.id, workspaceId: detail.context.workspaceId, workspaceName: detail.context.workspaceName, merchantName: detail.context.merchantName, role: detail.context.role }); invoices.push(...detail.invoices);
        } catch (error) { if (error instanceof Error && "status" in error && [403, 409].includes(Number(error.status))) continue; throw error; }
      }
      return { engagements, invoices: invoices.sort((a, b) => b.issueDate.localeCompare(a.issueDate) || a.id.localeCompare(b.id)), canCoordinate: engagements.some((entry) => entry.role === "representative") };
    },
    engagement(actor: ServicePlanActor, engagementId: string) { return withInvoiceAccess(database, actor, engagementId, engagementDetail); },
    get(actor: ServicePlanActor, engagementId: string, invoiceId: string) { return withInvoiceAccess(database, actor, engagementId, (tx, access) => invoiceDetail(tx, access, invoiceUuid(invoiceId, "invoiceId"))); },
    recordWork(actor: ServicePlanActor, engagementId: string, value: unknown) {
      const input = invoiceFields(value, ["kind", "title", "reference", "completedDate", "listingId", "taskId", "quantity", "requestKey"]), requestKey = invoiceUuid(input.requestKey, "requestKey"), kind = invoiceText(input.kind, "kind", 16), title = invoiceText(input.title, "title", 200), reference = invoiceText(input.reference, "reference", 160), referenceKey = invoiceReference(reference), completedDate = invoiceDate(input.completedDate, "completedDate"), quantity = invoiceQuantity(input.quantity), listingId = input.listingId ? invoiceId(input.listingId, "listingId") : null, taskId = input.taskId ? invoiceId(input.taskId, "taskId") : null;
      if (!["revision", "service", "extra"].includes(kind) || kind === "revision" && !listingId) throw new ServiceInvoiceError("kind", "Choose service, extra or revision work; revisions require their exact listing ID.");
      const fingerprint = invoiceHash({ engagementId, kind, title, referenceKey, completedDate: invoiceDay(completedDate), quantity, listingId, taskId });
      return withInvoiceAccess(database, actor, engagementId, async (tx, access) => {
        requireInvoiceCoordinator(access); const context = invoiceContext(access), agreement = await acceptedInvoiceAgreement(tx, access);
        if (!agreement) throw new ServiceInvoiceError("agreement", "An accepted service agreement is required before recording delivered work.", 409);
        const priorRequest = await tx.serviceDeliveredWork.findUnique({ where: { engagementId_requestKey: { engagementId, requestKey } } }), priorReference = await tx.serviceDeliveredWork.findUnique({ where: { engagementId_referenceKey: { engagementId, referenceKey } } }), prior = priorRequest ?? priorReference;
        if (prior) { if (prior.fingerprint !== fingerprint) throw new ServiceInvoiceError("reference", "This work reference already identifies different delivered work. Its quantity and classification are retained.", 409); return engagementDetail(tx, access); }
        if (completedDate > now()) throw new ServiceInvoiceError("completedDate", "Record a date on which this work was actually delivered.");
        if (listingId && !await tx.listing.findFirst({ where: { id: listingId, workspaceId: context.workspaceId }, select: { id: true } })) throw new ServiceInvoiceError("listingId", "The related listing is not in this merchant's workspace.", 404);
        if (taskId) {
          if (await tx.serviceDeliveredWork.findFirst({ where: { workspaceId: context.workspaceId, taskId }, select: { id: true } })) throw new ServiceInvoiceError("taskId", "This completed task already has its delivered-work record; reuse it rather than recording its delivery twice.", 409);
          const task = await tx.workspaceTask.findFirst({ where: { id: taskId, workspaceId: context.workspaceId }, select: { id: true, listingId: true, status: true, completions: { select: { id: true }, take: 1 } } });
          if (!task || task.status !== "completed" || !task.completions.length || task.listingId !== listingId) throw new ServiceInvoiceError("taskId", "Link a completed work item for this exact workspace and listing.", 404);
        }
        const last = await tx.serviceDeliveredWork.findFirst({ where: { engagementId }, select: { createdAt: true }, orderBy: { createdAt: "desc" } }), clock = now(), at = new Date(Math.max(clock.getTime(), (last?.createdAt.getTime() ?? 0) + 1));
        await tx.serviceDeliveredWork.create({ data: { engagementId, workspaceId: context.workspaceId, kind, title, reference, referenceKey, completedDate, quantity, listingId, taskId, recordedById: access.user.id, recordedByName: access.user.name, requestKey, fingerprint, createdAt: at } });
        return engagementDetail(tx, access);
      });
    },
    create(actor: ServicePlanActor, engagementId: string, value: unknown) {
      const input = invoiceFields(value, ["source", "reference", "issueDate", "periodStart", "periodEnd", "currency", "requestKey"]), requestKey = invoiceUuid(input.requestKey, "requestKey"), source = input.source, reference = invoiceText(input.reference, "reference", 160), referenceKey = invoiceReference(reference), issueDate = invoiceDate(input.issueDate, "issueDate"), periodStart = invoiceDate(input.periodStart, "periodStart"), periodEnd = invoiceDate(input.periodEnd, "periodEnd"), currency = invoiceCurrency(input.currency);
      if (!["peppypress", "external"].includes(String(source))) throw new ServiceInvoiceError("source", "Create a DoodleFleet invoice or record an externally issued invoice.");
      if (periodEnd < periodStart) throw new ServiceInvoiceError("periodEnd", "The service period ends on or after its start date.");
      const creationFingerprint = invoiceHash({ engagementId, source, referenceKey, issueDate, periodStart, periodEnd, currency });
      return withInvoiceAccess(database, actor, engagementId, async (tx, access) => {
        requireInvoiceCoordinator(access); const context = invoiceContext(access), priorRequest = await tx.serviceInvoice.findUnique({ where: { engagementId_requestKey: { engagementId, requestKey } } }), priorReference = await tx.serviceInvoice.findUnique({ where: { merchantUserId_referenceKey: { merchantUserId: context.merchantId, referenceKey } } }), prior = priorRequest ?? priorReference;
        if (prior) { if (prior.engagementId !== engagementId || prior.creationFingerprint !== creationFingerprint) throw new ServiceInvoiceError("reference", "This merchant invoice reference is already recorded with different invoice details.", 409); return invoiceDetail(tx, access, prior.id); }
        const agreement = await acceptedInvoiceAgreement(tx, access); if (!agreement) throw new ServiceInvoiceError("agreement", "The merchant must accept a service agreement before an invoice can be prepared.", 409);
        if (agreement.terms.currency !== currency) throw new ServiceInvoiceError("currency", "The invoice must use the currency accepted in the service agreement.");
        const at = now(), row = await tx.serviceInvoice.create({ data: { engagementId, workspaceId: context.workspaceId, merchantUserId: context.merchantId, merchantName: context.merchantName, source: String(source), reference, referenceKey, issueDate, periodStart, periodEnd, currency, divisor: invoiceDivisor(currency), planVersion: agreement.version, agreementSnapshot: invoiceJson(agreement), lines: [], createdById: access.user.id, createdByName: access.user.name, requestKey, creationFingerprint, createdAt: at, updatedAt: at } });
        await event(tx, access, row.id, "invoice_created", row.revision, creationFingerprint, requestKey, "requested");
        return invoiceDetail(tx, access, row.id);
      });
    },
    save(actor: ServicePlanActor, engagementId: string, invoiceId: string, value: unknown) {
      const input = invoiceFields(value, ["expectedRevision", "lines", "requestKey"]), expectedRevision = invoiceQuantity(input.expectedRevision, "expectedRevision"), requestKey = invoiceUuid(input.requestKey, "requestKey");
      if (!Array.isArray(input.lines) || input.lines.length > 200) throw new ServiceInvoiceError("lines", "Choose at most 200 delivered work lines.");
      const lines: InvoiceLineInput[] = input.lines.map((value) => { const line = invoiceFields(value, ["workId", "kind", "quantity", "unitRateMinor"]), kind = line.kind; if (!["setup_fee", "recurring_fee", "revision", "included_work", "extra"].includes(String(kind))) throw new ServiceInvoiceError("kind", "Choose setup, recurring, revision, included work or an extra."); return { workId: invoiceUuid(line.workId, "workId"), kind: kind as InvoiceLineInput["kind"], quantity: invoiceQuantity(line.quantity), unitRateMinor: invoiceAmount(line.unitRateMinor, "unitRateMinor") }; });
      if (new Set(lines.map((line) => line.workId)).size !== lines.length) throw new ServiceInvoiceError("workId", "A delivered work item may appear only once on an invoice.");
      const fingerprint = invoiceHash({ invoiceId, expectedRevision, lines });
      return withInvoiceAccess(database, actor, engagementId, async (tx, access) => {
        requireInvoiceCoordinator(access); const row = await storedInvoice(tx, engagementId, invoiceUuid(invoiceId, "invoiceId")), previous = await retry(tx, engagementId, requestKey, "invoice_saved", fingerprint);
        if (previous) { if (previous.invoiceId !== invoiceId) throw new ServiceInvoiceError("requestKey", "This retry belongs to a different invoice.", 409); return invoiceDetail(tx, access, invoiceId); }
        if (row.status !== "draft") throw new ServiceInvoiceError("status", "Issued invoices retain their exact rates and authorisations. Record a separate credit or invoice.", 409);
        if (row.revision !== expectedRevision) throw new ServiceInvoiceError("expectedRevision", "The invoice draft changed. Refresh and review the latest values before saving.", 409);
        for (const line of lines) { const work = await tx.serviceDeliveredWork.findFirst({ where: { id: line.workId, engagementId, workspaceId: row.workspaceId }, include: { consumption: true } }); if (!work) throw new ServiceInvoiceError("workId", "Select delivered work from this exact merchant engagement.", 404); if (line.quantity !== work.quantity) throw new ServiceInvoiceError("quantity", "Invoice the recorded whole delivered-work quantity; create a distinct work record for a separate delivery."); if (work.consumption) throw new ServiceInvoiceError("workId", "This work was already recorded on an issued invoice.", 409); }
        const changed = invoiceHash(row.lines) !== invoiceHash(lines), revision = row.revision + (changed ? 1 : 0);
        if (changed) await tx.serviceInvoice.update({ where: { id: invoiceId }, data: { lines: invoiceJson(lines), revision, updatedAt: now() } });
        // Projection validates immutable work kinds and allowance classification.
        const detail = await invoiceDetail(tx, access, invoiceId);
        await event(tx, access, invoiceId, "invoice_saved", revision, fingerprint, requestKey, "requested"); return detail;
      });
    },
    requestApproval(actor: ServicePlanActor, engagementId: string, invoiceId: string, value: unknown) {
      const input = invoiceFields(value, ["fingerprint", "note", "requestKey"]), fingerprint = invoiceText(input.fingerprint, "fingerprint", 64), note = invoiceText(input.note, "note", 2000), requestKey = invoiceUuid(input.requestKey, "requestKey");
      return withInvoiceAccess(database, actor, engagementId, async (tx, access) => {
        requireInvoiceCoordinator(access); const detail = await invoiceDetail(tx, access, invoiceUuid(invoiceId, "invoiceId"));
        if (detail.invoice.status !== "draft" || detail.fingerprint !== fingerprint) throw new ServiceInvoiceError("fingerprint", "The invoice changed. Review its current work, quantity and rates before requesting approval.", 409);
        if (!detail.lines.some((line) => line.needsApproval)) throw new ServiceInvoiceError("approval", "This invoice has no charge requiring additional merchant authorisation.");
        const prior = await tx.serviceInvoiceApproval.findUnique({ where: { invoiceId_fingerprint: { invoiceId, fingerprint } } }), keyed = await tx.serviceInvoiceApproval.findUnique({ where: { engagementId_requestKey: { engagementId, requestKey } } });
        if (keyed && (keyed.invoiceId !== invoiceId || keyed.fingerprint !== fingerprint)) throw new ServiceInvoiceError("requestKey", "This request key belongs to another exact charge review.", 409);
        if (!prior) { await tx.serviceInvoiceApproval.create({ data: { invoiceId, engagementId, revision: detail.invoice.revision, fingerprint, snapshot: invoiceJson(invoiceSnapshot(detail)), note, requesterId: access.user.id, requesterName: access.user.name, approverId: detail.context.merchantId, approverName: detail.context.merchantName, requestKey, createdAt: now() } }); await event(tx, access, invoiceId, "extra_approval_requested", detail.invoice.revision, fingerprint, requestKey, "requested"); }
        return invoiceDetail(tx, access, invoiceId);
      });
    },
    decide(actor: ServicePlanActor, engagementId: string, invoiceId: string, value: unknown) {
      const input = invoiceFields(value, ["approvalId", "fingerprint", "decision", "evidence", "requestKey"]), approvalId = invoiceUuid(input.approvalId, "approvalId"), fingerprint = invoiceText(input.fingerprint, "fingerprint", 64), decision = input.decision, evidence = invoiceText(input.evidence, "evidence", 4000), requestKey = invoiceUuid(input.requestKey, "requestKey");
      if (!["approved", "changes_requested"].includes(String(decision))) throw new ServiceInvoiceError("decision", "Approve this exact charge or request changes.");
      return withInvoiceAccess(database, actor, engagementId, async (tx, access) => {
        const detail = await invoiceDetail(tx, access, invoiceUuid(invoiceId, "invoiceId")), approval = await tx.serviceInvoiceApproval.findFirst({ where: { id: approvalId, invoiceId, engagementId }, include: { decision: true } });
        if (access.role !== "merchant" || !approval || approval.approverId !== access.user.id || detail.context.merchantId !== access.user.id) throw new ServiceInvoiceError("permission", "Only this engagement's named merchant decision-maker may authorise the extra charge.", 403);
        if (fingerprint !== detail.fingerprint || approval.fingerprint !== fingerprint || invoiceHash(approval.snapshot) !== fingerprint) throw new ServiceInvoiceError("fingerprint", "The charge changed after this review opened. Inspect and authorise the new work, quantity and rate.", 409);
        if (approval.decision) { if (approval.decision.decision !== decision) throw new ServiceInvoiceError("decision", "This exact charge review already has a terminal decision.", 409); return detail; }
        if (detail.invoice.status !== "draft") throw new ServiceInvoiceError("status", "Only a current draft charge can receive a new decision.", 409);
        await tx.serviceInvoiceDecision.create({ data: { approvalId, decision: String(decision), actorId: access.user.id, actorName: access.user.name, evidence, requestKey, createdAt: now() } });
        await event(tx, access, invoiceId, decision === "approved" ? "extra_charge_approved" : "extra_changes_requested", detail.invoice.revision, fingerprint, requestKey, "confirmed"); return invoiceDetail(tx, access, invoiceId);
      });
    },
    issue(actor: ServicePlanActor, engagementId: string, invoiceId: string, value: unknown) {
      const input = invoiceFields(value, ["fingerprint", "confirmed", "requestKey"]), fingerprint = invoiceText(input.fingerprint, "fingerprint", 64), requestKey = invoiceUuid(input.requestKey, "requestKey");
      if (input.confirmed !== true) throw new ServiceInvoiceError("confirmed", "Explicitly confirm this exact invoice before issuing it.");
      return withInvoiceAccess(database, actor, engagementId, async (tx, access) => {
        requireInvoiceCoordinator(access); const detail = await invoiceDetail(tx, access, invoiceUuid(invoiceId, "invoiceId"));
        if (detail.invoice.status === "issued") { if (detail.fingerprint !== fingerprint) throw new ServiceInvoiceError("fingerprint", "This invoice was issued with different retained terms.", 409); return detail; }
        if (detail.fingerprint !== fingerprint) throw new ServiceInvoiceError("fingerprint", "The invoice or allowance use changed. Review the current charges before issuing.", 409);
        if (detail.blockers.length) throw new ServiceInvoiceError(detail.blockers[0].field, detail.blockers[0].message, 409);
        const snapshot = invoiceSnapshot(detail); if (invoiceHash(snapshot) !== fingerprint) throw new ServiceInvoiceError("fingerprint", "The exact reviewed invoice could not be reproduced.", 409);
        const at = now();
        for (const line of detail.lines) await tx.serviceInvoiceConsumption.create({ data: { invoiceId, engagementId, workId: line.workId, planVersion: detail.agreement.version, listingId: line.listingId, kind: line.kind, quantity: line.quantity, includedQuantity: line.includedQuantity, chargeableQuantity: line.chargeableQuantity, periodKey: line.kind === "setup_fee" ? "once" : `${detail.invoice.periodStart}/${detail.invoice.periodEnd}`, createdAt: at } });
        const exactApprovals = await tx.serviceInvoiceApproval.findMany({ where: { invoiceId, engagementId, fingerprint, decision: { is: { decision: "approved", actorId: detail.context.merchantId } } }, include: { decision: true }, orderBy: { id: "asc" } });
        const retainedSnapshot = { ...snapshot, authorisations: exactApprovals.map((approval) => ({ approvalId: approval.id, decisionId: approval.decision!.id, actorId: approval.decision!.actorId, actorName: approval.decision!.actorName, decidedAt: approval.decision!.createdAt, evidence: approval.decision!.evidence, fingerprint: approval.fingerprint })) };
        await tx.serviceInvoice.update({ where: { id: invoiceId }, data: { status: "issued", issuedSnapshot: invoiceJson(retainedSnapshot), issuedFingerprint: fingerprint, totalMinor: detail.balance.totalMinor, issuedAt: at, issuedById: access.user.id, issuedByName: access.user.name, updatedAt: at } });
        await event(tx, access, invoiceId, detail.invoice.source === "external" ? "external_invoice_recorded" : "invoice_issued", detail.invoice.revision, fingerprint, requestKey); return invoiceDetail(tx, access, invoiceId);
      });
    },
    movement(actor: ServicePlanActor, engagementId: string, invoiceId: string, value: unknown) {
      const input = invoiceFields(value, ["kind", "reference", "occurredDate", "amountMinor", "currency", "evidence", "requestKey"]), kind = input.kind, reference = invoiceText(input.reference, "reference", 160), referenceKey = invoiceReference(reference), occurredDate = invoiceDate(input.occurredDate, "occurredDate"), amountMinor = invoiceAmount(input.amountMinor, "amountMinor"), currency = invoiceCurrency(input.currency), evidence = invoiceText(input.evidence, "evidence", 2000), requestKey = invoiceUuid(input.requestKey, "requestKey");
      if (!["payment", "credit"].includes(String(kind)) || amountMinor === 0) throw new ServiceInvoiceError("amountMinor", "Record a positive confirmed payment or credit.");
      const fingerprint = invoiceHash({ invoiceId, kind, referenceKey, occurredDate, amountMinor, currency, evidence });
      return withInvoiceAccess(database, actor, engagementId, async (tx, access) => {
        requireInvoiceCoordinator(access); const detail = await invoiceDetail(tx, access, invoiceUuid(invoiceId, "invoiceId")), prior = await tx.serviceInvoiceMovement.findUnique({ where: { merchantUserId_kind_referenceKey: { merchantUserId: detail.context.merchantId, kind: String(kind), referenceKey } } }), keyed = await tx.serviceInvoiceMovement.findUnique({ where: { engagementId_requestKey: { engagementId, requestKey } } });
        if (prior || keyed) { const retained = prior ?? keyed!; if (retained.invoiceId !== invoiceId || retained.fingerprint !== fingerprint) throw new ServiceInvoiceError("reference", "This external payment or credit reference already records a different confirmed movement.", 409); return detail; }
        if (detail.invoice.status !== "issued") throw new ServiceInvoiceError("status", "Issue or record the invoice before recording a confirmed payment or credit.", 409);
        if (currency !== detail.invoice.currency) throw new ServiceInvoiceError("currency", "A payment or credit must use the issued invoice currency.");
        if (occurredDate > now() || occurredDate < invoiceDate(detail.invoice.issueDate, "issueDate")) throw new ServiceInvoiceError("occurredDate", "Record an actual payment or credit date on or after the invoice date.");
        if (amountMinor > detail.balance.outstandingMinor) throw new ServiceInvoiceError("amountMinor", "This payment or credit exceeds the invoice's remaining outstanding balance.", 409);
        await tx.serviceInvoiceMovement.create({ data: { invoiceId, engagementId, workspaceId: detail.context.workspaceId, merchantUserId: detail.context.merchantId, kind: String(kind), reference, referenceKey, occurredDate, amountMinor, currency, divisor: invoiceDivisor(currency), evidence, actorId: access.user.id, actorName: access.user.name, requestKey, fingerprint, createdAt: now() } });
        await event(tx, access, invoiceId, kind === "payment" ? "payment_recorded" : "credit_recorded", detail.invoice.revision, fingerprint, requestKey); return invoiceDetail(tx, access, invoiceId);
      });
    },
  };
}
