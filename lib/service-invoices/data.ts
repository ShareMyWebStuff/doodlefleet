import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { PlanAccess } from "@/lib/service-plans/access";
import { normalizeServicePlanTerms } from "@/lib/service-plans/policy";
import { invoiceContext } from "./access";
import { invoiceAmount, invoiceDecimalMinor, invoiceDivisor, invoiceHash, ServiceInvoiceError, type DeliveredWork, type InvoiceAgreement, type InvoiceLine, type InvoiceLineInput, type ServiceInvoiceDetail, type ServiceInvoiceSummary } from "./policy";

export const invoiceInclude = { approvals: { include: { decision: true }, orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }] }, movements: { orderBy: [{ occurredDate: "asc" as const }, { id: "asc" as const }] }, events: { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] } } satisfies Prisma.ServiceInvoiceInclude;
export type StoredInvoice = Prisma.ServiceInvoiceGetPayload<{ include: typeof invoiceInclude }>;
export const invoiceJson = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export const invoiceDay = (value: Date) => value.toISOString().slice(0, 10);
export async function acceptedInvoiceAgreement(tx: Prisma.TransactionClient, access: PlanAccess): Promise<InvoiceAgreement | null> {
  const plan = await tx.servicePlan.findUnique({ where: { engagementId: access.engagement.id }, select: { currentAcceptedVersion: true } });
  if (!plan?.currentAcceptedVersion) return null;
  const version = await tx.servicePlanVersion.findUnique({ where: { engagementId_version: { engagementId: access.engagement.id, version: plan.currentAcceptedVersion } }, include: { decision: true } });
  if (!version?.decision || version.decision.decision !== "accepted" || version.decision.actorId !== access.engagement.merchantUserId) return null;
  return { version: version.version, terms: normalizeServicePlanTerms(version.terms), acceptedAt: version.decision.createdAt, actorName: version.decision.actorName };
}
export async function storedInvoice(tx: Prisma.TransactionClient, engagementId: string, invoiceId: string) {
  const invoice = await tx.serviceInvoice.findFirst({ where: { id: invoiceId, engagementId }, include: invoiceInclude });
  if (!invoice) throw new ServiceInvoiceError("invoiceId", "Invoice not found for this merchant engagement.", 404);
  return invoice;
}
export function invoiceBalance(row: Pick<StoredInvoice, "totalMinor" | "movements">, draftTotal = 0) {
  const totalMinor = row.totalMinor ?? draftTotal, paidMinor = row.movements.filter((entry) => entry.kind === "payment").reduce((sum, entry) => sum + entry.amountMinor, 0), creditedMinor = row.movements.filter((entry) => entry.kind === "credit").reduce((sum, entry) => sum + entry.amountMinor, 0);
  return { totalMinor, paidMinor, creditedMinor, outstandingMinor: totalMinor - paidMinor - creditedMinor };
}
export function invoiceSummary(row: StoredInvoice, draftTotal = 0): ServiceInvoiceSummary {
  const balance = invoiceBalance(row, draftTotal);
  return { id: row.id, engagementId: row.engagementId, workspaceId: row.workspaceId, merchantName: row.merchantName, reference: row.reference, source: row.source as "peppypress" | "external", status: row.status as "draft" | "issued", issueDate: invoiceDay(row.issueDate), periodStart: invoiceDay(row.periodStart), periodEnd: invoiceDay(row.periodEnd), currency: row.currency, totalMinor: balance.totalMinor, outstandingMinor: balance.outstandingMinor, revision: row.revision };
}
export async function deliveredWork(tx: Prisma.TransactionClient, engagementId: string): Promise<DeliveredWork[]> {
  const rows = await tx.serviceDeliveredWork.findMany({ where: { engagementId }, include: { consumption: { select: { invoiceId: true } } }, orderBy: [{ completedDate: "asc" }, { createdAt: "asc" }, { id: "asc" }], take: 500 });
  return rows.map((row) => ({ id: row.id, kind: row.kind as DeliveredWork["kind"], title: row.title, reference: row.reference, completedDate: invoiceDay(row.completedDate), quantity: row.quantity, listingId: row.listingId, taskId: row.taskId, recordedByName: row.recordedByName, consumedInvoiceId: row.consumption?.invoiceId ?? null }));
}
export type InvoiceCommercialSnapshot = { schemaVersion: 1; invoice: { id: string; engagementId: string; workspaceId: string; merchantId: string; reference: string; source: string; issueDate: string; periodStart: string; periodEnd: string; currency: string; divisor: number; revision: number }; agreement: InvoiceAgreement; lines: InvoiceLine[]; allowances: ServiceInvoiceDetail["allowances"]; totalMinor: number; extraMinor: number };

async function commercialProjection(tx: Prisma.TransactionClient, row: StoredInvoice) {
  const agreement = row.agreementSnapshot as unknown as InvoiceAgreement;
  const normalizedAgreement: InvoiceAgreement = { ...agreement, acceptedAt: new Date(agreement.acceptedAt), terms: normalizeServicePlanTerms(agreement.terms) };
  const inputs = row.lines as unknown as InvoiceLineInput[], workIds = inputs.map((line) => line.workId);
  const works = await tx.serviceDeliveredWork.findMany({ where: { engagementId: row.engagementId, workspaceId: row.workspaceId, OR: [{ id: { in: workIds } }, { kind: "revision", completedDate: { gte: new Date(invoiceDay(normalizedAgreement.acceptedAt) + "T00:00:00Z") } }] }, include: { consumption: true, task: { select: { id: true, status: true, listingId: true } } }, orderBy: [{ completedDate: "asc" }, { createdAt: "asc" }, { id: "asc" }] });
  const blockers: ServiceInvoiceDetail["blockers"] = [], lines: InvoiceLine[] = [], allowances = new Map<string, ServiceInvoiceDetail["allowances"][number]>();
  const charge = (quantity: number, rate: number) => { const amount = BigInt(quantity) * BigInt(rate); if (amount > 2_000_000_000n) throw new ServiceInvoiceError("lines", "The line total exceeds the supported minor-unit amount."); return Number(amount); };
  if (!inputs.length) blockers.push({ field: "lines", message: "Add at least one delivered work item before issuing." });
  let totalMinor = 0, extraMinor = 0;
  for (const input of inputs) {
    const work = works.find((item) => item.id === input.workId);
    if (!work) { blockers.push({ field: "workId", message: "A selected work record no longer belongs to this exact merchant engagement." }); continue; }
    if (work.consumption && work.consumption.invoiceId !== row.id) blockers.push({ field: "workId", message: `${work.title} was already included on another issued invoice.` });
    if (work.task && work.task.status !== "completed") blockers.push({ field: "taskId", message: `${work.title}: its linked work item has been reopened. Confirm delivery before issuing.` });
    if (work.completedDate < row.periodStart || work.completedDate > row.periodEnd || work.completedDate > row.issueDate) blockers.push({ field: "period", message: `${work.title}: delivery must fall within the service period and no later than issue date.` });
    if (invoiceDay(work.completedDate) < invoiceDay(normalizedAgreement.acceptedAt)) blockers.push({ field: "agreement", message: `${work.title}: the recorded delivery predates this agreement's acceptance.` });
    let includedQuantity = 0, chargeableQuantity = input.quantity, usedBefore = 0, allowance: number | null = null;
    if (work.kind === "revision") {
      if (input.kind !== "revision" || !work.listingId) throw new ServiceInvoiceError("kind", "Revision work must retain its revision classification and exact listing.");
      allowance = normalizedAgreement.terms.revisionAllowance;
      const position = works.findIndex((item) => item.id === work.id);
      usedBefore = works.slice(0, position).filter((item) => item.kind === "revision" && item.listingId === work.listingId && (!item.consumption || item.consumption.planVersion === row.planVersion)).reduce((sum, item) => sum + item.quantity, 0);
      if (allowance === null) blockers.push({ field: "allowance", message: `${work.title}: the accepted agreement has no revision allowance.` });
      includedQuantity = Math.min(input.quantity, Math.max(0, (allowance ?? 0) - usedBefore)); chargeableQuantity = input.quantity - includedQuantity;
      const prior = allowances.get(work.listingId);
      allowances.set(work.listingId, { listingId: work.listingId, allowed: allowance ?? 0, usedBefore: Math.min(prior?.usedBefore ?? usedBefore, usedBefore), included: (prior?.included ?? 0) + includedQuantity, extra: (prior?.extra ?? 0) + chargeableQuantity });
    } else if (input.kind === "revision") throw new ServiceInvoiceError("kind", "Only a recorded revision can use the revision allowance.");
    if (work.kind === "extra" && input.kind !== "extra") throw new ServiceInvoiceError("kind", "Chargeable extra work cannot be relabelled as included work or a package fee.");
    if (["setup_fee", "recurring_fee"].includes(input.kind) && work.kind !== "service") throw new ServiceInvoiceError("kind", "Package fees require their own completed service record.");
    if (input.kind === "included_work") { if (work.kind !== "service" || input.unitRateMinor !== 0) throw new ServiceInvoiceError("unitRateMinor", "Included service work has an explicit zero charge and cannot consume revision work."); includedQuantity = input.quantity; chargeableQuantity = 0; }
    const amountMinor = charge(chargeableQuantity, input.unitRateMinor);
    const agreedFee = invoiceDecimalMinor(normalizedAgreement.terms.feeAmount, row.currency), packageFee = ["setup_fee", "recurring_fee"].includes(input.kind), needsApproval = amountMinor > 0 && (packageFee ? input.quantity !== 1 || input.unitRateMinor !== agreedFee : chargeableQuantity > 0);
    if (packageFee) {
      const prior = await tx.serviceInvoiceConsumption.findMany({ where: { engagementId: row.engagementId, planVersion: row.planVersion, kind: input.kind, invoiceId: { not: row.id } }, include: { invoice: { select: { periodStart: true, periodEnd: true } } } });
      if (prior.some((entry) => input.kind === "setup_fee" || entry.invoice.periodStart <= row.periodEnd && entry.invoice.periodEnd >= row.periodStart)) blockers.push({ field: "period", message: input.kind === "setup_fee" ? "The setup fee for this agreement was already invoiced." : "A recurring package fee already covers an overlapping service period." });
      if (inputs.filter((line) => line.kind === input.kind).length > 1) blockers.push({ field: "kind", message: "Use one package-fee line per invoice." });
    }
    totalMinor += amountMinor; if (needsApproval) extraMinor += amountMinor;
    invoiceAmount(totalMinor, "totalMinor"); invoiceAmount(extraMinor, "extraMinor");
    lines.push({ ...input, title: work.title, workReference: work.reference, completedDate: invoiceDay(work.completedDate), listingId: work.listingId, taskId: work.taskId, allowance, usedBefore, includedQuantity, chargeableQuantity, amountMinor, needsApproval, authorisation: needsApproval ? "Exact merchant authorisation required for this work, quantity and rate" : `Accepted service agreement version ${row.planVersion}` });
  }
  const snapshot: InvoiceCommercialSnapshot = { schemaVersion: 1, invoice: { id: row.id, engagementId: row.engagementId, workspaceId: row.workspaceId, merchantId: row.merchantUserId, reference: row.reference, source: row.source, issueDate: invoiceDay(row.issueDate), periodStart: invoiceDay(row.periodStart), periodEnd: invoiceDay(row.periodEnd), currency: row.currency, divisor: row.divisor, revision: row.revision }, agreement: normalizedAgreement, lines, allowances: [...allowances.values()].sort((a, b) => a.listingId.localeCompare(b.listingId)), totalMinor, extraMinor };
  return { snapshot, blockers };
}
export async function invoiceDetail(tx: Prisma.TransactionClient, access: PlanAccess, invoiceId: string): Promise<ServiceInvoiceDetail> {
  const context = invoiceContext(access), row = await storedInvoice(tx, context.engagementId, invoiceId);
  let projection = row.status === "issued" ? { snapshot: row.issuedSnapshot as unknown as InvoiceCommercialSnapshot, blockers: [] as ServiceInvoiceDetail["blockers"] } : await commercialProjection(tx, row);
  if (!projection.snapshot) throw new ServiceInvoiceError("invoice", "The issued invoice's immutable snapshot is missing.", 409);
  const fingerprint = row.status === "issued" ? row.issuedFingerprint! : invoiceHash(projection.snapshot), snapshot = projection.snapshot;
  const approvals = row.approvals.map((approval) => {
    const terms = approval.snapshot as unknown as InvoiceCommercialSnapshot, current = approval.fingerprint === fingerprint;
    return { id: approval.id, fingerprint: approval.fingerprint, revision: approval.revision, note: approval.note, requesterName: approval.requesterName, approverName: approval.approverName, createdAt: approval.createdAt, isCurrent: current, status: !current ? "superseded" as const : approval.decision?.decision === "approved" ? "approved" as const : approval.decision?.decision === "changes_requested" ? "changes_requested" as const : "pending" as const, snapshot: { lines: terms.lines, totalMinor: terms.totalMinor, extraMinor: terms.extraMinor, agreementVersion: terms.agreement.version }, decision: approval.decision ? { decision: approval.decision.decision as "approved" | "changes_requested", actorName: approval.decision.actorName, evidence: approval.decision.evidence, createdAt: approval.decision.createdAt } : null };
  });
  const authorised = approvals.some((approval) => approval.isCurrent && approval.status === "approved" && row.approvals.find((item) => item.id === approval.id)?.decision?.actorId === context.merchantId);
  if (row.status === "draft" && snapshot.extraMinor > 0 && !authorised) projection = { ...projection, blockers: [...projection.blockers, { field: "approval", message: "The merchant must approve this exact extra work, quantity and rate before the invoice can be issued." }] };
  const canEdit = access.role === "representative" && row.status === "draft";
  return { context, invoice: invoiceSummary(row, snapshot.totalMinor), agreement: { ...snapshot.agreement, acceptedAt: new Date(snapshot.agreement.acceptedAt) }, lines: snapshot.lines, allowances: snapshot.allowances, approvals, movements: row.movements.map((entry) => ({ id: entry.id, kind: entry.kind as "payment" | "credit", reference: entry.reference, occurredDate: invoiceDay(entry.occurredDate), amountMinor: entry.amountMinor, currency: entry.currency, evidence: entry.evidence, actorName: entry.actorName, createdAt: entry.createdAt })), history: row.events.map((entry) => ({ id: entry.id, action: entry.action, actorName: entry.actorName, createdAt: entry.createdAt, version: entry.version, outcome: entry.outcome })), balance: invoiceBalance(row, snapshot.totalMinor), fingerprint, blockers: projection.blockers, permissions: { canEdit, canIssue: canEdit && projection.blockers.length === 0, canRequestApproval: canEdit && snapshot.extraMinor > 0 && !approvals.some((approval) => approval.isCurrent), canDecide: access.role === "merchant" && row.status === "draft" && approvals.some((approval) => approval.isCurrent && approval.status === "pending"), canRecordMovement: access.role === "representative" && row.status === "issued" }, work: await deliveredWork(tx, context.engagementId), issuedAt: row.issuedAt, issuedByName: row.issuedByName, issuedSnapshot: row.issuedSnapshot as Record<string, unknown> | null };
}
export function invoiceSnapshot(detail: ServiceInvoiceDetail): InvoiceCommercialSnapshot {
  return { schemaVersion: 1, invoice: { id: detail.invoice.id, engagementId: detail.context.engagementId, workspaceId: detail.context.workspaceId, merchantId: detail.context.merchantId, reference: detail.invoice.reference, source: detail.invoice.source, issueDate: detail.invoice.issueDate, periodStart: detail.invoice.periodStart, periodEnd: detail.invoice.periodEnd, currency: detail.invoice.currency, divisor: invoiceDivisor(detail.invoice.currency), revision: detail.invoice.revision }, agreement: detail.agreement, lines: detail.lines, allowances: detail.allowances, totalMinor: detail.balance.totalMinor, extraMinor: detail.lines.filter((line) => line.needsApproval).reduce((sum, line) => sum + line.amountMinor, 0) };
}
