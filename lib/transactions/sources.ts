import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { EtsyReceipt, EtsyReceiptMoney, EtsyReceiptTransaction } from "@/lib/etsy/receipt-provider";
import { calculateBasket, type PricingInputs } from "@/lib/pricing/calculations";
import { pricingHash, type PricingSnapshot } from "@/lib/pricing/policy";
import { getOrderRefundSummary } from "@/lib/order-refunds/data";
import { refundDivisor, refundMoneyMinor } from "@/lib/order-refunds/policy";
import type { TransactionCategory, TransactionSourceInput, TransactionSourceIssue } from "./source-policy";

export const TRANSACTION_SOURCE_REFERENCES = [
  "https://developers.etsy.com/documentation/reference/#operation/getShopReceipt",
  "https://www.etsy.com/openapi/generated/oas/3.0.0.json",
  "https://developers.etsy.com/documentation/tutorials/payments/",
  "https://printshrimp.com/blogs/ai-agents/api-reference",
] as const;
export const TRANSACTION_SOURCE_VERSION = "pp038-original-receipt-exact-units-v1";
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
function exactMultiply(value: number | null, quantity: number) { if (value === null) return null; const result = BigInt(value) * BigInt(quantity); if (result > 2_000_000_000n) return null; return Number(result); }
function object(value: Prisma.JsonValue): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }

/** Materializes no new provider operations. Each returned fact is already
 * retained by a verified PP031/PP037 path or is explicitly only a forecast. */
export async function collectTransactionSources(tx: Prisma.TransactionClient, workspaceId: string, shopId: string, orderId?: string, at = new Date()): Promise<{ entries: TransactionSourceInput[]; issues: TransactionSourceIssue[] }> {
  const entries: TransactionSourceInput[] = [], issues: TransactionSourceIssue[] = [];
  const receipts = await tx.etsyOrderReceipt.findMany({ where: { workspaceId, shopId, ...(orderId ? { orderId } : {}) }, include: { transactions: { orderBy: [{ transactionId: "asc" }, { id: "asc" }] } }, orderBy: [{ purchaseAt: "asc" }, { id: "asc" }] });
  const captured = await tx.transactionEntry.findMany({ where: { workspaceId, shopId, source: "pricing_estimate", ...(orderId ? { boundOrderId: orderId } : {}) }, select: { componentKey: true, boundOrderId: true, boundLineId: true, sourceSnapshot: true } });
  for (const receipt of receipts) {
    const original = receipt.originalSnapshot as unknown as EtsyReceipt, originalReference = `${receipt.externalShopId}/${receipt.receiptId}`, orderHref = `/workspaces/${workspaceId}/orders/${receipt.orderId}`, financeHref = `/workspaces/${workspaceId}/transactions?shopId=${encodeURIComponent(shopId)}&orderId=${encodeURIComponent(receipt.orderId)}`;
    const issue = (code: string, message: string, reference = originalReference, lineId?: string, blocking = true) => issues.push({ code, message, reference, orderId: receipt.orderId, ...(lineId ? { lineId } : {}), href: code.startsWith("refund") ? orderHref + "/refunds" : financeHref, blocking });
    let currency: string, divisor: number;
    try { const basis = original.totals.grandTotal ?? original.transactions.find((line) => line.price)?.price; if (!basis) throw new Error(); currency = basis.currency; divisor = refundDivisor(currency); }
    catch { issue("receipt_currency", "Reconcile the original receipt's currency and exact payment amounts before calculating contribution."); continue; }
    const read = (value: EtsyReceiptMoney | null | undefined, field: string, reference = originalReference, lineId?: string) => {
      if (value === null || value === undefined) return null;
      try { return refundMoneyMinor(value, currency, divisor).amountMinor; }
      catch { issue("receipt_money", `The retained ${field} cannot be represented exactly in ${currency}. Check the original amount, divisor and currency.`, reference, lineId); return null; }
    };
    const historicallyPaid = original.isPaid || receipt.isPaid || receipt.transactions.some((line) => line.paidAt !== null), receiptSource = historicallyPaid ? "etsy_receipt" : "expectation";
    if (!historicallyPaid) issue("receipt_unpaid", "This retained receipt does not confirm that the buyer paid. Its proposed sale amounts remain estimates rather than confirmed income.");
    const row = (input: { source: string; reference: string; category: TransactionCategory; amountMinor: number | null; lineId?: string; componentKey?: string; description: string; required?: boolean; sourceSnapshot?: unknown; status?: "estimate" | "confirmed"; occurredAt?: Date; replacementRevisionId?: string; evidence?: string }) => {
      entries.push({ source: input.source, reference: input.reference, category: input.category, status: input.status ?? (input.amountMinor === null || input.source === "expectation" ? "estimate" : "confirmed"), amountMinor: input.amountMinor, currency, divisor, occurredAt: input.occurredAt ?? receipt.purchaseAt, orderId: receipt.orderId, ...(input.lineId ? { lineId: input.lineId } : {}), componentKey: input.componentKey ?? `${input.category}:${input.lineId ?? "order"}`, description: input.description, evidence: input.evidence ?? "Already retained source record; no new provider request or financial action was made.", lockedOrder: true, ...(input.replacementRevisionId ? { replacementRevisionId: input.replacementRevisionId } : {}), required: input.required ?? true, sourceSnapshot: json({ sourceVersion: TRANSACTION_SOURCE_VERSION, required: input.required ?? true, ...(input.sourceSnapshot && typeof input.sourceSnapshot === "object" ? input.sourceSnapshot : {}) }) });
    };
    const paidAt = original.transactions.map((line) => line.paidTimestamp).filter((value): value is number => typeof value === "number"), occurredAt = paidAt.length ? new Date(Math.min(...paidAt) * 1000) : receipt.purchaseAt;
    const grossValues: number[] = [], purchaseLines: { id: string; transactionId: string; sku: string; quantity: number; isDigital: boolean; pricing: PricingSnapshot | null; versionId: string | null; versionNumber: number | null; effectiveAt: Date | null }[] = [];
    for (const line of receipt.transactions) {
      const purchased = line.originalSnapshot as unknown as EtsyReceiptTransaction, quantity = purchased.quantity;
      if (!Number.isSafeInteger(quantity) || quantity < 1) { issue("receipt_quantity", "The original purchased quantity is missing. Reconcile the retained Etsy transaction instead of using a later cancellation quantity.", line.transactionId, line.id); continue; }
      const unit = read(purchased.price, "transaction unit price", line.transactionId, line.id), amount = exactMultiply(unit, quantity);
      if (unit !== null && amount === null) issue("receipt_range", "The gross sale is outside the supported exact monetary range. Review the original transaction.", line.transactionId, line.id);
      if (amount !== null) grossValues.push(amount);
      row({ source: receiptSource, reference: `${originalReference}/${line.transactionId}/gross`, category: "gross", amountMinor: amount, lineId: line.id, description: `Gross item sales for Etsy transaction ${line.transactionId}`, occurredAt: purchased.paidTimestamp ? new Date(purchased.paidTimestamp * 1000) : line.purchaseAt, sourceSnapshot: { externalShopId: receipt.externalShopId, receiptId: receipt.receiptId, transactionId: line.transactionId, unitPrice: purchased.price, quantity, suppliedTotalPrice: original.totals.totalPrice } });
      const previous = captured.find((item) => item.boundOrderId === receipt.orderId && item.boundLineId === line.id && object(item.sourceSnapshot).pricingSnapshot);
      let pricing: PricingSnapshot | null = null, versionId: string | null = null, versionNumber: number | null = null, effectiveAt: Date | null = null;
      if (previous) { const saved = object(previous.sourceSnapshot); pricing = saved.pricingSnapshot as PricingSnapshot; versionId = typeof saved.pricingVersionId === "string" ? saved.pricingVersionId : null; versionNumber = typeof saved.pricingVersion === "number" ? saved.pricingVersion : null; effectiveAt = typeof saved.effectiveAt === "string" ? new Date(saved.effectiveAt) : null; }
      else if (line.variantId && (original.countryIso ?? receipt.countryIso)) {
        const version = await tx.pricingVersion.findFirst({ where: { workspaceId, effectiveAt: { lte: receipt.purchaseAt }, profile: { variantId: line.variantId, market: (original.countryIso ?? receipt.countryIso)! } }, orderBy: [{ effectiveAt: "desc" }, { id: "desc" }] });
        if (version) {
          const snapshot = version.snapshot as unknown as PricingSnapshot;
          if (pricingHash(snapshot) !== version.snapshotHash || snapshot.inputs.currency !== currency) issue("pricing_source", "The purchase-time pricing snapshot failed its integrity or currency check. Retain its history and resolve the exact source.", version.id, line.id);
          else { pricing = snapshot; versionId = version.id; versionNumber = version.number; effectiveAt = version.effectiveAt; }
        }
      }
      purchaseLines.push({ id: line.id, transactionId: line.transactionId, sku: purchased.sku ?? line.sku ?? line.transactionId, quantity, isDigital: purchased.isDigital ?? line.isDigital, pricing, versionId, versionNumber, effectiveAt });
    }
    const gross = grossValues.length === receipt.transactions.length ? grossValues.reduce((total, value) => total + value, 0) : null, discount = read(original.totals.discount, "receipt discount"), postage = read(original.totals.shipping, "buyer-paid postage"), salesTax = read(original.totals.tax, "sales tax"), vat = read(original.totals.vat, "VAT"), wrap = read(original.totals.giftWrap, "gift wrap"), suppliedGross = read(original.totals.totalPrice, "total_price"), subtotal = read(original.totals.subtotal, "subtotal"), paid = read(original.totals.grandTotal, "grand total");
    row({ source: receiptSource, reference: originalReference + "/discount", category: "discount", amountMinor: discount, description: "Receipt coupon discount, separately deducted from gross item sales", occurredAt, sourceSnapshot: { amount: original.totals.discount, subtotal: original.totals.subtotal, totalPrice: original.totals.totalPrice } });
    row({ source: receiptSource, reference: originalReference + "/buyer-postage", category: "buyer_postage", amountMinor: postage, description: "Postage charged to the buyer, separate from supplier postage", occurredAt, sourceSnapshot: { amount: original.totals.shipping } });
    if (wrap !== null) row({ source: receiptSource, reference: originalReference + "/gift-wrap", category: "other_income", amountMinor: wrap, required: false, description: "Buyer-paid gift wrap", occurredAt, sourceSnapshot: { amount: original.totals.giftWrap } });
    if (gross !== null && suppliedGross !== null && gross !== suppliedGross) issue("receipt_gross_mismatch", "Original transaction price × purchased quantity differs from Etsy total_price. Resolve the source discrepancy before treating this contribution as complete.");
    if (gross !== null && discount !== null && subtotal !== null && gross - discount !== subtotal) issue("receipt_discount_mismatch", "The original gross less the separately recorded discount does not equal subtotal. Review the coupon breakdown rather than deducting it twice.");
    if (gross !== null && discount !== null && postage !== null && paid !== null) {
      const residual = paid - (gross - discount + postage + (wrap ?? 0)), possibleTax = [salesTax, vat, salesTax !== null && vat !== null && (salesTax === 0 || vat === 0) ? salesTax + vat : null].filter((amount): amount is number => amount !== null);
      if (residual < 0 || !possibleTax.includes(residual) && !(residual === 0 && salesTax === null && vat === null)) issue("receipt_total_mismatch", "The retained receipt does not reconcile gross, discount, postage, gift wrap and an unambiguous tax amount to the paid total. Check the exact source; no balancing amount was invented.");
      if (possibleTax.includes(residual)) row({ source: receiptSource, reference: originalReference + "/tax", category: "tax", amountMinor: residual, required: false, description: "Tax collected on the receipt; shown as pass-through, excluded from contribution", occurredAt, sourceSnapshot: { suppliedSalesTax: original.totals.tax, suppliedVat: original.totals.vat, reconciledTaxMinor: residual, calculation: "Paid total less net items, buyer postage and gift wrap. Must match an individually supplied tax amount; tax and VAT are never blindly added." } });
    }
    if (salesTax !== null && vat !== null && salesTax > 0 && vat > 0) issue("receipt_tax_overlap", "Both sales-tax and VAT amounts are supplied. Review their relationship before treating the receipt as fully reconciled; they are not added together or counted as earnings.");
    let feeCalculations: ReturnType<typeof calculateBasket> | null = null;
    if (purchaseLines.length && purchaseLines.every((line) => line.pricing) && postage !== null) {
      try { feeCalculations = calculateBasket({ currency: currency as PricingInputs["currency"], buyerDeliveryMinor: postage, paymentFixedMinor: 0, lines: purchaseLines.map((line) => ({ id: line.id, sku: line.sku, type: line.isDigital ? "digital" : "physical", quantity: line.quantity, pricing: line.pricing!.inputs })) }); }
      catch { issue("pricing_calculation", "The exact purchase-time fee assumptions could not be calculated. Record confirmed charges, or correct the pricing source without substituting estimates for facts."); }
    }
    const estimate = (category: TransactionCategory, lineId: string | undefined, amountMinor: number | null, componentKey: string, sourceSnapshot: unknown, description: string, required = true) => {
      if (captured.some((entry) => entry.boundOrderId === receipt.orderId && entry.componentKey === componentKey)) return;
      const data = sourceSnapshot && typeof sourceSnapshot === "object" ? sourceSnapshot as Record<string, unknown> : {}, saved = data.pricingSnapshot as PricingSnapshot | null | undefined, quantity = typeof data.purchasedQuantity === "number" ? data.purchasedQuantity : null;
      const provenance = saved ? `PP023 approved price version ${String(data.pricingVersion)} (${String(data.pricingVersionId)}), effective ${String(data.effectiveAt)}. Profile ${saved.profileId}. Purchased quantity ${quantity ?? "not supplied"}. Source: ${String(data.sourceReference ?? saved.source.reference ?? saved.assumptionReference ?? "Recorded supplier-price assumptions")}.` : `No exact approved per-line pricing source is available for this component. ${typeof data.basis === "string" ? data.basis : "Confirm the charge from its actual source."}`;
      const basis = typeof data.basis === "string" ? data.basis : category === "supplier_production" ? "Production assumption multiplied by the immutable purchased quantity." : category === "marketplace_fee" ? "Percentage and listing-fee assumptions; fixed order payment fee is captured once as a separate forecast." : "The exact retained PP023 monetary assumption and purchased quantity are preserved.";
      row({ source: amountMinor === null ? "expectation" : "pricing_estimate", reference: `${originalReference}/estimate/${componentKey}`, category, amountMinor, lineId, componentKey, description, required, status: "estimate", sourceSnapshot, evidence: `${provenance} ${basis} This is an estimate, not a provider charge or payment.`.slice(0, 4000) });
    };
    for (const line of purchaseLines) {
      const snapshot = { pricingVersionId: line.versionId, pricingVersion: line.versionNumber, effectiveAt: line.effectiveAt?.toISOString() ?? null, pricingSnapshot: line.pricing, transactionId: line.transactionId, purchasedQuantity: line.quantity, sourceReference: line.pricing?.assumptionReference ?? line.pricing?.source.reference ?? null }, price = line.pricing?.inputs;
      if (!line.isDigital) {
        estimate("supplier_production", line.id, exactMultiply(price?.productionCostMinor ?? null, line.quantity), `supplier_production:${line.id}`, snapshot, "Purchase-time production estimate; actual supplier charge still required");
        estimate("supplier_postage", line.id, exactMultiply(price?.shippingCostMinor ?? null, line.quantity), `supplier_postage:${line.id}`, { ...snapshot, basis: "The persisted PP023 version declares a per-unit shipping assumption. No unstored shared basket group is inferred." }, "Purchase-time supplier-postage estimate (per unit unless explicitly recorded otherwise)");
      }
      estimate("marketplace_fee", line.id, feeCalculations?.lines.find((value) => value.id === line.id)?.feesMinor ?? null, `marketplace_fee:${line.id}`, { ...snapshot, fixedOrderFeeIncluded: false }, "Purchase-time marketplace-fee estimate excluding the separately captured fixed order fee");
      if (price?.otherCostMinor) estimate("other_cost", line.id, exactMultiply(price.otherCostMinor, line.quantity), `other_cost:${line.id}`, snapshot, "Other purchase-time cost assumption; an actual charge is still required");
    }
    const fixed = purchaseLines.map((line) => line.pricing?.inputs.paymentFixedMinor ?? null), knownFixed = fixed.length && fixed.every((amount) => amount !== null) && new Set(fixed).size === 1 ? fixed[0] : null;
    estimate("marketplace_fee", undefined, knownFixed, "marketplace_fee:fixed_order", { basis: "One fixed order payment-fee assumption; never multiplied by line count or quantity.", pricingVersionIds: purchaseLines.map((line) => line.versionId) }, "Fixed order payment-fee estimate, counted once");
    const refundState = await getOrderRefundSummary(tx, workspaceId, receipt.orderId);
    for (const execution of refundState.executions) {
      if (execution.status !== "confirmed") { if (execution.status === "uncertain") issue("refund_uncertain", "The original external refund outcome is uncertain. Reconcile that exact reference before treating contribution as complete; no confirmed refund expense has been invented.", execution.externalReference); continue; }
      if (!execution.completedAt) { issue("refund_date", "A confirmed refund lacks its actual completion date. Resolve the retained refund record.", execution.externalReference); continue; }
      const revision = refundState.refunds.flatMap((refund) => refund.revisions).find((value) => value.id === execution.revisionId), saved = revision?.snapshot as { lines?: { lineId: string }[] } | undefined, lineId = saved?.lines?.length === 1 ? saved.lines[0].lineId : undefined;
      entries.push({ source: execution.channel === "etsy_manual" ? "etsy_refund" : "manual_refund", reference: execution.externalReference, category: "refund", status: "confirmed", amountMinor: execution.amountMinor, currency: execution.currency, divisor: execution.divisor, occurredAt: execution.completedAt, orderId: receipt.orderId, ...(lineId ? { lineId } : {}), componentKey: `refund:${execution.id}`, description: "Confirmed buyer refund against its exact external channel reference", evidence: "Confirmed PP037 external refund evidence. Approval or a supplier stop alone is not an actual refund.", lockedOrder: true, sourceSnapshot: json({ executionId: execution.id, revisionId: execution.revisionId, channel: execution.channel, externalReference: execution.externalReference, recordedAt: execution.recordedAt, completedAt: execution.completedAt, evidence: execution.externalEvidence }) });
      if ((salesTax ?? 0) > 0 || (vat ?? 0) > 0) issue("refund_tax_allocation", "This confirmed buyer refund has no retained tax/merchant split. Keep the actual refund visible, but reconcile that exact breakdown before treating merchant contribution as complete; no tax allocation was invented.", execution.externalReference);
    }
    for (const refund of refundState.refunds) {
      const current = refund.revisions.find((revision) => revision.number === refund.currentRevision);
      if (current && !current.execution) issue("refund_proposal", `Refund proposal revision ${current.number} is ${current.approval?.status ?? "draft"}; it has no confirmed financial effect. Open its exact review before recording an external outcome.`, refund.id, undefined, false);
    }
    if (refundState.balance.externalUnmatchedMinor > 0) issue("refund_unallocated", "Etsy reports refund amounts without stable refund IDs. Reconcile them to exact PP037 external references; receipt snapshots are not fabricated as additional refund transactions.");
    for (const message of refundState.balance.blockers.filter((value) => !value.includes("external Etsy refund amount"))) issue("refund_reconciliation", message);
  }
  const replacements = await tx.customerReplacement.findMany({ where: { workspaceId, customerCase: { shopId, orderId: orderId ? orderId : { not: null } } }, include: { customerCase: { select: { orderId: true, shopId: true } }, revisions: { include: { approval: true }, orderBy: { number: "desc" } } } });
  for (const replacement of replacements) {
    const current = replacement.revisions.find((revision) => revision.number === replacement.currentRevision), snapshot = current?.snapshot as { costMinor?: number; currency?: string; lineId?: string; quantity?: number; reason?: string } | undefined;
    if (!current || current.approval?.status !== "approved" || !replacement.customerCase.orderId || !snapshot?.currency || typeof snapshot.costMinor !== "number") continue;
    let divisor: number; try { divisor = refundDivisor(snapshot.currency); } catch { issues.push({ code: "reprint_currency", reference: current.id, orderId: replacement.customerCase.orderId, message: "The approved replacement cost has an unsupported currency. Review that exact proposal before reconciliation.", href: `/workspaces/${workspaceId}/customer-cases/${replacement.caseId}` }); continue; }
    // PP036's original cost convention is hundredths. Convert, do not relabel
    // pence as yen/fils merely because the transaction ledger supports them.
    const numerator = BigInt(snapshot.costMinor) * BigInt(divisor), exact = numerator % 100n === 0n && numerator / 100n <= 2_000_000_000n;
    entries.push({ source: "replacement_estimate", reference: `replacement/${replacement.id}/${current.id}`, category: "reprint", status: "estimate", amountMinor: exact ? Number(numerator / 100n) : null, currency: snapshot.currency, divisor, occurredAt: current.approval.decisionAt ?? current.createdAt, orderId: replacement.customerCase.orderId, ...(snapshot.lineId ? { lineId: snapshot.lineId } : {}), componentKey: `reprint:${replacement.id}`, description: "Approved replacement proposal estimate; consent does not incur or pay a reprint charge", evidence: "PP036 exact proposal approval. Record an actual supplier charge with its own date/reference when incurred.", lockedOrder: true, replacementRevisionId: current.id, required: true, sourceSnapshot: json({ replacementId: replacement.id, revisionId: current.id, revision: current.number, required: true, snapshot: current.snapshot, approvalRequestId: current.approval.id, approvalDoesNotIncurCost: true }) });
  }
  void at;
  return { entries, issues };
}
