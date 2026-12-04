import "server-only";
import { recordPilotOrigin } from "@/lib/pilot-runs/origin";
import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { transactionHash as hash, TransactionError, type TransactionEntryRecord, type TransactionOrderOption, type TransactionPartRecord } from "./policy";
import type { FinancialContributionPart, TransactionSourceInput } from "./source-policy";
import { isLedgerOnlyTransactionCategory } from "./source-policy";

export const transactionJson = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export const transactionEntryInclude = { replacementRevision: { include: { approval: true, replacement: { select: { currentRevision: true } } } }, shop: { select: { name: true } }, allocations: { include: { parts: { include: { order: { select: { etsyReceipt: { select: { receiptId: true } }, reference: true } }, line: { select: { sku: true } } }, orderBy: { id: "asc" as const } } }, orderBy: { number: "desc" as const } } } as const;
export type TransactionEntryRow = Prisma.TransactionEntryGetPayload<{ include: typeof transactionEntryInclude }>;
export async function transactionMutationSource(tx: Prisma.TransactionClient, workspaceId: string, actorId: string, at: Date) {
  await tx.$executeRaw`SELECT set_config('peppypress.transaction_workspace',${workspaceId},true),set_config('peppypress.transaction_actor',${actorId},true),set_config('peppypress.transaction_now',${at.toISOString()},true)`;
}
export async function transactionEvent(tx: Prisma.TransactionClient, input: { workspaceId: string; shopId: string; entryId?: string; event: string; actor: { id: string; name: string }; at: Date; data: unknown; requestKey?: string; fingerprint?: string }) {
  return tx.transactionEvent.create({ data: { workspaceId: input.workspaceId, shopId: input.shopId, entryId: input.entryId, event: input.event, actorId: input.actor.id, actorName: input.actor.name, createdAt: input.at, data: transactionJson(input.data), requestKey: input.requestKey, fingerprint: input.fingerprint } });
}
export async function transactionRetry(tx: Prisma.TransactionClient, workspaceId: string, requestKey: string, event: string, fingerprint: string) {
  const previous = await tx.transactionEvent.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
  if (!previous) return null;
  if (previous.event !== event || previous.fingerprint !== fingerprint) throw new TransactionError("requestKey", "This retry belongs to another exact financial record or allocation.", 409);
  return previous;
}
export function transactionComponent(category: string, lineId?: string | null, replacementId?: string) { return category === "reprint" && replacementId ? `reprint:${replacementId}` : `${category}:${lineId ?? "order"}`; }
async function ebayFinancialOrders(tx: Prisma.TransactionClient, workspaceId: string, shopIds: string[], orderId?: string) {
  const available = (await tx.$queryRaw<{ available: boolean }[]>`SELECT to_regclass('public.ebay_pilot_orders') IS NOT NULL AS available`)[0]?.available;
  if (!available || !shopIds.length) return [];
  return tx.$queryRaw<{ pilotOrderId: string; pilotId: string; orderId: string; externalOrderId: string; purchaseAt: Date }[]>(Prisma.sql`SELECT id::text AS "pilotOrderId",pilot_id::text AS "pilotId",order_id AS "orderId",external_order_id AS "externalOrderId",purchase_at AS "purchaseAt" FROM ebay_pilot_orders WHERE workspace_id=${workspaceId} AND shop_id IN (${Prisma.join(shopIds)}) ${orderId ? Prisma.sql`AND order_id=${orderId}` : Prisma.empty} ORDER BY created_at DESC,id DESC LIMIT ${orderId ? 1 : 100}`);
}
export async function validateTransactionTarget(tx: Prisma.TransactionClient, workspaceId: string, shopId: string, orderId: string, lineId?: string | null) {
  const order = await tx.order.findFirst({ where: { id: orderId, workspaceId, shopId }, select: { id: true, etsyReceipt: { select: { id: true, receiptId: true, purchaseAt: true } } } });
  if (!order) throw new TransactionError("orderId", "Choose an imported order from this exact shop and workspace.");
  if (!order.etsyReceipt) {
    if (lineId || !(await ebayFinancialOrders(tx, workspaceId, [shopId], orderId)).length) throw new TransactionError(lineId ? "lineId" : "orderId", lineId ? "eBay source line references remain in their own register. Allocate to the exact order; an Etsy transaction line cannot stand in for an eBay line." : "Choose an imported receipt or verified eBay pilot order from this exact shop and workspace.");
    return order;
  }
  if (lineId && !await tx.etsyOrderTransaction.findFirst({ where: { id: lineId, workspaceId, receiptId: order.etsyReceipt.id }, select: { id: true } })) throw new TransactionError("lineId", "Choose a purchased transaction line from this exact order.");
  return order;
}
export async function transactionOrders(tx: Prisma.TransactionClient, workspaceId: string, shopIds: string[], orderId?: string): Promise<TransactionOrderOption[]> {
  const ebay = await ebayFinancialOrders(tx, workspaceId, shopIds, orderId);
  const orders = await tx.order.findMany({ where: { workspaceId, shopId: { in: shopIds }, OR: [{ etsyReceipt: { isNot: null } }, { id: { in: ebay.map(row => row.orderId) } }], ...(orderId ? { id: orderId } : {}) }, include: { shop: { select: { name: true } }, etsyReceipt: { include: { transactions: { orderBy: { transactionId: "asc" } } } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], ...(orderId ? {} : { take: 100 }) });
  const result: TransactionOrderOption[] = [];
  for (const order of orders) {
    if (!order.etsyReceipt) { const source = ebay.find(row => row.orderId === order.id); if (source) result.push({ channel: "ebay", orderHref: `/workspaces/${workspaceId}/shops/${order.shopId}/connections/ebay-pilot#order-${source.pilotOrderId}`, id: order.id, shopId: order.shopId, shopName: order.shop.name, reference: order.reference, receiptId: null, purchaseAt: source.purchaseAt, lines: [], reprints: [] }); continue; }
    const revisions = await tx.customerReplacementRevision.findMany({ where: { workspaceId, approval: { status: "approved" }, replacement: { customerCase: { shopId: order.shopId, orderId: order.id } } }, select: { id: true, number: true, snapshot: true, replacement: { select: { caseId: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    result.push({ channel: "etsy", orderHref: `/workspaces/${workspaceId}/orders/${order.id}`, id: order.id, shopId: order.shopId, shopName: order.shop.name, reference: order.reference, receiptId: order.etsyReceipt!.receiptId, purchaseAt: order.etsyReceipt!.purchaseAt, lines: order.etsyReceipt!.transactions.map((line) => ({ id: line.id, sku: line.sku, title: line.title, quantity: Number((line.originalSnapshot as { quantity?: number }).quantity ?? line.quantity), isDigital: line.isDigital })), reprints: revisions.map((revision) => { const snapshot = revision.snapshot as { quantity: number; costMinor: number | null; currency: string | null; lineId: string }; return { revisionId: revision.id, number: revision.number, quantity: snapshot.quantity, costMinor: snapshot.costMinor, currency: snapshot.currency, lineId: snapshot.lineId, caseId: revision.replacement.caseId }; }) });
  }
  return result;
}
export function transactionPartRecord(part: TransactionEntryRow["allocations"][number]["parts"][number]): TransactionPartRecord { return { id: part.id, orderId: part.orderId, lineId: part.lineId, category: part.category, componentKey: part.componentKey, amountMinor: part.amountMinor, receiptId: part.order.etsyReceipt?.receiptId ?? part.order.reference, sku: part.line?.sku ?? null }; }
export function transactionEntryRecord(row: TransactionEntryRow): TransactionEntryRecord {
  const current = row.allocations.find((allocation) => allocation.number === row.currentAllocation);
  return { id: row.id, shopId: row.shopId, shopName: row.shop.name, source: row.source, reference: row.reference, category: row.category, status: row.status, amountMinor: row.amountMinor, currency: row.currency, divisor: row.divisor, occurredAt: row.occurredAt, createdAt: row.createdAt, description: row.description, evidence: row.evidence, componentKey: row.componentKey, sourceBound: row.sourceBound, boundOrderId: row.boundOrderId, boundLineId: row.boundLineId, replacementRevisionId: row.replacementRevisionId, currentAllocation: row.currentAllocation, unallocated: !isLedgerOnlyTransactionCategory(row.category) && row.currentAllocation === 0 && (!row.boundOrderId || row.category === "supplier_charge"), matchingIssue: typeof (row.sourceSnapshot as Record<string, unknown>).matchingIssue === "string" ? String((row.sourceSnapshot as Record<string, unknown>).matchingIssue) : null, sourceIdentifiers: ((row.sourceSnapshot as Record<string, unknown>).identifiers ?? {}) as Record<string, string>, parts: current?.parts.map(transactionPartRecord) ?? [], recordedByName: row.recordedByName, href: `/workspaces/${row.workspaceId}/transactions/${row.id}` };
}
/** Financial projection sufficient for contribution. Callers with a narrower
 * grant can omit private source payloads and approval snapshots entirely. */
export type TransactionContributionRow = {
  id: string; category: string; status: string; amountMinor: number | null; currency: string; divisor: number; occurredAt: Date;
  boundOrderId: string | null; boundLineId: string | null; componentKey: string; source: string; reference: string; description: string;
  sourceSnapshot: Prisma.JsonValue; replacementRevisionId: string | null; currentAllocation: number;
  allocations: { number: number; parts: { category: string; amountMinor: number; lineId: string | null; componentKey: string; orderId: string }[] }[];
  replacementRevision: { number: number; approval: { status: string } | null; replacement: { currentRevision: number } } | null;
};
export function transactionContributionParts(rows: TransactionContributionRow[], orderId: string): FinancialContributionPart[] {
  const parts: FinancialContributionPart[] = [];
  for (const row of rows) {
    if (isLedgerOnlyTransactionCategory(row.category)) continue;
    const current = row.allocations.find((allocation) => allocation.number === row.currentAllocation);
    const selected = current ? current.parts.filter((part) => part.orderId === orderId) : row.boundOrderId === orderId && row.category !== "supplier_charge" ? [{ category: row.category, amountMinor: row.amountMinor, lineId: row.boundLineId, componentKey: row.componentKey, orderId }] : [];
    for (const part of selected) parts.push({ entryId: row.id, category: part.category as FinancialContributionPart["category"], status: row.status as "estimate" | "confirmed", amountMinor: part.amountMinor, currency: row.currency, divisor: row.divisor, occurredAt: row.occurredAt, orderId, lineId: part.lineId, componentKey: part.componentKey, source: row.source, reference: row.reference, description: row.description, required: row.status === "estimate" && (row.sourceSnapshot as { required?: boolean }).required !== false, active: row.status !== "estimate" || !row.replacementRevisionId || Boolean(row.replacementRevision?.approval?.status === "approved" && row.replacementRevision.number === row.replacementRevision.replacement.currentRevision) });
  }
  return parts;
}
export async function transactionOrderEntryIds(tx: Prisma.TransactionClient, workspaceId: string, orderId: string) {
  const direct = await tx.transactionEntry.findMany({ where: { workspaceId, boundOrderId: orderId, currentAllocation: 0 }, select: { id: true } });
  const parts = await tx.transactionAllocationPart.findMany({ where: { workspaceId, orderId }, select: { allocation: { select: { number: true, entry: { select: { id: true, currentAllocation: true } } } } } });
  return [...new Set([...direct.map((row) => row.id), ...parts.filter((part) => part.allocation.number === part.allocation.entry.currentAllocation).map((part) => part.allocation.entry.id)])];
}
export async function writeTransactionEntry(tx: Prisma.TransactionClient, input: { workspaceId: string; shopId: string; actor: { id: string; name: string }; at: Date; entry: TransactionSourceInput; sourceBound: boolean }) {
  const entry = input.entry, reference = entry.reference.trim().normalize("NFC"), referenceKey = hash({ source: entry.source, reference }), supplied = entry.sourceSnapshot && typeof entry.sourceSnapshot === "object" && !Array.isArray(entry.sourceSnapshot) ? entry.sourceSnapshot : {}, data = { source: entry.source, reference, category: entry.category, status: entry.status, amountMinor: entry.amountMinor, currency: entry.currency, divisor: entry.divisor, occurredAt: new Date(entry.occurredAt).toISOString(), description: entry.description, evidence: entry.evidence, componentKey: entry.componentKey, boundOrderId: entry.orderId ?? null, boundLineId: entry.lineId ?? null, sourceBound: input.sourceBound, replacementRevisionId: entry.replacementRevisionId ?? null, sourceSnapshot: { ...supplied, ...(entry.status === "estimate" ? { required: entry.required !== false } : {}) } }, fingerprint = hash(data);
  if (entry.source === "supplier_statement") { const retained = await tx.transactionEntry.findFirst({ where: { workspaceId: input.workspaceId, source: entry.source, referenceKey }, select: { shopId: true } }); if (retained && retained.shopId !== input.shopId) throw new TransactionError("reference", "This supplier reference is already retained in the workspace. Ask the owner to reconcile the original charge rather than recording it again.", 409); }
  const previous = await tx.transactionEntry.findUnique({ where: { workspaceId_shopId_source_referenceKey: { workspaceId: input.workspaceId, shopId: input.shopId, source: entry.source, referenceKey } } });
  if (previous) { if (previous.fingerprint !== fingerprint) throw new TransactionError("reference", "This stable source reference already contains different financial facts. Keep the original and reconcile the discrepancy instead of importing it again.", 409); return { row: previous, created: false }; }
  if (entry.orderId) await validateTransactionTarget(tx, input.workspaceId, input.shopId, entry.orderId, entry.lineId);
  const row = await tx.transactionEntry.create({ data: { ...data, occurredAt: new Date(data.occurredAt), workspaceId: input.workspaceId, shopId: input.shopId, referenceKey, fingerprint, sourceSnapshot: transactionJson(data.sourceSnapshot), recordedById: input.actor.id, recordedByName: input.actor.name, createdAt: input.at } });
  if (entry.orderId && entry.amountMinor !== null && entry.category !== "supplier_charge") {
    const allocation = await tx.transactionAllocation.create({ data: { workspaceId: input.workspaceId, entryId: row.id, number: 1, reason: input.sourceBound ? "Matched through the retained source's exact shop, order and transaction identifiers." : "The authorised recorder explicitly selected this exact order and optional purchased line.", actorId: input.actor.id, actorName: input.actor.name, requestKey: randomUUID(), fingerprint: hash({ entryId: row.id, orderId: entry.orderId, lineId: entry.lineId ?? null, category: entry.category, amountMinor: entry.amountMinor }), createdAt: input.at } });
    await tx.transactionAllocationPart.create({ data: { workspaceId: input.workspaceId, allocationId: allocation.id, orderId: entry.orderId, lineId: entry.lineId ?? null, category: entry.category, amountMinor: entry.amountMinor, componentKey: entry.componentKey } });
    await tx.transactionEntry.update({ where: { id: row.id }, data: { currentAllocation: 1 } });
  }
  await transactionEvent(tx, { workspaceId: input.workspaceId, shopId: input.shopId, entryId: row.id, event: input.sourceBound ? "source_recorded" : "entry_recorded", actor: input.actor, at: input.at, data: { reference, category: entry.category, status: entry.status, amountMinor: entry.amountMinor, currency: entry.currency, occurredAt: data.occurredAt, fingerprint, moneyMoved: false } });
  await recordPilotOrigin(tx,{workspaceId:input.workspaceId,shopId:input.shopId,subjectKind:"transaction",subjectId:row.id,fingerprint:row.fingerprint,source:"local_ledger",externalReference:row.referenceKey,at:input.at});
  return { row, created: true };
}
