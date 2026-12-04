import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { getWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { calculateTransactionContribution } from "@/lib/transactions/calculations";
import { transactionContributionParts } from "@/lib/transactions/data";
import { transactionEntryAsOf } from "@/lib/transactions/report-service";
import { transactionReportCutoff, transactionReportDate, transactionReportRange } from "@/lib/transactions/report-policy";
import { getTransactionAccess } from "@/lib/transactions/access";
import type { TransactionSourceIssue } from "@/lib/transactions/source-policy";
import { refundDivisor } from "@/lib/order-refunds/policy";
import { calculatePaidSpend, evaluatePaidCampaignThresholds, exactPaidSum, paidAttributionWindow, type PaidSpendRow, type PaidThresholdResult } from "./calculations";
import type { PaidCampaignContent, PaidCampaignSource } from "./policy";
import { paidCampaignPeople } from "./access";

export type PaidCampaignReportAttribution = {
  id: string; source: string; reference: string; receiptReference: string; touchAt: string; reportedAt: string;
  orderId: string | null; lineId: string | null; purchaseAt: string | null;
  attributionWindowHours: number | null; approvedRevision: number | null;
  status: "included" | "uncosted" | "unmatched" | "outside_window" | "outside_period" | "duplicate" | "currency_mismatch" | "unavailable";
  included: boolean; reason: string; currency: string | null; contributionMinor: number | null; complete: boolean;
  missing: { category: string; reason: string; reference: string | null }[];
  orderHref: string | null; transactionsHref: string | null;
};
export type PaidCampaignReportBreach = { id: string; kind: string; status: string; occurrence: number; reason: string; nextAction: string; assigneeId: string | null; assigneeName: string; taskId: string; taskHref: string; taskStatus: string; openedAt: string; resolvedAt: string | null };
export type PaidCampaignReport = {
  campaignId: string; revision: number; currency: string; divisor: number;
  attributionWindowHours: number | null;
  range: { startDate: string; endDate: string; timeZone: string; startAt: string; endAtExclusive: string };
  cutoff: string; generatedAt: string; evaluationCurrent: boolean;
  actualSpendMinor: number | null; spendComplete: boolean; spendIssues: string[]; spendRows: PaidSpendRow[];
  attributedOrderCount: number; costedOrderCount: number; uncostedOrderCount: number;
  contributionBeforeAdvertisingMinor: number | null; contributionAfterAdvertisingMinor: number | null;
  knownCostedContributionMinor: number; complete: boolean; attributions: PaidCampaignReportAttribution[];
  campaignActualSpendMinor: number | null; campaignSpendComplete: boolean; campaignContributionAfterMinor: number | null;
  campaignAttributedOrderCount: number; campaignContributionComplete: boolean;
  criteria: PaidThresholdResult; breaches: PaidCampaignReportBreach[];
  externallyPaused: boolean; externalPause: { source: string; reference: string; pausedAt: string; evidence: string } | null;
  scopeNotes: string[];
};
export type PaidCampaignReportScope = { access: WorkspaceAccess; actor: WorkspaceActor; campaignId: string };
export type PaidCampaignReportInput = { startDate?: string; endDate?: string; cutoff?: string };
export type PaidCampaignReportReader = (tx: Prisma.TransactionClient, scope: PaidCampaignReportScope, input: PaidCampaignReportInput, at: Date) => Promise<PaidCampaignReport>;

/** Internal financial projection. Its public service caller must first enforce
 * this exact campaign's finance grant. The central verified approval hook may
 * use it internally to update review work, without returning financial data to
 * a Reviewer. It performs no provider calls or PP038 source materialisation. */
export const readPaidCampaignReport: PaidCampaignReportReader = async (tx, scope, input, at) => {
  const workspaceId = scope.access.id, access = await getWorkspaceAccess(tx, scope.actor, workspaceId);
  if (access.ownerId !== scope.access.ownerId) throw new WorkspaceAccessError(403, "The merchant workspace context changed.");
  const cutoff = transactionReportCutoff(input.cutoff, at) ?? at.toISOString(), cut = new Date(cutoff);
  const campaign = await tx.paidCampaign.findFirst({ where: { id: scope.campaignId, workspaceId }, include: { revisions: { where: { createdAt: { lte: cut }, approvalRequest: { status: "approved", decisionAt: { lte: cut } } }, include: { approvalRequest: true }, orderBy: { number: "desc" } }, spends: { where: { createdAt: { lte: cut }, reportedAt: { lte: cut } } }, attributions: { where: { createdAt: { lte: cut }, reportedAt: { lte: cut }, touchAt: { lte: cut } }, orderBy: [{ touchAt: "desc" }, { source: "asc" }, { reference: "asc" }, { id: "asc" }] }, events: { where: { action: "attribution_recorded", createdAt: { lte: cut } }, select: { resultId: true, details: true }, orderBy: { createdAt: "desc" } }, launches: { where: { createdAt: { lte: cut }, startedAt: { lte: cut } }, orderBy: [{ startedAt: "asc" }, { id: "asc" }] }, pauses: { where: { createdAt: { lte: cut }, pausedAt: { lte: cut } }, orderBy: [{ pausedAt: "desc" }, { id: "asc" }] }, breaches: { where: { openedAt: { lte: cut }, lastObservedAt: { lte: cut } }, orderBy: [{ openedAt: "desc" }, { id: "asc" }] } } });
  if (!campaign) throw new WorkspaceAccessError(404, "Paid campaign not found in this merchant workspace.");
  const revision = campaign.revisions[0];
  if (!revision) throw new WorkspaceAccessError(409, "Approve an exact paid campaign revision before reviewing its financial results.");
  const content = revision.content as unknown as PaidCampaignContent;
  if (!content.startAt || !content.endAt) throw new WorkspaceAccessError(409, "The approved campaign reporting period is unavailable.");
  if (Boolean(input.startDate) !== Boolean(input.endDate)) throw new WorkspaceAccessError(400, "Choose both reporting dates.");
  const range = transactionReportRange(input.startDate || transactionReportDate(content.startAt), input.endDate || transactionReportDate(content.endAt));
  let divisor: number;
  try { divisor = refundDivisor(content.currency); } catch { throw new WorkspaceAccessError(409, "This approved campaign has no supported exact currency basis."); }
  const periodSpend = calculatePaidSpend(campaign.spends, { currency: content.currency, startAt: range.startAt, endAt: range.endAtExclusive, cutoff });
  // Lifetime spend protects the approved cap regardless of a narrower UI
  // period. A late observation cannot be backdated through the source cutoff.
  const firstSpend = campaign.spends.length ? Math.min(...campaign.spends.map(row => row.periodStartAt.getTime())) : new Date(content.startAt).getTime();
  const campaignSpend = calculatePaidSpend(campaign.spends, { currency: content.currency, startAt: new Date(Math.min(firstSpend, new Date(content.startAt).getTime())), endAt: cut, cutoff });
  const requestedOrders = [...new Set(campaign.attributions.flatMap(row => row.orderId ? [row.orderId] : []))], requestedReferences = [...new Set(campaign.attributions.map(row => row.receiptReference).filter(Boolean))];
  const receipts = requestedOrders.length || requestedReferences.length ? await tx.etsyOrderReceipt.findMany({ where: { workspaceId, shopId: campaign.shopId, createdAt: { lte: cut }, purchaseAt: { lte: cut }, OR: [{ orderId: { in: requestedOrders } }, { receiptId: { in: requestedReferences } }] }, select: { id: true, orderId: true, receiptId: true, purchaseAt: true, transactions: { where: { createdAt: { lte: cut } }, select: { id: true, listingId: true, externalListingId: true, isDigital: true, price: true } } } }) : [];
  type Attribution = typeof campaign.attributions[number];
  type Receipt = typeof receipts[number];
  function anchor(attribution: Attribution, receipt: Receipt) {
    const evidence = campaign!.events.find(event => event.resultId === attribution.id)?.details as { attributionScope?: string; evidence?: string; approvedRevisionId?: string; promotedListingId?: string; promotedExternalListingId?: string } | undefined;
    const approved = campaign!.revisions.find(row => row.id === evidence?.approvedRevisionId), pinned = (approved?.source ?? revision.source) as unknown as PaidCampaignSource | null;
    const rules = (approved?.content ?? content) as unknown as PaidCampaignContent;
    const matches = (line: Receipt["transactions"][number]) => Boolean(pinned?.destination && pinned.destination.shopId === campaign!.shopId && (line.listingId && line.listingId === pinned.destination.listingId || line.externalListingId && line.externalListingId === pinned.destination.externalListingId));
    const selected = attribution.lineId ? receipt.transactions.find(line => line.id === attribution.lineId && matches(line)) : receipt.transactions.find(matches);
    const verified = Boolean(selected && approved && evidence?.promotedListingId === pinned?.destination.listingId && evidence?.promotedExternalListingId === pinned?.destination.externalListingId && evidence?.attributionScope === (attribution.lineId ? "line" : "order") && (attribution.lineId || typeof evidence.evidence === "string" && evidence.evidence.trim()));
    return { selected, verified, content: rules, approvedRevision: approved?.number ?? null };
  }
  const authorisedReceipts = receipts.filter(receipt => campaign.attributions.some(attribution => {
    if (!(attribution.orderId ? attribution.orderId === receipt.orderId : attribution.receiptReference === receipt.receiptId)) return false;
    const source = anchor(attribution, receipt);
    return source.verified && source.content.startAt && source.content.endAt && attribution.touchAt >= new Date(source.content.startAt) && attribution.touchAt <= new Date(source.content.endAt) && paidAttributionWindow(attribution.touchAt, receipt.purchaseAt, source.content.attributionWindowHours).eligible;
  }));
  const orderIds = authorisedReceipts.map(row => row.orderId);
  const entries = orderIds.length ? await tx.transactionEntry.findMany({ where: { workspaceId, shopId: campaign.shopId, createdAt: { lte: cut }, occurredAt: { lte: cut }, OR: [{ boundOrderId: { in: orderIds } }, { allocations: { some: { createdAt: { lte: cut }, parts: { some: { orderId: { in: orderIds } } } } } }] }, select: { id: true, category: true, status: true, amountMinor: true, currency: true, divisor: true, occurredAt: true, boundOrderId: true, boundLineId: true, componentKey: true, source: true, reference: true, replacementRevisionId: true, currentAllocation: true, replacementRevision: { select: { number: true, approval: { select: { status: true } }, replacement: { select: { currentRevision: true } } } }, allocations: { select: { number: true, createdAt: true, parts: { select: { category: true, amountMinor: true, lineId: true, componentKey: true, orderId: true } } }, orderBy: { number: "desc" } } }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] }) : [];
  const optionalForecasts = entries.length ? await tx.$queryRaw<{ id: string; optional: boolean | null }[]>(Prisma.sql`SELECT id,(source_snapshot->'required'='false'::jsonb) AS optional FROM transaction_entries WHERE workspace_id=${workspaceId} AND shop_id=${campaign.shopId} AND id IN (${Prisma.join(entries.map(entry => Prisma.sql`${entry.id}::uuid`))})`) : [];
  const projected = entries.map(entry => {
    const saved = { ...transactionEntryAsOf(entry, cutoff), description: `Recorded ${entry.category.replaceAll("_", " ")} financial source.`, sourceSnapshot: { required: optionalForecasts.find(row => row.id === entry.id)?.optional !== true } };
    return saved.replacementRevision ? { ...saved, replacementRevision: { ...saved.replacementRevision, replacement: { ...saved.replacementRevision.replacement, currentRevision: saved.replacementRevision.number } } } : saved;
  });
  let canOpenTransactions = false;
  try { await getTransactionAccess(tx, scope.actor, workspaceId, campaign.shopId, at); canOpenTransactions = true; } catch (error) { if (!(error instanceof WorkspaceAccessError) || ![403, 404].includes(error.status)) throw error; }
  const canOpenOrders = access.role === "owner", financialByOrder = new Map<string, { currency: string | null; complete: boolean; contributionMinor: number | null; missing: PaidCampaignReportAttribution["missing"] }>();
  const expectedLineCounts = new Map<string, number>();
  for (const receipt of authorisedReceipts) {
    // Project only immutable monetary receipt fields. Campaign finance grants
    // do not read buyer addresses, names, messages or personalisation payloads.
    const original = (await tx.$queryRaw<{ totals: unknown; expectedLines: number }[]>`SELECT original_snapshot->'totals' AS totals, CASE WHEN jsonb_typeof(original_snapshot->'transactions')='array' THEN jsonb_array_length(original_snapshot->'transactions') ELSE 0 END AS "expectedLines" FROM etsy_order_receipts WHERE id=${receipt.id}::uuid AND workspace_id=${workspaceId} AND shop_id=${campaign.shopId}`)[0];
    const totals = original?.totals as { grandTotal?: { currency?: string }; totalPrice?: { currency?: string }; subtotal?: { currency?: string } } | undefined;
    const price = receipt.transactions[0]?.price as { currency?: string } | undefined;
    const currency = totals?.grandTotal?.currency ?? totals?.totalPrice?.currency ?? totals?.subtotal?.currency ?? price?.currency ?? null;
    expectedLineCounts.set(receipt.orderId, original?.expectedLines ?? 0);
    const parts = transactionContributionParts(projected, receipt.orderId), issues: TransactionSourceIssue[] = [];
    for (const entry of projected) if (entry.boundOrderId === receipt.orderId && entry.category === "supplier_charge" && entry.currentAllocation === 0) issues.push({ code: "unallocated_supplier_charge", message: "A combined supplier charge still needs its reconciled production/postage allocation.", reference: entry.reference, orderId: receipt.orderId });
    const calculated = calculateTransactionContribution(parts, issues), matching = calculated.currencies.find(row => row.currency === content.currency && row.divisor === divisor);
    const missing: PaidCampaignReportAttribution["missing"] = (matching?.missing ?? []).map(row => ({ category: row.category, reason: row.reason, reference: row.reference }));
    for (const issue of issues) if (issue.blocking !== false) missing.push({ category: issue.code, reason: issue.message, reference: issue.reference });
    if (!parts.some(part => part.category === "gross" && part.status === "confirmed")) missing.push({ category: "gross", reason: "Confirmed original sale income is missing from the retained ledger by this cutoff.", reference: receipt.receiptId });
    if (!parts.some(part => part.category === "marketplace_fee" && part.status === "confirmed")) missing.push({ category: "marketplace_fee", reason: "Confirm the actual marketplace fee, including an evidenced zero. An absent fee is not zero.", reference: receipt.receiptId });
    for (const line of receipt.transactions.filter(line => !line.isDigital)) for (const category of ["supplier_production", "supplier_postage"]) if (!parts.some(part => part.status === "confirmed" && part.category === category && (part.lineId === null || part.lineId === line.id))) missing.push({ category, reason: `Confirm actual ${category.replaceAll("_", " ")} for the physical order line, including an evidenced zero.`, reference: line.id });
    if (!original?.expectedLines || receipt.transactions.length !== original.expectedLines) missing.push({ category: "purchased_lines", reason: "Not every original transaction line was retained by this source cutoff.", reference: receipt.receiptId });
    if (currency !== content.currency || parts.some(part => (part.status === "confirmed" || part.required !== false) && (part.currency !== content.currency || part.divisor !== divisor))) missing.push({ category: "currency", reason: "The receipt or its required charges use another currency or divisor. No conversion is inferred.", reference: receipt.receiptId });
    const complete = Boolean(calculated.complete && matching?.complete && missing.length === 0);
    financialByOrder.set(receipt.orderId, { currency, complete, contributionMinor: complete ? matching!.confirmedMinor : null, missing });
  }
  const allAttributions: PaidCampaignReportAttribution[] = [], countedOrders = new Set<string>();
  for (const attribution of campaign.attributions) {
    const receipt = attribution.orderId ? receipts.find(row => row.orderId === attribution.orderId) : receipts.find(row => row.receiptId === attribution.receiptReference);
    const row: PaidCampaignReportAttribution = { id: attribution.id, source: attribution.source, reference: attribution.reference, receiptReference: attribution.receiptReference, touchAt: attribution.touchAt.toISOString(), reportedAt: attribution.reportedAt.toISOString(), orderId: receipt?.orderId ?? null, lineId: attribution.lineId, purchaseAt: receipt?.purchaseAt.toISOString() ?? null, attributionWindowHours: content.attributionWindowHours, approvedRevision: null, status: "unmatched", included: false, reason: "No exact order in this shop was retained by the source cutoff. Match the original receipt reference; no similar-title match was inferred.", currency: null, contributionMinor: null, complete: false, missing: [], orderHref: receipt && canOpenOrders ? `/workspaces/${workspaceId}/orders/${receipt.orderId}` : null, transactionsHref: receipt && canOpenTransactions ? `/workspaces/${workspaceId}/orders/${receipt.orderId}/transactions` : null };
    if (!receipt) { allAttributions.push(row); continue; }
    const source = anchor(attribution, receipt);
    row.attributionWindowHours = source.content.attributionWindowHours; row.approvedRevision = source.approvedRevision;
    if (!source.selected) { row.status = "unavailable"; row.reason = "No exact purchased line anchors this evidence to the pinned promoted listing. Another shop purchase cannot be used to expose unrelated financial results."; row.orderId = null; row.purchaseAt = null; row.orderHref = null; row.transactionsHref = null; allAttributions.push(row); continue; }
    const window = paidAttributionWindow(attribution.touchAt, receipt.purchaseAt, source.content.attributionWindowHours);
    if (receipt.purchaseAt > attribution.reportedAt) { row.status = "outside_window"; row.reason = "The source reported this conversion before its actual purchase time. Reconcile the source timestamps before attribution."; allAttributions.push(row); continue; }
    if (!window.eligible || !source.content.startAt || !source.content.endAt || attribution.touchAt < new Date(source.content.startAt) || attribution.touchAt > new Date(source.content.endAt)) { row.status = "outside_window"; row.reason = !window.eligible ? window.reason : "The recorded touch is outside the approved campaign run period."; allAttributions.push(row); continue; }
    if (!source.verified) { row.status = "unavailable"; row.reason = "The original whole-order/line scope or exact promoted revision evidence is missing. Review this source before crediting contribution."; row.missing.push({ category: "attribution_evidence", reason: row.reason, reference: attribution.reference }); allAttributions.push(row); continue; }
    let financial = financialByOrder.get(receipt.orderId)!;
    if (attribution.lineId && receipt.transactions.length > 1) {
      const parts = transactionContributionParts(projected, receipt.orderId), selectedParts = parts.filter(part => part.lineId === attribution.lineId), shared = parts.filter(part => part.lineId === null), missing: PaidCampaignReportAttribution["missing"] = [];
      if (shared.some(part => part.status === "confirmed" && part.category !== "tax" || part.status === "estimate" && part.required !== false)) missing.push({ category: "shared_cost_allocation", reason: "This is a line-scoped attribution in a mixed order. Real allocations of shared income, discounts, postage and fees are required; the whole order contribution was not copied.", reference: attribution.reference });
      for (const category of ["gross", "marketplace_fee", ...(source.selected.isDigital ? [] : ["supplier_production", "supplier_postage"])]) if (!selectedParts.some(part => part.category === category && part.status === "confirmed")) missing.push({ category, reason: `Confirm the exact attributed line's actual ${category.replaceAll("_", " ")}; no shared amount is guessed.`, reference: attribution.lineId });
      if (expectedLineCounts.get(receipt.orderId) !== receipt.transactions.length) missing.push({ category: "purchased_lines", reason: "The complete original order was unavailable at this cutoff, so its shared allocation cannot be established.", reference: attribution.reference });
      const calculated = calculateTransactionContribution(selectedParts), value = calculated.currencies.find(item => item.currency === content.currency && item.divisor === divisor);
      for (const item of value?.missing ?? []) missing.push({ category: item.category, reason: item.reason, reference: item.reference });
      const complete = Boolean(calculated.complete && value?.complete && missing.length === 0 && selectedParts.every(part => part.currency === content.currency && part.divisor === divisor));
      financial = { currency: financial.currency, complete, contributionMinor: complete ? value!.confirmedMinor : null, missing };
    }
    Object.assign(row, financial);
    if (financial.currency !== content.currency) { row.status = "currency_mismatch"; row.reason = "This receipt uses a different currency from the approved campaign. It is shown separately and excluded."; allAttributions.push(row); continue; }
    if (countedOrders.has(receipt.orderId)) { row.status = "duplicate"; row.reason = "Another eligible source reference already attributes this order to this campaign. The order and its contribution are counted once."; allAttributions.push(row); continue; }
    countedOrders.add(receipt.orderId); row.included = true; row.status = financial.complete ? "included" : "uncosted"; row.reason = financial.complete ? window.reason : "This attributed order still has missing or unreconciled actual costs. Its contribution is excluded from the complete subtotal."; allAttributions.push(row);
  }
  const lifetimeIncluded = allAttributions.filter(row => row.included), lifetimeCosted = lifetimeIncluded.filter(row => row.complete), lifetimeComplete = lifetimeIncluded.length > 0 && lifetimeIncluded.every(row => row.complete) && !allAttributions.some(row => ["unmatched", "unavailable", "currency_mismatch"].includes(row.status));
  const lifetimeBefore = lifetimeCosted.length ? exactPaidSum(lifetimeCosted.map(row => row.contributionMinor!)) : null;
  const lifetimeAfter = lifetimeComplete && campaignSpend.complete && lifetimeBefore !== null && campaignSpend.amountMinor !== null ? exactPaidSum([lifetimeBefore, -campaignSpend.amountMinor]) : null;
  const attributions = allAttributions.map(row => row.included && row.purchaseAt && (row.purchaseAt < range.startAt || row.purchaseAt >= range.endAtExclusive) ? { ...row, status: "outside_period" as const, included: false, reason: "This attributed purchase is outside the selected reporting dates; it remains visible as source evidence." } : row);
  const included = attributions.filter(row => row.included), costed = included.filter(row => row.complete), known = exactPaidSum(costed.map(row => row.contributionMinor!));
  const contributionComplete = included.length > 0 && included.every(row => row.complete) && !attributions.some(row => ["unmatched", "unavailable", "currency_mismatch"].includes(row.status));
  const before = contributionComplete ? known : null, after = before !== null && periodSpend.complete && periodSpend.amountMinor !== null ? exactPaidSum([before, -periodSpend.amountMinor]) : null;
  const criteria = evaluatePaidCampaignThresholds({ content, spendMinor: campaignSpend.amountMinor, spendComplete: campaignSpend.complete, contributionAfterMinor: lifetimeAfter, contributionComplete: lifetimeComplete && campaignSpend.complete, attributedOrders: lifetimeIncluded.length, startedAt: campaign.launches[0]?.startedAt ?? null, at: cut });
  const breaches: PaidCampaignReportBreach[] = [];
  const eligibleAssignees = campaign.breaches.length ? await paidCampaignPeople(tx, workspaceId, campaign.id, at) : [];
  for (const breach of campaign.breaches) {
    const task = await tx.workspaceTask.findFirst({ where: { id: breach.taskId, workspaceId }, select: { status: true, assigneeId: true, assignee: { select: { name: true } } } });
    // Assignment is edited on the source task. Do not wait for a financial
    // re-evaluation to replace the breach's original assignment snapshot.
    const assigneeId = task ? task.assigneeId : breach.assigneeId;
    const eligible = eligibleAssignees.find(person => person.id === assigneeId);
    const historical = !task && assigneeId ? await tx.user.findUnique({ where: { id: assigneeId }, select: { name: true } }) : null;
    const name = task?.assignee?.name ?? historical?.name ?? "Historical assignee";
    const assigneeName = assigneeId === null ? "Unassigned" : eligible?.name ?? `${name} (${task?.status === "completed" || !task ? "historical assignee" : "needs reassignment"})`;
    breaches.push({ id: breach.id, kind: breach.kind, status: breach.status, occurrence: breach.occurrence, reason: breach.reason, nextAction: breach.nextAction, assigneeId, assigneeName, taskId: breach.taskId, taskHref: `/workspaces/${workspaceId}/work/${breach.taskId}`, taskStatus: task?.status ?? "Unavailable", openedAt: breach.openedAt.toISOString(), resolvedAt: breach.resolvedAt?.toISOString() ?? null });
  }
  const latestPause = campaign.pauses[0], latestLaunch = campaign.launches.at(-1), externallyPaused = Boolean(latestPause && (!latestLaunch || latestPause.pausedAt >= latestLaunch.startedAt));
  return { campaignId: campaign.id, revision: revision.number, currency: content.currency, divisor, attributionWindowHours: content.attributionWindowHours, range, cutoff, generatedAt: at.toISOString(), evaluationCurrent: cutoff === at.toISOString(), actualSpendMinor: periodSpend.amountMinor, spendComplete: periodSpend.complete, spendIssues: periodSpend.issues, spendRows: periodSpend.rows, attributedOrderCount: included.length, costedOrderCount: costed.length, uncostedOrderCount: included.length - costed.length, contributionBeforeAdvertisingMinor: before, contributionAfterAdvertisingMinor: after, knownCostedContributionMinor: known, complete: contributionComplete && periodSpend.complete, attributions, campaignActualSpendMinor: campaignSpend.amountMinor, campaignSpendComplete: campaignSpend.complete, campaignContributionAfterMinor: lifetimeAfter, campaignAttributedOrderCount: lifetimeIncluded.length, campaignContributionComplete: lifetimeComplete && campaignSpend.complete, criteria, breaches, externallyPaused, externalPause: externallyPaused && latestPause ? { source: latestPause.source, reference: latestPause.reference, pausedAt: latestPause.pausedAt.toISOString(), evidence: latestPause.evidence } : null, scopeNotes: ["Reporting dates use Europe/London. Only spend, attribution, receipts, ledger entries and allocations recorded by the inclusive source cutoff are included.", "Independent spend references are counted once. Cumulative source/series observations replace earlier totals; an exact opening snapshot is required for a shorter subperiod.", "Contribution reuses PP038 actual postings and allocations. Estimates, unallocated supplier charges and missing required costs never become zero or confirmed profit.", "Each attribution must anchor to the promoted listing pinned by its approved source revision. Explicit whole-order attribution can credit one complete order; line-scoped attribution in a mixed order needs actual shared-cost allocations. Orders are deduplicated within this campaign, without inferring causation or cross-campaign exclusivity.", "Campaign criteria use lifetime source evidence at this cutoff, independent of the selected reporting dates. Historical reads do not create or resolve work items.", "Review tasks and increase recommendations never pause an external campaign, purchase adverts or change its approved cap. Only recorded external pause evidence establishes a pause."] };
};
