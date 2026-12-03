import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { WorkspaceAccessError, type WorkspaceAccess } from "@/lib/workspaces/access";
import type { LaunchPilotEntry } from "@/lib/launch-checklists/policy";
import type { ListingPublicationSnapshot } from "@/lib/listing-publication/policy";
import { currentProofSourceInTransaction } from "@/lib/buyer-proofs/data";
import { sentSupplierSnapshot } from "@/lib/supplier-orders/cancellations";
import { transactionContributionParts, transactionEntryInclude, transactionOrderEntryIds } from "@/lib/transactions/data";
import { pilotParcelFingerprint, requirePilotOrigin, type PilotEvidenceKind } from "./origin";
import { PILOT_JOURNEYS, PILOT_SCENARIOS, pilotHash, pilotMoneyMinor, pilotUuid, type PilotBlocker, type PilotJourneyKind, type PilotJourneyRecord, type PilotObservationRecord, type PilotRunDetail, type PilotRunMode, type PilotStage } from "./policy";

export const pilotRunInclude = { pilot: { include: { shop: { select: { name: true } }, evidence: { include: { approval: true } } } }, journeys: { orderBy: { kind: "asc" as const } }, observations: { orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }] }, completions: { orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }] } } satisfies Prisma.PilotRunInclude;
export type StoredRun = Prisma.PilotRunGetPayload<{ include: typeof pilotRunInclude }>;
export const pilotJson = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export function pilotRunRecord(row: Pick<StoredRun, "id" | "number" | "mode" | "spendEvidenceId" | "actorName" | "createdAt">) { return { id: row.id, number: row.number, mode: row.mode as PilotRunMode, spendEvidenceId: row.spendEvidenceId, actorName: row.actorName, createdAt: row.createdAt }; }
export async function pilotRunsAvailable(tx: Prisma.TransactionClient) { const rows = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.pilot_runs') IS NOT NULL AS present`; return rows[0]?.present === true; }
export async function storedRun(tx: Prisma.TransactionClient, workspaceId: string, pilotId: string, runId: string) {
  const row = await tx.pilotRun.findFirst({ where: { id: pilotUuid(runId, "runId"), workspaceId, pilotId: pilotUuid(pilotId, "pilotId") }, include: pilotRunInclude });
  if (!row) throw new WorkspaceAccessError(404, "Pilot run not found in this workspace and checklist.");
  return row;
}
export async function pilotRunCandidates(tx: Prisma.TransactionClient, workspaceId: string, shopId: string, entries: LaunchPilotEntry[]) {
  const rows = await tx.etsyOrderTransaction.findMany({ where: { workspaceId, listingId: { in: entries.map((entry) => entry.listingId) }, isDigital: false, receipt: { shopId } }, include: { receipt: { select: { orderId: true, receiptId: true } } }, orderBy: [{ purchaseAt: "desc" }, { id: "asc" }], take: 200 });
  return rows.map((row) => ({ lineId: row.id, orderId: row.receipt.orderId, receiptId: row.receipt.receiptId, sku: row.sku, title: row.title, listingId: row.listingId!, purchaseAt: row.purchaseAt }));
}
async function journeyDetail(tx: Prisma.TransactionClient, access: WorkspaceAccess, run: StoredRun, kind: PilotJourneyKind): Promise<PilotJourneyRecord> {
  const binding = run.journeys.find((row) => row.kind === kind), base = `/workspaces/${access.id}`, runHref = `${base}/launch-checklists/${run.pilotId}/runs/${run.id}`, owner = await tx.user.findUnique({ where: { id: access.ownerId }, select: { name: true } });
  const holds = binding ? await tx.orderReadinessHold.findMany({ where: { workspaceId: access.id, lineId: binding.lineId, status: "open" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }) : [], tasks = await tx.workspaceTask.findMany({ where: { workspaceId: access.id, id: { in: holds.map((hold) => hold.taskId).filter((id): id is string => Boolean(id)) } }, include: { assignee: { select: { id: true, name: true, emailVerified: true, banned: true, role: true, workspaceMemberships: { where: { workspaceId: access.id, role: "operator" }, select: { userId: true } } } } } });
  const result: PilotJourneyRecord = { id: binding?.id ?? null, kind, title: kind === "standard" ? "Standard Kingfisher print" : "Personalised nursery print", lineId: binding?.lineId ?? null, orderId: null, receiptId: null, sku: null, quantity: null, artworkId: null, artworkVersionId: null, publicationJobId: binding?.publicationJobId ?? null, listingId: null, approvedListingRevision: null, stages: [], ready: false, blockers: [] };
  const block = (code: string, message: string, href: string, nextAction = message) => {
    const relatedCodes = code === "artwork" ? ["catalogue_mapping"] : code === "production_file" ? ["buyer_wording", "buyer_proof"] : code === "supplier" ? ["supplier_mapping", "address", "destination"] : code === "receipt" ? ["cancelled", "cancellation_quantity", "payment"] : [], hold = holds.find((row) => relatedCodes.includes(row.code)), task = hold ? tasks.find((row) => row.id === hold.taskId) : null, assigned = task?.assignee;
    const active = Boolean(assigned && assigned.emailVerified && !assigned.banned && (assigned.id === access.ownerId && assigned.role === "seller" || ["seller", "admin"].includes(assigned.role ?? "") && assigned.workspaceMemberships.length));
    result.blockers.push({ code: `${kind}:${code}`, message, href: hold?.href ?? href, nextAction: hold?.nextAction ?? nextAction, ownerId: active ? assigned!.id : access.ownerId, ownerName: active ? assigned!.name : owner?.name ?? "Workspace owner", kind });
  };
  if (!binding) { block("unbound", `Choose the exact purchased ${kind} print line for this journey.`, runHref + `#journey-${kind}`); return result; }
  const line = await tx.etsyOrderTransaction.findFirst({ where: { id: binding.lineId, workspaceId: access.id, receipt: { shopId: run.pilot.shopId } }, include: { receipt: { include: { order: true } }, artworkVersion: true, variant: { include: { product: true } } } });
  if (!line) { block("line_missing", "The bound transaction is unavailable in this exact workspace and shop.", runHref); return result; }
  const receipt = line.receipt, orderHref = `${base}/orders/${receipt.orderId}`, entries = run.pilot.entries as unknown as LaunchPilotEntry[], entry = entries.find((row) => row.publicationJobId === binding.publicationJobId && row.listingId === line.listingId && row.externalListingId === line.externalListingId && row.externalShopId === receipt.externalShopId);
  Object.assign(result, { orderId: receipt.orderId, receiptId: receipt.receiptId, sku: line.sku, quantity: line.quantity, artworkId: line.artworkId, artworkVersionId: line.artworkVersionId, listingId: line.listingId });
  const intent = await tx.supplierSubmissionIntent.findFirst({ where: { workspaceId: access.id, shopId: run.pilot.shopId, orderId: receipt.orderId }, include: { files: { where: { lineId: line.id }, include: { render: true } }, tracking: { include: { parcels: { include: { dispatch: true }, orderBy: { id: "asc" } } } } } });
  const sent = intent ? await sentSupplierSnapshot(tx, intent) : null, sentLine = sent?.lines.find((row) => row.lineId === line.id), file = intent?.files[0];
  // PP031 truthfully leaves an unavailable purchase-time master version null.
  // PP034's immutable released render supplies an exact later production
  // version without rewriting that purchase history or using currentArtwork.
  const masterVersionId = line.artworkVersionId ?? file?.render.inputVersionId ?? null;
  result.artworkVersionId = masterVersionId;
  let lastAt: Date | null = null;
  const stage = async (input: Omit<PilotStage, "elapsedMs" | "origin">, origin?: { kind: PilotEvidenceKind; id: string; fingerprint: string; externalReference?: string }) => {
    let proof: Awaited<ReturnType<typeof requirePilotOrigin>> | null = null;
    if (origin) proof = await requirePilotOrigin(tx, { workspaceId: access.id, shopId: run.pilot.shopId, subjectKind: origin.kind, subjectId: origin.id, fingerprint: origin.fingerprint, ...(origin.externalReference ? { externalReference: origin.externalReference } : {}) }, run.mode as PilotRunMode);
    if (input.status === "confirmed" && proof && !proof.valid) { input.status = "blocked"; input.detail = proof.reason ?? "A trustworthy provider origin is missing for this exact source version."; }
    const elapsedMs = input.at && lastAt ? input.at.getTime() - lastAt.getTime() : null;
    result.stages.push({ ...input, origin: proof?.origin ?? null, elapsedMs });
    if (input.at) lastAt = input.at;
    if (input.status !== "confirmed") block(input.key, `${result.sku ?? result.title}: ${input.detail}`, input.href);
  };
  const master = line.artworkVersion ?? (masterVersionId && line.artworkId ? await tx.artworkVersion.findFirst({ where: { id: masterVersionId, workspaceId: access.id, artworkId: line.artworkId } }) : null);
  const artworkValid = Boolean(master && master.sha256 && line.artworkId && line.variant?.product.sourceArtworkId === line.artworkId && line.variant.sku === line.sku && line.mappingStatus === "matched" && !line.isDigital);
  await stage({ key: "artwork", title: "Artwork and purchased SKU", status: artworkValid ? "confirmed" : "missing", source: "PP-013 / PP-020 / PP-031", reference: master?.id ?? line.variantId, href: line.artworkId ? `${base}/artwork/${line.artworkId}` : orderHref, at: master?.createdAt ?? null, detail: artworkValid ? "Exact retained master version and purchased physical SKU match." : "Match the purchased physical SKU to its retained artwork version.", checksum: master?.sha256 ?? null });
  const job = entry ? await tx.etsyPublishJob.findFirst({ where: { id: binding.publicationJobId, workspaceId: access.id, shopId: run.pilot.shopId, listingId: line.listingId! }, include: { signoff: { include: { approvalRequest: true } } } }) : null;
  const publicationSnapshot = job?.snapshot as unknown as ListingPublicationSnapshot | undefined, offeredVariant = publicationSnapshot?.variants.find((variant) => variant.id === line.variantId && variant.sku === line.sku), approvedProduct = publicationSnapshot?.listing.product?.id === line.productId;
  const approved = Boolean(entry && job && offeredVariant && approvedProduct && job.status === "published" && job.remoteState === "active" && job.verifiedAt && job.externalListingId === line.externalListingId && job.externalShopId === receipt.externalShopId && job.fingerprint === entry.publicationFingerprint && job.signoff.fingerprint === job.fingerprint && job.signoff.revision === entry.publicationRevision && job.approvalRevision === entry.publicationRevision && job.signoff.approvalRequest.status === "approved" && pilotHash(job.snapshot) === pilotHash(job.signoff.snapshot));
  result.approvedListingRevision = job?.approvalRevision ?? null;
  await stage({ key: "listing", title: "Approved listing version and confirmed publication", status: approved ? "confirmed" : "missing", source: "PP-026 / PP-028", reference: job ? `${job.signoffId}:v${job.approvalRevision}` : null, href: line.listingId ? job ? `${base}/listings/${line.listingId}/publication/history/${job.signoff.approvalRequestId}` : `${base}/listings/${line.listingId}/publication` : orderHref, at: job?.verifiedAt ?? null, detail: approved ? "The exact approved pilot revision is Etsy-confirmed active for this shop." : "Use the exact owner-approved listing revision with confirmed publication in this shop.", checksum: job?.fingerprint ?? null }, job ? { kind: "etsy_publication", id: job.id, fingerprint: job.fingerprint } : undefined);
  const cancelled = receipt.canceledAt || receipt.status === "cancelled" || receipt.order.status === "cancelled" || Boolean(await tx.orderCancellationLine.findFirst({ where: { workspaceId: access.id, lineId: line.id } }));
  const purchased = Boolean(receipt.isPaid && !cancelled && line.quantity > 0 && entry && receipt.purchaseAt >= (job?.verifiedAt ?? receipt.purchaseAt));
  await stage({ key: "receipt", title: "Paid Etsy receipt and transaction", status: purchased ? "confirmed" : "blocked", source: "PP-031", reference: `${receipt.receiptId}/${line.transactionId}`, href: orderHref, at: receipt.purchaseAt, detail: cancelled ? "This line has cancelled quantities; it cannot prove a completed live journey." : purchased ? `Paid receipt retains this exact listing, SKU and quantity ${line.quantity}.` : "Confirm a paid receipt for the exact published pilot listing, after publication.", checksum: line.sourceHash }, { kind: "etsy_line", id: line.id, fingerprint: line.sourceHash });
  if (purchased) { const receiptOrigin = await requirePilotOrigin(tx, { workspaceId: access.id, shopId: run.pilot.shopId, subjectKind: "etsy_receipt", subjectId: receipt.id, fingerprint: receipt.sourceHash }, run.mode as PilotRunMode); if (!receiptOrigin.valid) block("receipt_origin", receiptOrigin.reason ?? "Receipt provider provenance is missing.", orderHref); }
  const fileMatches = Boolean(file && sentLine?.file && file.render.status === "completed" && file.render.outputSha256 === file.checksum && sentLine.file.checksum === file.checksum && sentLine.file.objectKey === file.objectKey && sentLine.file.renderId === file.renderId && file.render.inputVersionId === masterVersionId && file.render.artworkId === line.artworkId);
  let productionValid = fileMatches, proofAt: Date | null = file?.createdAt ?? null, productionDetail = fileMatches ? "Released immutable production file matches the retained render and exact master." : "Release a verified production file for this exact purchased artwork and line.";
  if (kind === "personalised") {
    const proofState = await tx.buyerProofState.findFirst({ where: { workspaceId: access.id, lineId: line.id }, include: { versions: { include: { decision: true } } } }), version = proofState?.versions.find((row) => row.id === proofState.currentVersionId), decision = version?.decision;
    productionValid = Boolean(fileMatches && version && !proofState?.correctionRequired && decision?.decision === "approved" && version.productionRenderId === file?.renderId && decision.contentHash === file?.checksum && decision.productionReference === file?.objectKey && sentLine?.file?.proofVersionId === version.id && version.snapshotHash === pilotHash(version.snapshot));
    if (productionValid && version) { try { productionValid = (await currentProofSourceInTransaction(tx, access.id, line.id)).inputFingerprint === version.inputFingerprint; } catch (error) { if (error instanceof WorkspaceAccessError) productionValid = false; else throw error; } }
    proofAt = decision?.createdAt ?? proofAt;
    productionDetail = productionValid ? "Current buyer-approved proof hash equals the exact immutable production file released to this supplier." : "Current wording needs its own eligible buyer approval; an old or reopened proof cannot release the changed file.";
  } else if (file) {
    const print = await tx.printApproval.findFirst({ where: { workspaceId: access.id, renderId: file.renderId, outputChecksum: file.checksum } });
    productionValid = Boolean(productionValid && print && !sentLine?.file?.proofVersionId);
    if (!productionValid) productionDetail = "The standard print needs an exact approved print output; a personalised proof cannot stand in for it.";
  }
  await stage({ key: "production_file", title: kind === "personalised" ? "Buyer-approved proof and released file" : "Approved print and released file", status: productionValid ? "confirmed" : "blocked", source: kind === "personalised" ? "PP-033 / PP-034" : "PP-015 / PP-034", reference: file?.renderId ?? null, href: kind === "personalised" ? `${base}/proofs/${line.id}` : `${orderHref}/submit`, at: proofAt, detail: productionDetail, checksum: file?.checksum ?? null });
  const submitted = Boolean(intent && intent.status === "submitted" && intent.phase === "confirmed" && intent.supplierOrderId && intent.lastConfirmedAt && sentLine?.quantity === line.quantity && productionValid && !cancelled);
  await stage({ key: "supplier", title: "Confirmed PrintShrimp order", status: submitted ? "confirmed" : "blocked", source: "PP-034", reference: intent?.supplierOrderId ?? intent?.externalReference ?? null, href: `${orderHref}/submit`, at: intent?.lastConfirmedAt ?? null, detail: submitted ? "Supplier acceptance is confirmed against the original stable submission reference." : intent?.status === "needs_reconciliation" ? "Check the original PrintShrimp outcome before retrying; do not create another order." : "Confirm the original supplier order and its exact released contents.", checksum: intent?.snapshotHash ?? null }, intent ? { kind: "supplier_submission", id: intent.id, fingerprint: intent.snapshotHash } : undefined);
  const parcels = (intent?.tracking?.parcels ?? []).filter((parcel) => (parcel.scope as { lineId: string; quantity: number }[]).some((part) => part.lineId === line.id));
  if (intent?.tracking?.lastError) block("tracking_check_failed", "The latest supplier status check failed. Retained dispatch facts remain visible; resolve the failed check before live sign-off.", `${orderHref}/tracking`);
  let dispatchedQuantity = 0;
  for (const parcel of parcels) {
    const scoped = (parcel.scope as { lineId: string; quantity: number }[]).filter((part) => part.lineId === line.id).reduce((sum, part) => sum + part.quantity, 0), dispatched = Boolean(["dispatched", "delivered"].includes(parcel.stage) && parcel.dispatchedAt && parcel.carrier && parcel.trackingNumber && parcel.dispatch?.status === "confirmed" && parcel.dispatch.lastConfirmedAt && parcel.dispatch.etsyShipmentId);
    if (dispatched) dispatchedQuantity += scoped;
    await stage({ key: `dispatch_${parcel.id}`, title: `Confirmed dispatch: parcel ${parcel.reference}`, status: dispatched ? "confirmed" : "missing", source: "PP-035", reference: parcel.dispatch?.etsyShipmentId ?? parcel.reference, href: `${orderHref}/tracking#parcel-${parcel.id}`, at: parcel.dispatch?.lastConfirmedAt ?? parcel.dispatchedAt, detail: dispatched ? "Supplier dispatched this parcel and Etsy confirms its tracking record." : "Confirm actual parcel dispatch and Etsy tracking; payment, production and labels are insufficient.", checksum: parcel.scopeHash }, { kind: "supplier_dispatch", id: parcel.id, fingerprint: pilotParcelFingerprint(parcel) });
    if (dispatched && parcel.dispatch) { const origin = await requirePilotOrigin(tx, { workspaceId: access.id, shopId: run.pilot.shopId, subjectKind: "etsy_dispatch", subjectId: parcel.dispatch.id, fingerprint: parcel.dispatch.fingerprint }, run.mode as PilotRunMode); if (!origin.valid) block("etsy_dispatch_origin", origin.reason ?? "Etsy tracking provenance is missing.", `${orderHref}/tracking`); }
  }
  if (dispatchedQuantity !== line.quantity || !parcels.length) { await stage({ key: "dispatch", title: "All purchased copies dispatched", status: "missing", source: "PP-035", reference: intent?.tracking?.id ?? null, href: `${orderHref}/tracking`, at: null, detail: `Confirmed dispatched quantities ${dispatchedQuantity} of ${line.quantity}. Resolve the missing or ambiguous parcel evidence.`, checksum: null }); }
  const entryIds = await transactionOrderEntryIds(tx, access.id, receipt.orderId), ledger = await tx.transactionEntry.findMany({ where: { id: { in: entryIds }, workspaceId: access.id, shopId: run.pilot.shopId }, include: transactionEntryInclude, orderBy: { id: "asc" } }), parts = transactionContributionParts(ledger, receipt.orderId).filter((part) => part.status === "confirmed" && part.amountMinor !== null && (part.lineId === line.id || part.lineId === null));
  for (const category of ["supplier_production", "supplier_postage", "marketplace_fee"]) {
    const matched = parts.filter((part) => part.category === category), records = ledger.filter((row) => matched.some((part) => part.entryId === row.id));
    await stage({ key: `cost_${category}`, title: category === "supplier_production" ? "Matched actual production charge" : category === "supplier_postage" ? "Matched actual supplier postage" : "Matched actual marketplace fee", status: matched.length ? "confirmed" : "missing", source: "PP-038 / PP-039", reference: records.map((row) => row.reference).join(", ") || null, href: `${orderHref}/transactions`, at: records.length ? new Date(Math.max(...records.map((row) => row.occurredAt.getTime()))) : null, detail: matched.length ? "Confirmed actual amounts are matched to this order/line; estimates and unallocated charges are excluded." : "Match the confirmed actual charge to this exact order/line, including a known zero when applicable. An estimate cannot satisfy this stage.", checksum: records.length ? pilotHash(records.map((row) => ({ id: row.id, fingerprint: row.fingerprint, allocation: row.currentAllocation }))) : null });
    for (const record of records) {
      if (run.mode === "live" && ["supplier_statement", "marketplace_statement"].includes(record.source)) {
        const supplier = record.source === "supplier_statement", parentOrigin = supplier ? intent && await requirePilotOrigin(tx, { workspaceId: access.id, shopId: run.pilot.shopId, subjectKind: "supplier_submission", subjectId: intent.id, fingerprint: intent.snapshotHash }, "live") : await requirePilotOrigin(tx, { workspaceId: access.id, shopId: run.pilot.shopId, subjectKind: "etsy_receipt", subjectId: receipt.id, fingerprint: receipt.sourceHash }, "live");
        const identifiers = (record.sourceSnapshot as { identifiers?: Record<string, string>; matchingIssue?: string | null }).identifiers ?? {};
        const supplied = Object.entries(identifiers).filter(([, value]) => Boolean(value)), referenceMatches = supplied.length > 0 && !(record.sourceSnapshot as { matchingIssue?: string | null }).matchingIssue && supplied.every(([key, value]) => supplier ? Boolean(intent && (key === "supplierOrderId" ? value === intent.supplierOrderId : key === "externalOrderReference" ? value === intent.externalReference : key === "externalTransactionId" && value === line.transactionId)) : key === "externalOrderReference" ? value === receipt.receiptId : key === "externalTransactionId" && value === line.transactionId);
        if (!parentOrigin?.valid || record.recordedById !== access.ownerId || !record.evidence.trim() || !referenceMatches) block(`cost_origin_${record.id}`, "The owner must match this actual statement to the trusted live supplier order or Etsy receipt/reference and retain non-sensitive statement evidence. It is merchant-recorded evidence, not an API-verified charge.", `${base}/transactions/${record.id}`);
      } else {
        const origin = await requirePilotOrigin(tx, { workspaceId: access.id, shopId: run.pilot.shopId, subjectKind: "transaction", subjectId: record.id, fingerprint: record.fingerprint }, run.mode as PilotRunMode); if (!origin.valid) block(`cost_origin_${record.id}`, origin.reason ?? "The exact actual charge needs trusted source evidence.", `${base}/transactions/${record.id}`);
      }
    }
  }
  result.ready = result.blockers.length === 0;
  return result;
}

export async function scenarioFacts(tx: Prisma.TransactionClient, workspaceId: string, shopId: string, input: { scenario: string; orderId: string; lineId: string | null; priorVersionId: string | null }) {
  const receipt = await tx.etsyOrderReceipt.findFirst({ where: { workspaceId, shopId, orderId: input.orderId }, include: { transactions: true, observations: true } });
  if (!receipt || input.lineId && !receipt.transactions.some((line) => line.id === input.lineId)) throw new WorkspaceAccessError(404, "Choose an order and line from this exact pilot shop and workspace.");
  const intent = await tx.supplierSubmissionIntent.findFirst({ where: { workspaceId, orderId: input.orderId }, include: { events: true } });
  let passed = false; const observed: Record<string, unknown> = { orderId: input.orderId, receiptId: receipt.receiptId };
  if (input.scenario === "paid_replay") {
    const receiptCount = await tx.etsyOrderReceipt.count({ where: { workspaceId, externalShopId: receipt.externalShopId, receiptId: receipt.receiptId } }), lineCount = receipt.transactions.length, distinctTransactions = new Set(receipt.transactions.map((line) => line.transactionId)).size, sendCount = intent?.events.filter((event) => event.event === "send_started").length ?? 0, confirmations = intent?.events.filter((event) => event.event === "supplier_confirmed").length ?? 0;
    const charges = await tx.transactionEntry.findMany({ where: { workspaceId, shopId, status: "confirmed", id: { in: await transactionOrderEntryIds(tx, workspaceId, input.orderId) } }, select: { source: true, referenceKey: true } }), distinctChargeReferences = new Set(charges.map((row) => `${row.source}:${row.referenceKey}`)).size;
    const imports = await tx.etsyReceiptJob.findMany({ where: { workspaceId, shopId, status: "completed" }, select: { id: true, receiptId: true, mode: true, pages: { where: { phase: "ingesting" }, select: { entries: true } } } }), completedReceiptPulls = imports.filter((job) => job.mode === "receipt" ? job.receiptId === receipt.receiptId : job.pages.some((page) => (page.entries as { receiptId: string }[]).some((entry) => entry.receiptId === receipt.receiptId))).length;
    passed = completedReceiptPulls >= 2 && receiptCount === 1 && lineCount === distinctTransactions && sendCount <= 1 && charges.length === distinctChargeReferences;
    Object.assign(observed, { observationCount: receipt.observations.length, completedReceiptPulls, receiptCount, lineCount, distinctTransactions, submissionIntents: intent ? 1 : 0, supplierCreateAttempts: sendCount, supplierConfirmations: confirmations, financialEntries: charges.length, distinctChargeReferences, databaseExternalReferencesUnique: true });
  } else if (input.scenario === "supplier_timeout") {
    const uncertain = intent?.events.some((event) => event.event === "needs_reconciliation"), starts = intent?.events.filter((event) => event.event === "send_started").length ?? 0, reconciled = Boolean(intent?.supplierOrderId && intent.status === "submitted" && intent.phase === "confirmed"), safelyHeld = intent?.status === "needs_reconciliation";
    passed = Boolean(uncertain && starts === 1 && (reconciled || safelyHeld));
    Object.assign(observed, { intentId: intent?.id ?? null, externalReference: intent?.externalReference ?? null, supplierOrderId: intent?.supplierOrderId ?? null, createAttempts: starts, uncertainOutcomeRecorded: Boolean(uncertain), recoveredOriginal: reconciled, heldForReconciliation: safelyHeld });
  } else if (input.scenario === "proof_correction") {
    if (!input.lineId || !input.priorVersionId) throw new WorkspaceAccessError(400, "Choose the corrected line and its superseded proof version.");
    const state = await tx.buyerProofState.findFirst({ where: { workspaceId, lineId: input.lineId }, include: { versions: { include: { decision: true, productionRender: true } } } }), old = state?.versions.find((version) => version.id === input.priorVersionId), current = state?.versions.find((version) => version.id === state.currentVersionId), file = intent ? await tx.supplierSubmissionFile.findFirst({ where: { workspaceId, intentId: intent.id, lineId: input.lineId } }) : null;
    let currentSource = false; if (current) { try { currentSource = (await currentProofSourceInTransaction(tx, workspaceId, input.lineId)).inputFingerprint === current.inputFingerprint; } catch (error) { if (!(error instanceof WorkspaceAccessError)) throw error; } }
    passed = Boolean(old && current && old.id !== current.id && old.inputFingerprint !== current.inputFingerprint && old.number < current.number && !state?.correctionRequired && current.decision?.decision === "approved" && currentSource && file && file.renderId === current.productionRenderId && file.checksum === current.decision.contentHash && file.checksum === current.productionRender.outputSha256);
    Object.assign(observed, { lineId: input.lineId, supersededVersionId: old?.id ?? null, currentVersionId: current?.id ?? null, oldApprovalCannotReleaseCurrent: Boolean(old && current && old.id !== current.id && old.inputFingerprint !== current.inputFingerprint), approvedHash: current?.decision?.contentHash ?? null, releasedHash: file?.checksum ?? null, currentSourceMatches: currentSource });
  } else if (input.scenario === "queued_cancellation") {
    if (!input.lineId) throw new WorkspaceAccessError(400, "Choose the cancelled queued line.");
    const cancelled = await tx.orderCancellationLine.findMany({ where: { workspaceId, lineId: input.lineId, cancellation: { orderId: input.orderId } } }), file = intent ? await tx.supplierSubmissionFile.findFirst({ where: { workspaceId, intentId: intent.id, lineId: input.lineId } }) : null, heldAfterQueue = intent?.events.some((event) => event.event === "held" && event.createdAt >= intent.createdAt);
    passed = Boolean(cancelled.length && cancelled.every((part) => part.stage === "local_held") && intent && !file && (heldAfterQueue || intent.status === "held") && !intent.sendStartedAt);
    Object.assign(observed, { lineId: input.lineId, cancelledQuantity: cancelled.reduce((sum, part) => sum + part.quantity, 0), stages: cancelled.map((part) => part.stage), intentId: intent?.id ?? null, intentStatus: intent?.status ?? null, supplierWriteStarted: Boolean(intent?.sendStartedAt), fileReleased: Boolean(file), workerHonouredHold: Boolean(heldAfterQueue || intent?.status === "held") });
  }
  return { passed, observed, fingerprint: pilotHash({ scenario: input.scenario, ...observed }) };
}

export async function pilotRunDetail(tx: Prisma.TransactionClient, access: WorkspaceAccess, pilotId: string, runId: string): Promise<PilotRunDetail> {
  const run = await storedRun(tx, access.id, pilotId, runId), baseHref = `/workspaces/${access.id}/launch-checklists/${pilotId}/runs/${runId}`, entries = run.pilot.entries as unknown as LaunchPilotEntry[], owner = await tx.user.findUnique({ where: { id: access.ownerId }, select: { name: true } });
  // Failure exercises stay on fixture providers. Live evidence never requires
  // causing a timeout, correction or cancellation in a real buyer's journey.
  // Only a completed rehearsal for this exact fixed pilot may supply them, and
  // its source facts and completion are reconstructed on every decision.
  const rehearsal = run.mode === "live" ? await tx.pilotRun.findFirst({ where: { workspaceId: access.id, pilotId, mode: "rehearsal", completions: { some: {} } }, orderBy: { number: "desc" }, select: { id: true } }) : null;
  const scenarioSource = rehearsal ? await pilotRunDetail(tx, access, pilotId, rehearsal.id) : null;
  const journeys: PilotJourneyRecord[] = []; for (const kind of PILOT_JOURNEYS) journeys.push(await journeyDetail(tx, access, run, kind));
  const blockers = journeys.flatMap((journey) => journey.blockers), add = (code: string, message: string, href = baseHref, ownerId = access.ownerId, ownerName = owner?.name ?? "Workspace owner", nextAction = message) => blockers.push({ code, message, href, ownerId, ownerName, nextAction, kind: null });
  if (run.mode === "live" && !scenarioSource?.rehearsalCompleted) add("rehearsal_required", "Complete and recheck the four fixture failure scenarios in a Rehearsal for this exact pilot. They must not be exercised against live buyers.", rehearsal ? `/workspaces/${access.id}/launch-checklists/${pilotId}/runs/${rehearsal.id}#failure-scenarios` : `/workspaces/${access.id}/launch-checklists/${pilotId}/runs`);
  const observations: PilotObservationRecord[] = [];
  for (const row of scenarioSource ? scenarioSource.observations : run.observations) {
    const current = !observations.some((entry) => entry.scenario === row.scenario), facts = current ? await scenarioFacts(tx, access.id, run.pilot.shopId, row) : null;
    observations.push({ id: row.id, scenario: row.scenario as PilotObservationRecord["scenario"], result: row.result as "passed" | "blocked", orderId: row.orderId, lineId: row.lineId, priorVersionId: row.priorVersionId, ownerId: row.ownerId, ownerName: row.ownerName, nextAction: row.nextAction, actorName: row.actorName, createdAt: row.createdAt, observed: row.observed as Record<string, unknown>, isCurrent: current });
    if (current && (row.result !== "passed" || !facts?.passed)) add(`scenario_${row.scenario}`, `Failure rehearsal ${row.scenario} is unresolved or its source evidence changed.`, baseHref + "#failure-scenarios", row.ownerId, row.ownerName, row.nextAction);
  }
  for (const scenario of PILOT_SCENARIOS) if (!observations.some((row) => row.scenario === scenario)) add(`scenario_${scenario}`, `Record the observed ${scenario.replaceAll("_", " ")} rehearsal through its source workflow.`, baseHref + "#failure-scenarios");
  const latest = await tx.launchPilot.findFirst({ where: { workspaceId: access.id, shopId: run.pilot.shopId }, orderBy: { number: "desc" }, select: { id: true } });
  if (latest?.id !== pilotId) add("pilot_replaced", "A newer fixed pilot set is current; this run remains historical.", `/workspaces/${access.id}/launch-checklists/${latest?.id}`);
  const defects = await tx.launchDefect.findMany({ where: { workspaceId: access.id, pilot: { shopId: run.pilot.shopId }, severity: "critical", status: { not: "resolved" } }, select: { id: true, pilotId: true, assigneeId: true, assigneeName: true, nextAction: true }, orderBy: { id: "asc" } });
  for (const defect of defects) add(`critical_${defect.id}`, "Resolve the open critical pilot defect before completing the journey.", `/workspaces/${access.id}/launch-checklists/${defect.pilotId}#defect-${defect.id}`, defect.assigneeId, defect.assigneeName, defect.nextAction);
  if (run.mode === "live") {
    const spend = run.pilot.evidence.find((row) => row.id === run.spendEvidenceId && row.kind === "spend"), data = spend?.data as { amountMinor?: number; currency?: string; route?: string; routePermitted?: boolean; authorizedById?: string } | undefined, context = spend?.approval?.subjectSnapshot as { launchContext?: { pilotId?: string; shopId?: string; fingerprint?: string } } | undefined;
    const valid = Boolean(spend?.approval && spend.approval.subjectKind === "launch_spend" && spend.approval.status === "approved" && spend.approval.decisionActorId === access.ownerId && data?.authorizedById === access.ownerId && data.routePermitted === true && data.route && Number.isSafeInteger(data.amountMinor) && data.currency && context?.launchContext?.pilotId === pilotId && context.launchContext.shopId === run.pilot.shopId && context.launchContext.fingerprint === spend.fingerprint);
    if (!valid) add("live_route", "Live evidence needs this pilot's exact owner-authorised test route, spend limit and currency.", `/workspaces/${access.id}/launch-checklists/${pilotId}#spend`);
    else {
      const orderIds = [...new Set(journeys.map((journey) => journey.orderId).filter((id): id is string => Boolean(id)))], receipts = await tx.etsyOrderReceipt.findMany({ where: { workspaceId: access.id, shopId: run.pilot.shopId, orderId: { in: orderIds } } });
      let total = 0, currencyValid = true;
      for (const receipt of receipts) {
        const totalValue = (receipt.totals as Record<string, unknown>).grandTotal, minor = pilotMoneyMinor(totalValue, data!.currency!);
        if (minor === null || receipt.purchaseAt < spend!.createdAt) currencyValid = false;
        else { total += minor; if (!Number.isSafeInteger(total)) currencyValid = false; }
        const orderEvidence = run.pilot.evidence.find((row) => row.kind === "order" && (row.data as { spendId?: string; orderReference?: string }).spendId === spend!.id && (row.data as { orderReference?: string }).orderReference === receipt.receiptId);
        if (!orderEvidence) currencyValid = false;
      }
      if (!currencyValid || total > data!.amountMinor!) add("live_spend", "Link both actual receipt references to the approved route, with purchase times after authorisation and totals within its exact currency/spend cap.", `/workspaces/${access.id}/launch-checklists/${pilotId}#orders`);
    }
  }
  const scenarioSourceRunId = scenarioSource?.run.id ?? null, scenarioSourceRunNumber = scenarioSource?.run.number ?? null;
  const snapshot = { schemaVersion: 1, run: pilotRunRecord(run), scenarioSourceRunId, scenarioSourceRunNumber, journeys, observations: observations.filter((row) => row.isCurrent), criticalDefects: defects, blockers }, fingerprint = pilotHash(snapshot), ready = blockers.length === 0;
  const completions = run.completions.map((row) => ({ id: row.id, fingerprint: row.fingerprint, actorName: row.actorName, createdAt: row.createdAt, isCurrent: ready && row.fingerprint === fingerprint && pilotHash(row.snapshot) === row.fingerprint }));
  const people = await tx.user.findMany({ where: { emailVerified: true, banned: false, OR: [{ id: access.ownerId, role: "seller" }, { role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId: access.id, role: "operator" } } }] }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
  const decisions = run.mode === "live" && ready ? await tx.launchSignoff.findMany({ where: { workspaceId: access.id, pilotId }, select: { snapshot: true } }) : [], signedThisEvidence = decisions.some((row) => { const gate = (row.snapshot as { pilotJourneys?: { runId?: string; fingerprint?: string } }).pilotJourneys; return gate?.runId === runId && gate.fingerprint === fingerprint; });
  return { access, pilotId, shopId: run.pilot.shopId, shopName: run.pilot.shop.name, run: pilotRunRecord(run), scenarioSourceRunId, scenarioSourceRunNumber, journeys, observations, blockers, fingerprint, ready, completions, rehearsalCompleted: run.mode === "rehearsal" && completions.some((row) => row.isCurrent), liveEvidenceReady: run.mode === "live" && ready && completions.some((row) => row.isCurrent), liveSignoffOutstanding: !signedThisEvidence, candidates: await pilotRunCandidates(tx, access.id, run.pilot.shopId, entries), people };
}

export function pilotCompletionSnapshot(detail: PilotRunDetail) { return { schemaVersion: 1, run: detail.run, scenarioSourceRunId: detail.scenarioSourceRunId, scenarioSourceRunNumber: detail.scenarioSourceRunNumber, journeys: detail.journeys, observations: detail.observations.filter((row) => row.isCurrent), criticalDefects: [] as unknown[], blockers: detail.blockers }; }

/** PP030 calls this fresh inside its own locked decision transaction. Earlier
 * migration fixtures remain readable; installations with PP045 never bypass it. */
export async function pilotLiveGate(tx: Prisma.TransactionClient, access: WorkspaceAccess, pilotId: string): Promise<{ fingerprint: string; blockers: PilotBlocker[]; runId: string | null }> {
  if (!await pilotRunsAvailable(tx)) return { fingerprint: "legacy-schema", blockers: [], runId: null };
  const run = await tx.pilotRun.findFirst({ where: { workspaceId: access.id, pilotId, mode: "live" }, orderBy: { number: "desc" }, select: { id: true } });
  if (!run) return { fingerprint: "live-run-missing", runId: null, blockers: [{ code: "pilot_live_evidence_missing", message: "Complete both PP-045 journeys with trusted live evidence. Rehearsal completion cannot authorise live expansion.", href: `/workspaces/${access.id}/launch-checklists/${pilotId}/runs`, ownerId: access.ownerId, ownerName: "Workspace owner", nextAction: "Open pilot journeys and review the missing live evidence.", kind: null }] };
  const detail = await pilotRunDetail(tx, access, pilotId, run.id), blockers = [...detail.blockers];
  if (!detail.liveEvidenceReady) blockers.push({ code: "pilot_live_completion", message: "Review and explicitly complete the exact current live journey evidence before launch sign-off.", href: `/workspaces/${access.id}/launch-checklists/${pilotId}/runs/${run.id}`, ownerId: access.ownerId, ownerName: "Workspace owner", nextAction: "Resolve each exact evidence blocker, then confirm this live run.", kind: null });
  return { fingerprint: detail.fingerprint, blockers, runId: run.id };
}
