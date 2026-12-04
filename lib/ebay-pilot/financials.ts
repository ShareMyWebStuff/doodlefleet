import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { transactionMutationSource, writeTransactionEntry } from "@/lib/transactions/data";
import { WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { ebayJson } from "./data";
import { ingestEbayPilotReceiptInTransaction, normaliseEbayPilotReceipt, type EbayPilotAttemptRow } from "./orders";

/** The confirmed provider receipt is retained before this local projection.
 * Retrying projection cannot issue another remote operation or charge. eBay
 * line IDs stay in source metadata, never in an Etsy transaction foreign key. */
export async function reconcileEbayPilotFinancials(tx: Prisma.TransactionClient, access: WorkspaceAccess, pilot: { id: string; shopId: string }, attempt: EbayPilotAttemptRow, actor: WorkspaceActor & { name?: string }, at: Date) {
  if (attempt.workspaceId !== access.id || attempt.pilotId !== pilot.id || !attempt.result || !attempt.confirmedAt) throw new WorkspaceAccessError(409, "Reconcile a confirmed source outcome from this exact pilot.");
  const person = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { id: true, name: true } });
  const receipt = normaliseEbayPilotReceipt(attempt.result, attempt, at);
  await tx.$executeRaw`SELECT set_config('peppypress.ebay_attempt',${attempt.id},true),set_config('peppypress.ebay_actor',${actor.id},true),set_config('peppypress.ebay_workspace',${access.id},true),set_config('peppypress.ebay_now',${at.toISOString()},true)`;
  await ingestEbayPilotReceiptInTransaction(tx, attempt, receipt, actor, at);
  await transactionMutationSource(tx, access.id, actor.id, at);
  for (const fact of receipt.financial ?? []) {
    const order = fact.externalOrderId ? await tx.ebayPilotOrder.findFirst({ where: { workspaceId: access.id, pilotId: pilot.id, externalOrderId: fact.externalOrderId, origin: attempt.origin, sellerAccountId: receipt.accountId } }) : null;
    if (fact.externalLineId && (!order || !await tx.ebayPilotLine.findFirst({ where: { workspaceId: access.id, pilotOrderId: order.id, externalLineId: fact.externalLineId }, select: { id: true } }))) throw new WorkspaceAccessError(409, "The financial observation has no exact retained eBay order line. Reconcile its original reference.");
    const source = `${attempt.origin}:${fact.source}`, previous = await tx.ebayPilotFinancialLink.findUnique({ where: { pilotId_source_reference: { pilotId: pilot.id, source, reference: fact.reference } } });
    if (previous) {
      const retained = await tx.transactionEntry.findUniqueOrThrow({ where: { id: previous.transactionEntryId } }), metadata = retained.sourceSnapshot as { externalOrderId?: string | null; externalLineId?: string | null };
      if (retained.category !== fact.category || retained.amountMinor !== fact.amountMinor || retained.currency !== fact.currency || retained.occurredAt.toISOString() !== new Date(fact.occurredAt).toISOString() || retained.boundOrderId !== (order?.orderId ?? null) || (metadata.externalOrderId ?? null) !== (fact.externalOrderId ?? null) || (metadata.externalLineId ?? null) !== (fact.externalLineId ?? null)) throw new WorkspaceAccessError(409, "The original provider financial reference now contains different facts. Preserve its one retained effect and reconcile the discrepancy.");
      continue;
    }
    if (fact.category === "refund") {
      if (!order) throw new WorkspaceAccessError(409, "A buyer refund needs this operation's exact retained original sale.");
      const retained = await tx.transactionEntry.findMany({ where: { workspaceId: access.id, shopId: pilot.shopId, boundOrderId: order.orderId, source: "ebay_pilot", status: "confirmed", currency: fact.currency, category: { in: ["gross", "buyer_postage", "tax", "discount", "refund"] } }, select: { category: true, amountMinor: true } });
      const balance = retained.reduce((sum, value) => sum + (["discount", "refund"].includes(value.category) ? -1 : 1) * (value.amountMinor ?? 0), 0);
      if (!retained.some(value => value.category === "gross") || fact.amountMinor > balance) throw new WorkspaceAccessError(409, "The recorded refund exceeds the remaining confirmed original sale balance or its income is missing. Reconcile the source without issuing another refund.");
    }
    const { row } = await writeTransactionEntry(tx, { workspaceId: access.id, shopId: pilot.shopId, actor: person, at, sourceBound: Boolean(order && fact.category !== "supplier_charge"), entry: {
      source: "ebay_pilot", reference: `ep:${pilot.id}:${source}:${fact.reference}`, category: fact.category, status: "confirmed", amountMinor: fact.amountMinor, currency: fact.currency, divisor: 100, occurredAt: new Date(fact.occurredAt), description: `Confirmed eBay pilot ${fact.category.replaceAll("_", " ")} (${attempt.origin}).`, evidence: `Retained provider observation ${fact.source}/${fact.reference}; operation ${attempt.reference}.`, ...(order ? { orderId: order.orderId } : {}), componentKey: `ebay:${fact.externalLineId ?? "order"}:${fact.category}`, sourceSnapshot: ebayJson({ pilotId: pilot.id, attemptId: attempt.id, providerSource: fact.source, providerReference: fact.reference, origin: attempt.origin, externalOrderId: fact.externalOrderId ?? null, externalLineId: fact.externalLineId ?? null })
    } });
    await tx.ebayPilotFinancialLink.create({ data: { workspaceId: access.id, pilotId: pilot.id, pilotOrderId: order?.id, attemptId: attempt.id, transactionEntryId: row.id, source, reference: fact.reference, externalLineId: fact.externalLineId, origin: attempt.origin, createdAt: at } });
  }
  await tx.ebayPilotAttempt.update({ where: { id: attempt.id }, data: { failureCode: null, nextAction: null, updatedAt: at } });
  return { id: attempt.id, financialRecords: receipt.financial?.length ?? 0 };
}
