import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { productionEligibilityInTransaction } from "@/lib/suppliers/service";
import { assertHandoverConnectionOpen } from "@/lib/handover/fence";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { requireEbayPilotAccess } from "./access";
import { assertEbayPilotAttemptCurrentInTransaction, ebayHash, ebayJson, normaliseEbayPilotRemoteObservation, type EbayPilotAttemptSnapshot } from "./data";
import { reconcileEbayPilotFinancials } from "./financials";
import { normaliseEbayPilotReceipt, type EbayPilotAttemptRow, type EbayPilotExecutionPayload } from "./orders";
import { ebayPilotProvider, EbayPilotProviderError, type EbayPilotProvider, type EbayPilotProviderInput, type EbayPilotReceipt } from "./provider";
import { assessEbayPilotRolloutInTransaction } from "./rollout";
import { reconcileEbayPilotDiscrepanciesInTransaction } from "./tasks";

export type EbayPilotClaim = { id: string; workspaceId: string; leaseToken: string; generation: number };
export class EbayPilotWorkerCrash extends Error { constructor() { super("Simulated worker interruption."); this.name = "EbayPilotWorkerCrash"; } }
class WorkError extends Error { constructor(readonly code: string, message: string) { super(message); } }
const actorFor = (row: EbayPilotAttemptRow): WorkspaceActor => ({ id: row.initiatorId, role: "seller", emailVerified: true });
const snapshotFor = (row: EbayPilotAttemptRow) => row.snapshot as unknown as EbayPilotAttemptSnapshot;
const safeNotSent = (row: EbayPilotAttemptRow) => ["known_not_sent", "provider_rejected"].includes(row.failureCode ?? "");

export function createEbayPilotWorker(configuration: { database: PrismaClient; providers: readonly EbayPilotProvider[]; now?: () => Date; leaseMs?: number; retryDelayMs?: number; providerTimeoutMs?: number; maxAttempts?: number; hooks?: { afterProviderAccepted?: (receipt: EbayPilotReceipt) => Promise<void>; afterOutcomeStored?: (row: EbayPilotAttemptRow) => Promise<void> } }) {
  const database = configuration.database, providers = [...configuration.providers], leaseMs = configuration.leaseMs ?? 120000, retryDelayMs = configuration.retryDelayMs ?? 5000, providerTimeoutMs = configuration.providerTimeoutMs ?? 30000, maxAttempts = configuration.maxAttempts ?? 3;
  if (leaseMs < 1 || leaseMs > 900000 || retryDelayMs < 0 || maxAttempts < 1 || maxAttempts > 3 || providerTimeoutMs < 1 || providerTimeoutMs > 60000 || new Set(providers.map(row => row.key)).size !== providers.length) throw new Error("Configure unique adapters and bounded eBay pilot worker attempts.");
  const now = () => new Date(configuration.now?.() ?? new Date());
  async function call<T>(work: (signal: AbortSignal) => Promise<T>, phase: "preflight" | "outbound"): Promise<T> {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([work(controller.signal), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { controller.abort(); reject(new EbayPilotProviderError(phase === "preflight" ? "temporary" : "unknown", "provider_timeout")); }, providerTimeoutMs); })]); }
    finally { if (timer) clearTimeout(timer); }
  }
  async function event(tx: Prisma.TransactionClient, row: EbayPilotAttemptRow, action: string, outcome: string, at: Date) {
    const requestKey = randomUUID();
    await tx.ebayPilotEvent.create({ data: { workspaceId: row.workspaceId, pilotId: row.pilotId, action, requestKey, fingerprint: ebayHash({ id: row.id, generation: row.generation, action, outcome }), actorId: row.initiatorId, actorName: row.initiatorName, subjectId: row.id, outcome, details: { kind: row.kind, origin: row.origin }, createdAt: at } });
    try { await appendGovernanceAudit(tx, { workspaceId: row.workspaceId, actor: { id: row.initiatorId, name: row.initiatorName }, action: `ebay_pilot_${action}`, subjectType: "ebay_pilot", subjectId: row.pilotId, version: row.id, outcome: outcome as "requested" | "confirmed" | "failed" | "unknown", requestKey, at }); }
    catch (error) { if (!(error instanceof WorkspaceAccessError) || error.status !== 403) throw error; }
  }
  async function authority(tx: Prisma.TransactionClient, row: EbayPilotAttemptRow, reconcile: boolean, at: Date) {
    const actor = actorFor(row);
    try { return { ...await assertEbayPilotAttemptCurrentInTransaction(tx, actor, row.workspaceId, row, { at, reconcile }), actor }; }
    catch (error) {
      if (!reconcile || !(error instanceof WorkspaceAccessError) || error.status !== 403 || !row.outboundStartedAt || safeNotSent(row)) throw error;
      const workspace = await tx.workspace.findUniqueOrThrow({ where: { id: row.workspaceId }, select: { ownerId: true } });
      const retry = await tx.ebayPilotEvent.findFirst({ where: { workspaceId: row.workspaceId, pilotId: row.pilotId, subjectId: row.id, action: "retried", actorId: workspace.ownerId, createdAt: { gte: row.outboundStartedAt } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
      if (!retry) throw error;
      // This exact persisted owner request permits readback of the original
      // outcome. It never changes the immutable initiating actor or grants a
      // revoked initiator permission to send another marketplace operation.
      const recovery: WorkspaceActor = { id: workspace.ownerId, role: "seller", emailVerified: true };
      return { ...await assertEbayPilotAttemptCurrentInTransaction(tx, recovery, row.workspaceId, row, { at, reconcile: true }), actor: recovery };
    }
  }
  async function current(tx: Prisma.TransactionClient, claim: EbayPilotClaim, gate: "none" | "reconcile" | "send") {
    await lockWorkspace(tx, claim.workspaceId);
    const row = await tx.ebayPilotAttempt.findUnique({ where: { id: claim.id } }), at = now();
    if (!row || row.workspaceId !== claim.workspaceId || row.status !== "running" || row.leaseToken !== claim.leaseToken || row.generation !== claim.generation || !row.leaseExpiresAt || row.leaseExpiresAt <= at) return null;
    if (gate !== "none") { await assertHandoverConnectionOpen(tx, row.workspaceId); const checked = await authority(tx, row, gate === "reconcile", at);
      if (gate === "send" && row.kind === "dispatch" && row.requestPayload) for (const source of (row.requestPayload as unknown as EbayPilotExecutionPayload).production) {
        const fresh = await productionEligibilityInTransaction(tx, checked.access, checked.snapshot.source.productId, source.variantId, { market: checked.snapshot.source.market });
        if (!fresh.productionReady || fresh.mapping?.optionId !== source.supplierOptionId || fresh.mapping.printApprovalId !== source.printApprovalId) throw new WorkError("supplier_mapping", "The exact approved supplier mapping changed or was withdrawn after review. Resolve it before a channel dispatch update.");
      }
    }
    return row;
  }
  async function freeze(tx: Prisma.TransactionClient, row: EbayPilotAttemptRow, accountProof: EbayPilotExecutionPayload["accountProof"]): Promise<EbayPilotAttemptRow> {
    if (row.requestPayload) { if (ebayHash(row.requestPayload) !== row.payloadHash) throw new WorkError("payload_mismatch", "The pinned operation payload needs reconciliation."); return row; }
    if (row.outboundStartedAt) throw new WorkError("payload_missing", "An uncertain operation has no pinned payload. Reconcile its original reference without sending again.");
    const snapshot = snapshotFor(row);
    const checked = await assertEbayPilotAttemptCurrentInTransaction(tx, actorFor(row), row.workspaceId, row, { at: now() });
    const listing = await tx.ebayPilotAttempt.findFirst({ where: { pilotId: row.pilotId, workspaceId: row.workspaceId, previewId: row.previewId, kind: "listing", status: "confirmed", origin: row.origin }, orderBy: [{ confirmedAt: "desc" }, { id: "desc" }] }), listingReceipt = listing?.result as { listing?: { externalListingId: string; url: string } } | null;
    if (row.kind !== "listing" && !listingReceipt?.listing) throw new WorkError("listing_unconfirmed", "Confirm the exact pilot listing before creating its test purchase or channel update.");
    const order = snapshot.scope.orderId ? await tx.ebayPilotOrder.findFirst({ where: { id: snapshot.scope.orderId, pilotId: row.pilotId, workspaceId: row.workspaceId, origin: row.origin }, include: { lines: true } }) : null;
    if (["dispatch", "cancellation"].includes(row.kind) && !order) throw new WorkError("order_unconfirmed", "Select the exact retained pilot order before a channel update.");
    if (row.kind === "paid_order" && row.origin !== "fixture") throw new WorkError("buyer_route_unverified", "No permitted sandbox or live buyer checkout route is implemented. A seller receipt read cannot create a test purchase.");
    const production: EbayPilotExecutionPayload["production"] = [];
    if (row.kind === "dispatch") {
      if (snapshot.scope.scenario !== "shipped" || order?.paymentStatus !== "paid" || order.cancellationStatus === "cancelled") throw new WorkError("dispatch_ineligible", "Only the separate paid, non-cancelled shipped journey can confirm tracking.");
      for (const line of order.lines.filter(item => !snapshot.scope.lineId || item.id === snapshot.scope.lineId)) {
        const eligibility = await productionEligibilityInTransaction(tx, checked.access, snapshot.source.productId, line.variantId, { market: snapshot.source.market });
        if (!eligibility.productionReady || !eligibility.mapping) throw new WorkError("supplier_mapping", "Resolve the exact SKU's current approved supplier mapping and sample sign-off for this destination before dispatch.");
        const print = await tx.printApproval.findFirst({ where: { id: eligibility.mapping.printApprovalId, workspaceId: row.workspaceId }, select: { id: true, renderId: true, outputChecksum: true } });
        if (!print) throw new WorkError("production_file", "The mapped exact approved production file is unavailable.");
        production.push({ variantId: line.variantId, supplierOptionId: eligibility.mapping.optionId, printApprovalId: print.id, approvedFileId: print.renderId, approvedFileSha256: print.outputChecksum });
      }
      if (!production.length) throw new WorkError("shipment_lines", "Select an exact purchased line for the parcel.");
    }
    const payload: EbayPilotExecutionPayload = { ...snapshot, accountProof, externalListing: listingReceipt?.listing ? { id: listingReceipt.listing.externalListingId, url: listingReceipt.listing.url } : null, externalOrder: order ? { id: order.externalOrderId, lines: order.lines.filter(item => !snapshot.scope.lineId || item.id === snapshot.scope.lineId).map(line => ({ id: line.id, externalLineId: line.externalLineId, variantId: line.variantId, sku: line.sku, quantity: line.quantity, unitPriceMinor: line.unitPriceMinor, currency: line.currency })) } : null, production };
    return tx.ebayPilotAttempt.update({ where: { id: row.id }, data: { requestPayload: ebayJson(payload), payloadHash: ebayHash(payload), updatedAt: now() } });
  }
  const providerInput = (row: EbayPilotAttemptRow, signal: AbortSignal, shopId: string): EbayPilotProviderInput => ({ kind: row.kind as EbayPilotProviderInput["kind"], reference: row.reference, accountId: row.providerAccountId!, workspaceId: row.workspaceId, shopId, payload: row.requestPayload as Record<string, unknown>, signal });
  async function store(claim: EbayPilotClaim, value: EbayPilotReceipt) {
    const saved = await database.$transaction(async tx => {
      const row = await current(tx, claim, "none"); if (!row) return null;
      const receipt = normaliseEbayPilotReceipt(value, row, now()), externalReference = receipt.listing?.externalListingId ?? receipt.order?.externalOrderId ?? receipt.shipment?.externalShipmentId ?? receipt.cancellation?.externalCancellationId;
      const next = await tx.ebayPilotAttempt.update({ where: { id: row.id }, data: { status: "confirmed", result: ebayJson(receipt), externalReference, confirmedAt: new Date(receipt.confirmedAt), failureCode: "local_reconciliation_pending", nextAction: "The remote outcome is confirmed. Its retained local order and financial facts are awaiting projection; no repeat channel operation is needed.", leaseToken: null, leaseExpiresAt: null, nextAttemptAt: null, updatedAt: now() } }); await event(tx, next, "outcome_confirmed", "confirmed", now()); return next;
    });
    if (!saved) return { id: claim.id, status: "lost" };
    await configuration.hooks?.afterOutcomeStored?.(saved);
    await project(saved);
    return { id: saved.id, status: "confirmed" };
  }
  async function project(saved: EbayPilotAttemptRow) {
    try { await database.$transaction(async tx => {
      await lockWorkspace(tx, saved.workspaceId); const retained = await tx.ebayPilotAttempt.findUniqueOrThrow({ where: { id: saved.id } }); if (retained.status !== "confirmed" || retained.failureCode !== "local_reconciliation_pending") return;
      const checked = await authority(tx, retained, true, now()), scope = await requireEbayPilotAccess(tx, checked.actor, checked.access, checked.pilot.shopId);
      await reconcileEbayPilotFinancials(tx, checked.access, checked.pilot, saved, checked.actor, now());
      await reconcileEbayPilotDiscrepanciesInTransaction(tx, scope, await assessEbayPilotRolloutInTransaction(tx, scope, now()), now());
    }); } catch { await database.ebayPilotAttempt.updateMany({ where: { id: saved.id, status: "confirmed", failureCode: "local_reconciliation_pending" }, data: { failureCode: "local_reconciliation", nextAction: "The remote outcome is confirmed and retained. The owner must reconcile its local order and financial source records; do not repeat the remote operation.", updatedAt: now() } }); }
  }
  async function failure(claim: EbayPilotClaim, error: unknown, phase: "preflight" | "execute" | "lookup") {
    return database.$transaction(async tx => {
      const row = await current(tx, claim, "none"); if (!row) return { id: claim.id, status: "lost" };
      const rejected = phase === "execute" && error instanceof EbayPilotProviderError && ["known_not_sent", "rejected"].includes(error.kind), priorSafe = phase === "preflight" && safeNotSent(row), unknown = Boolean(row.outboundStartedAt && !rejected && !priorSafe);
      const code = rejected ? error instanceof EbayPilotProviderError && error.kind === "rejected" ? "provider_rejected" : "known_not_sent" : priorSafe ? row.failureCode! : error instanceof WorkError ? error.code : error instanceof WorkspaceAccessError ? error.status === 403 ? "authority_lost" : "review_required" : unknown ? "outcome_unknown" : "preflight_failed";
      const temporary = !unknown && error instanceof EbayPilotProviderError && error.kind === "temporary" && row.attempts < maxAttempts;
      const status = unknown ? "needs_reconciliation" : temporary ? "queued" : error instanceof WorkspaceAccessError || error instanceof WorkError ? "paused" : "failed";
      const nextAction = unknown ? "The original operation may already exist. Check the saved external reference and original seller account before any retry; no second create is permitted while the outcome is uncertain." : error instanceof WorkError ? error.message : rejected || priorSafe ? "The provider confirmed no operation was created. Resolve the failure and explicitly retry this same retained intent." : "Review the exact owner authority, connection, current source and supplier mapping before retrying the same intent.";
      await tx.ebayPilotAttempt.update({ where: { id: row.id }, data: { status, failureCode: code, nextAction, nextAttemptAt: temporary ? new Date(now().getTime() + retryDelayMs) : null, leaseToken: null, leaseExpiresAt: null, updatedAt: now() } }); await event(tx, row, unknown ? "outcome_unknown" : "operation_failed", unknown ? "unknown" : "failed", now()); return { id: row.id, status };
    });
  }
  async function claimNext(): Promise<EbayPilotClaim | null> {
    if (!(await database.$queryRaw<{ available: boolean }[]>`SELECT to_regclass('public.ebay_pilot_attempts') IS NOT NULL AS available`)[0]?.available) return null;
    const candidates = await database.ebayPilotAttempt.findMany({ where: { OR: [{ status: "queued", OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now() } }] }, { status: "running", leaseExpiresAt: { lte: now() } }] }, select: { id: true, workspaceId: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 50 });
    for (const candidate of candidates) {
      const claim = await database.$transaction(async tx => {
        await lockWorkspace(tx, candidate.workspaceId); if (!(await tx.$queryRaw<{ id: string }[]>`SELECT id FROM ebay_pilot_attempts WHERE id=${candidate.id}::uuid FOR UPDATE SKIP LOCKED`).length) return null;
        const row = await tx.ebayPilotAttempt.findUniqueOrThrow({ where: { id: candidate.id } }), at = now();
        if (!(row.status === "queued" && (!row.nextAttemptAt || row.nextAttemptAt <= at) || row.status === "running" && row.leaseExpiresAt && row.leaseExpiresAt <= at)) return null;
        if (row.attempts >= maxAttempts) { await tx.ebayPilotAttempt.update({ where: { id: row.id }, data: { status: row.outboundStartedAt && !safeNotSent(row) ? "needs_reconciliation" : "failed", failureCode: safeNotSent(row) ? row.failureCode : "attempts_exhausted", nextAction: "Automatic checks exhausted. Review the saved intent and its original external reference before an explicit retry.", leaseToken: null, leaseExpiresAt: null, updatedAt: at } }); return null; }
        const token = randomUUID(); await tx.ebayPilotAttempt.update({ where: { id: row.id }, data: { status: "running", leaseToken: token, leaseExpiresAt: new Date(at.getTime() + leaseMs), attempts: { increment: 1 }, updatedAt: at } }); return { id: row.id, workspaceId: row.workspaceId, leaseToken: token, generation: row.generation };
      }); if (claim) return claim;
    } return null;
  }
  async function processClaim(claim: EbayPilotClaim) {
    let phase: "preflight" | "execute" | "lookup" = "preflight";
    try {
      let row = await database.$transaction(tx => current(tx, claim, "reconcile")); if (!row) return { id: claim.id, status: "lost" };
      const provider = ebayPilotProvider(providers, row.providerKey, row.origin), pilot = await database.ebayPilot.findUniqueOrThrow({ where: { id: row.pilotId }, select: { shopId: true } });
      const account = await call(signal => provider.authorize({ workspaceId: row!.workspaceId, shopId: pilot.shopId, accountId: snapshotFor(row!).config.sellerAccountId, signal }), "preflight");
      if (account.accountId !== snapshotFor(row).config.sellerAccountId || !account.permissions.includes(row.kind as EbayPilotProviderInput["kind"])) throw new WorkError("account_permissions", "Verify the exact seller account and required operation permission before sending or checking an outcome.");
      row = await database.$transaction(async tx => { const saved = await current(tx, claim, row!.outboundStartedAt && !safeNotSent(row!) ? "reconcile" : "send"); if (!saved) return null; if (saved.providerAccountId && saved.providerAccountId !== account.accountId) throw new WorkError("account_mismatch", "The seller account differs from this intent's original account."); const bound = saved.providerAccountId ? saved : await tx.ebayPilotAttempt.update({ where: { id: saved.id }, data: { providerAccountId: account.accountId, updatedAt: now() } }); return bound.outboundStartedAt && !safeNotSent(bound) ? bound : freeze(tx, bound, { accountId: account.accountId, permissions: [...account.permissions], checkedAt: now().toISOString() }); }); if (!row) return { id: claim.id, status: "lost" };
      if (row.outboundStartedAt && !safeNotSent(row)) {
        phase = "lookup"; const lookup = await call(signal => provider.lookup(providerInput(row!, signal, pilot.shopId)), "outbound");
        if (lookup.status === "found") return store(claim, lookup.receipt);
        // Readback is not a license to repeat an uncertain marketplace create.
        // A missing search match may reflect eventual indexing or incomplete
        // provider visibility. Require a human reconciliation first.
        throw new WorkError("outcome_unknown", "The original operation cannot yet be established. Reconcile it before any further write.");
      }
      if (row.kind === "listing") {
        const snapshot = snapshotFor(row), context = { accountId: account.accountId, marketplaceId: snapshot.config.marketplaceId, skus: snapshot.proposal.variants.map(item => snapshot.source.variants.find(source => source.variantId === item.variantId)!.sku) }, inspection = normaliseEbayPilotRemoteObservation(await call(signal => provider.inspectListing({ ...context, signal }), "preflight"), context);
        if (inspection.status !== "absent" || inspection.fingerprint !== snapshot.remoteFingerprint || !Number.isFinite(Date.parse(inspection.checkedAt)) || Date.parse(inspection.checkedAt) < now().getTime() - 900000 || Date.parse(inspection.checkedAt) > now().getTime()) throw new WorkError("remote_conflict", "The remote SKU state changed or has no safe current baseline. Review the existing eBay listing instead of overwriting or creating another one.");
      }
      row = await database.$transaction(async tx => { const saved = await current(tx, claim, "send"); if (!saved || saved.outboundStartedAt && !safeNotSent(saved)) return null; const next = await tx.ebayPilotAttempt.update({ where: { id: saved.id }, data: { outboundStartedAt: saved.outboundStartedAt ?? now(), attemptedAt: now(), failureCode: null, nextAction: null, leaseExpiresAt: new Date(now().getTime() + leaseMs), updatedAt: now() } }); await event(tx, next, "operation_started", "requested", now()); return next; }); if (!row) return { id: claim.id, status: "lost" };
      phase = "execute";
      const receipt = await database.$transaction(async tx => { const saved = await current(tx, claim, "send"); if (!saved) throw new WorkError("claim_lost", "The intent is no longer held by this worker."); return call(signal => provider.execute(providerInput(saved, signal, pilot.shopId)), "outbound"); }, { timeout: providerTimeoutMs + 10000 });
      await configuration.hooks?.afterProviderAccepted?.(receipt); return store(claim, receipt);
    } catch (error) { if (error instanceof EbayPilotWorkerCrash) throw error; return failure(claim, error, phase); }
  }
  return { claimNext, processClaim, async runOnce() {
    const available = (await database.$queryRaw<{ available: boolean }[]>`SELECT to_regclass('public.ebay_pilot_attempts') IS NOT NULL AS available`)[0]?.available; if (!available) return { claimed: 0, outcomes: [] };
    const pending = await database.ebayPilotAttempt.findFirst({ where: { status: "confirmed", failureCode: "local_reconciliation_pending" }, orderBy: [{ confirmedAt: "asc" }, { id: "asc" }] });
    if (pending) { await project(pending); return { claimed: 1, outcomes: [{ id: pending.id, status: "confirmed" }] }; }
    const claim = await claimNext(); if (!claim) return { claimed: 0, outcomes: [] }; return { claimed: 1, outcomes: [await processClaim(claim)] };
  } };
}
