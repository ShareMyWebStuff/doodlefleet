import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { EtsyReceipt, EtsyReceiptRefund } from "@/lib/etsy/receipt-provider";
import type { WorkspaceAccess } from "@/lib/workspaces/access";
import { OrderRefundError, refundBalance, refundHash, refundMoneyMinor, refundObservation, type RefundSnapshot } from "./policy";

export const refundJson = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export const refundRevisionInclude = { approval: true, execution: true } as const;
export const refundInclude = { revisions: { include: refundRevisionInclude, orderBy: { number: "desc" as const } } } as const;
export type RefundRow = Prisma.OrderRefundGetPayload<{ include: typeof refundInclude }>;
export type RefundRevisionRow = Prisma.OrderRefundRevisionGetPayload<{ include: typeof refundRevisionInclude }>;

export async function orderRefundMutationSource(tx: Prisma.TransactionClient, wid: string, actorId: string, at: Date) {
  await tx.$executeRaw`SELECT set_config('peppypress.order_refund_workspace',${wid},true), set_config('peppypress.order_refund_actor',${actorId},true), set_config('peppypress.order_refund_now',${at.toISOString()},true)`;
}
export async function orderRefundEvent(tx: Prisma.TransactionClient, input: { workspaceId: string; orderId: string; refundId?: string; event: string; actorId: string; actorName: string; requestKey: string; fingerprint: string; data: unknown; at: Date }) {
  return tx.orderRefundEvent.create({ data: { workspaceId: input.workspaceId, orderId: input.orderId, refundId: input.refundId ?? null, event: input.event, actorId: input.actorId, actorName: input.actorName, requestKey: input.requestKey, fingerprint: input.fingerprint, data: refundJson(input.data), createdAt: input.at } });
}
export async function refundRetry(tx: Prisma.TransactionClient, wid: string, orderId: string, requestKey: string, event: string, fingerprint: string) {
  const previous = await tx.orderRefundEvent.findUnique({ where: { workspaceId_requestKey: { workspaceId: wid, requestKey } } });
  if (!previous) return false;
  if (previous.orderId !== orderId || previous.event !== event || previous.fingerprint !== fingerprint) throw new OrderRefundError("requestKey", "This refund retry belongs to another exact request.", 409);
  return true;
}
async function latestReconciliation(tx: Prisma.TransactionClient, wid: string, orderId: string, observationId: string) {
  const audit = await tx.orderRefundEvent.findFirst({ where: { workspaceId: wid, orderId, event: "receipt_reconciled", data: { path: ["observationId"], equals: observationId } }, orderBy: { sequence: "desc" }, select: { requestKey: true } });
  return audit?.requestKey ? tx.orderRefundReconciliation.findUnique({ where: { workspaceId_requestKey: { workspaceId: wid, requestKey: audit.requestKey } } }) : null;
}

/** Called only from the existing authorised receipt ingestion transaction, using its retained canonical receipt. */
export async function reconcileOrderRefundReceipt(tx: Prisma.TransactionClient, input: { workspaceId: string; orderId: string; shopId: string; sourceUpdatedAt: Date; refunds: EtsyReceiptRefund[]; totals: EtsyReceipt["totals"] }, at: Date) {
  let issue: string | null = null, currency: string | null = null, divisor: number | null = null, totalMinor: number | null = null;
  const entries = [...input.refunds].sort((a, b) => refundHash(a).localeCompare(refundHash(b)));
  try {
    const money = refundMoneyMinor(input.totals.grandTotal); currency = money.currency; divisor = money.divisor;
    totalMinor = refundObservation(input.refunds, currency, divisor).totalMinor;
  } catch (error) { issue = error instanceof OrderRefundError ? error.message : "External refund values need manual reconciliation."; }
  const sourceFingerprint = refundHash({ currency, divisor, entries });
  const previous = await tx.orderRefundObservation.findUnique({ where: { orderId_sourceFingerprint: { orderId: input.orderId, sourceFingerprint } } });
  if (previous) return previous;
  return tx.orderRefundObservation.create({ data: { workspaceId: input.workspaceId, orderId: input.orderId, shopId: input.shopId, sourceUpdatedAt: input.sourceUpdatedAt, sourceFingerprint, refunds: refundJson(entries), totalMinor, currency, divisor, issue, createdAt: at } });
}

export async function getOrderRefundSummary(tx: Prisma.TransactionClient, wid: string, orderId: string, excludeRevisionId?: string) {
  const receipt = await tx.etsyOrderReceipt.findFirst({ where: { workspaceId: wid, orderId } });
  if (!receipt) throw new OrderRefundError("orderId", "This order has no retained original Etsy payment receipt.", 409);
  const refunds = await tx.orderRefund.findMany({ where: { workspaceId: wid, orderId }, include: refundInclude, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const observations = await tx.orderRefundObservation.findMany({ where: { workspaceId: wid, orderId }, orderBy: [{ sourceUpdatedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }] });
  const executions = await tx.orderRefundExecution.findMany({ where: { workspaceId: wid, orderId }, orderBy: [{ recordedAt: "asc" }, { id: "asc" }] });
  let paidMinor: number | null = null, currency: string | null = null, divisor: number | null = null;
  const issues: string[] = [];
  try { const money = refundMoneyMinor((receipt.originalSnapshot as unknown as EtsyReceipt).totals.grandTotal); paidMinor = money.amountMinor; currency = money.currency; divisor = money.divisor; if (!receipt.isPaid && !["cancelled", "refunded", "partially_refunded"].includes(receipt.status)) issues.push("The retained receipt does not confirm a buyer payment."); const current = refundMoneyMinor((receipt.totals as EtsyReceipt["totals"]).grandTotal, currency, divisor); if (current.amountMinor !== paidMinor) issues.push("The current receipt total differs from the original paid amount. Reconcile the payment before authorising another refund."); } catch (error) { issues.push(error instanceof Error ? error.message : "The original paid amount needs reconciliation."); }
  const revisions = refunds.flatMap((refund) => refund.revisions), confirmed = executions.filter((item) => item.status === "confirmed"), reservations: number[] = [];
  for (const refund of refunds) {
    const current = refund.revisions.find((item) => item.number === refund.currentRevision); if (!current || current.id === excludeRevisionId) continue;
    if (current.execution?.status === "uncertain" || !current.execution && current.approval && ["pending", "approved"].includes(current.approval.status)) reservations.push(current.amountMinor);
  }
  for (const revision of revisions) { const snapshot = revision.snapshot as unknown as RefundSnapshot; if (paidMinor !== snapshot.paidMinor || currency !== snapshot.currency || divisor !== snapshot.divisor) issues.push("A retained refund revision has a different original payment basis. The owner must reconcile it."); }
  // Use the external high-water total. A later empty/older receipt cannot erase a refund.
  let retainedExternalMinor = 0;
  try { if (currency && divisor) retainedExternalMinor = refundObservation(receipt.refunds as unknown as EtsyReceiptRefund[], currency, divisor).totalMinor; } catch (error) { issues.push(error instanceof Error ? error.message : "The retained external refund evidence needs reconciliation."); }
  const observedMinor = Math.max(retainedExternalMinor, 0, ...observations.map((item) => item.totalMinor ?? 0));
  const highest = observations.find((item) => item.totalMinor === observedMinor), latest = observations[0];
  if (retainedExternalMinor && !highest) issues.push("Refresh this receipt through the verified Etsy connection to retain its existing external refund evidence before reconciling it.");
  if (latest?.issue) issues.push(latest.issue);
  const reconciliation = highest ? await latestReconciliation(tx, wid, orderId, highest.id) : null;
  const allocations = reconciliation?.allocations as { executionId: string; amountMinor: number }[] | undefined;
  const matchedMinor = (allocations ?? []).reduce((sum, part) => { const execution = confirmed.find((item) => item.id === part.executionId); return execution && execution.currency === currency && execution.divisor === divisor && execution.amountMinor >= part.amountMinor ? sum + part.amountMinor : sum; }, 0);
  const balance = refundBalance({ paidMinor, currency, divisor, confirmed: confirmed.map((item) => item.amountMinor), reservations, observedMinor, matchedMinor, issues: [...new Set(issues)] });
  return { receipt, refunds, observations, executions, balance };
}

export function refundRevisionRecord(row: RefundRevisionRow) {
  const execution = row.execution;
  return { id: row.id, number: row.number, snapshot: row.snapshot as unknown as RefundSnapshot, snapshotHash: row.snapshotHash, createdAt: row.createdAt, creatorName: row.creatorName, approval: row.approval ? { id: row.approval.id, status: row.approval.status, approverId: row.approval.approverId, approverName: row.approval.approverName, decisionAt: row.approval.decisionAt, decisionActorName: row.approval.decisionActorName, decisionReason: row.approval.decisionReason } : null, execution: execution ? { id: execution.id, channel: execution.channel, externalReference: execution.externalReference, status: execution.status, amountMinor: execution.amountMinor, currency: execution.currency, completedAt: execution.completedAt, evidence: execution.externalEvidence as unknown as { note: string }, recordedByName: execution.recordedByName, recordedAt: execution.recordedAt } : null };
}
export async function refundDetail(tx: Prisma.TransactionClient, wid: string, orderId: string, access: WorkspaceAccess) {
  const state = await getOrderRefundSummary(tx, wid, orderId), order = await tx.order.findFirstOrThrow({ where: { id: orderId, workspaceId: wid }, include: { shop: { select: { name: true } } } });
  const observations = [];
  for (const item of state.observations) {
    const reconciliation = await latestReconciliation(tx, wid, orderId, item.id);
    observations.push({ id: item.id, sourceUpdatedAt: item.sourceUpdatedAt, totalMinor: item.totalMinor, currency: item.currency, divisor: item.divisor, issue: item.issue, refunds: item.refunds, reconciliation: reconciliation ? { allocations: reconciliation.allocations, reason: reconciliation.reason, actorName: reconciliation.actorName, createdAt: reconciliation.createdAt } : null });
  }
  const history = await tx.orderRefundEvent.findMany({ where: { workspaceId: wid, orderId }, select: { id: true, refundId: true, event: true, actorName: true, data: true, createdAt: true }, orderBy: [{ sequence: "asc" }, { id: "asc" }] });
  return { access, order: { id: order.id, reference: order.reference, shopId: order.shopId, shopName: order.shop.name, receiptId: state.receipt.receiptId, externalShopId: state.receipt.externalShopId }, balance: state.balance, refunds: state.refunds.map((row) => ({ id: row.id, currentRevision: row.currentRevision, caseId: row.caseId, revisions: row.revisions.map(refundRevisionRecord) })), observations, history, canExecute: access.role === "owner" };
}
