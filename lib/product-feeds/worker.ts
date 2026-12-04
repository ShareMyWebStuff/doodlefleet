import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient, ProductFeedDelivery } from "@/generated/prisma/client";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { assertFeedAuthorityInTransaction } from "./access";
import { assertFeedDeliveryCurrentInTransaction, buildProductFeedFile, feedHash } from "./data";
import type { FeedSnapshot } from "./policy";
import { ProductFeedProviderError, productFeedReceiptMatches, type ProductFeedDeliveryLookup, type ProductFeedDeliveryReceipt, type ProductFeedHealthResult, type ProductFeedProvider } from "./provider";

export type ProductFeedClaim = { id: string; workspaceId: string; leaseToken: string; generation: number; mode: "delivery" | "health"; reconcile: boolean };
export class ProductFeedWorkerCrash extends Error { constructor() { super("Simulated feed worker interruption."); this.name = "ProductFeedWorkerCrash"; } }
class FeedWorkError extends Error { constructor(readonly code: string, message: string) { super(message); } }
const actorFor = (row: ProductFeedDelivery): WorkspaceActor => ({ id: row.initiatorId, role: "seller", emailVerified: true });
const snapshotFor = (row: ProductFeedDelivery) => row.snapshot as unknown as FeedSnapshot;
const jsonHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
type ProcessResult = { id: string; status: "delivered" | "queued" | "failed" | "paused" | "needs_reconciliation" | "health_completed" | "health_failed" | "lost" };

export function createProductFeedWorker(configuration: {
  database: PrismaClient; providers: readonly ProductFeedProvider[]; now?: () => Date;
  leaseMs?: number; retryDelayMs?: number; maxAttempts?: number; providerTimeoutMs?: number;
  hooks?: { afterProviderAccepted?: (receipt: ProductFeedDeliveryReceipt) => Promise<void>; afterOutcomeStored?: (row: ProductFeedDelivery) => Promise<void> };
}) {
  const { database } = configuration, providers = [...configuration.providers];
  const leaseMs = configuration.leaseMs ?? 120_000, retryDelayMs = configuration.retryDelayMs ?? 5000, maxAttempts = configuration.maxAttempts ?? 3, providerTimeoutMs = configuration.providerTimeoutMs ?? 30_000;
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 900_000 || !Number.isSafeInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > 300_000 || !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 3 || !Number.isSafeInteger(providerTimeoutMs) || providerTimeoutMs < 1 || providerTimeoutMs > 60_000 || new Set(providers.map(p => p.key)).size !== providers.length) throw new Error("Use unique feed adapters and bounded leases/retries.");
  function now() { const at = new Date(configuration.now?.() ?? new Date()); if (!Number.isFinite(at.getTime())) throw new Error("Use a valid feed worker clock."); return at; }
  async function providerCall<T>(work: () => Promise<T>, outcome: "temporary_before_send" | "unknown"): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([work(), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new ProductFeedProviderError(outcome, "provider_timeout")), providerTimeoutMs); })]); }
    finally { if (timer) clearTimeout(timer); }
  }
  async function event(tx: Prisma.TransactionClient, row: ProductFeedDelivery, action: string, outcome: "requested" | "confirmed" | "failed" | "unknown" | "held", at: Date, details: Prisma.InputJsonObject = {}) {
    const requestKey = randomUUID();
    await tx.productFeedEvent.create({ data: { workspaceId: row.workspaceId, deliveryId: row.id, action, actorId: row.initiatorId, actorName: row.initiatorName, outcome, requestKey, requestFingerprint: jsonHash({ id: row.id, generation: row.generation, action, outcome }), resultId: row.id, details, createdAt: at } });
    try { await appendGovernanceAudit(tx, { workspaceId: row.workspaceId, actor: { id: row.initiatorId, name: row.initiatorName }, action: `product_feed_${action}`, subjectType: "product_feed_delivery", subjectId: row.id, version: row.snapshotHash, outcome, at, requestKey }); }
    catch (error) { if (!(error instanceof WorkspaceAccessError) || error.status !== 403) throw error; }
  }
  async function current(tx: Prisma.TransactionClient, claim: ProductFeedClaim, authority: boolean, exact: boolean) {
    await lockWorkspace(tx, claim.workspaceId);
    const row = await tx.productFeedDelivery.findUnique({ where: { id: claim.id } }), at = now();
    if (!row || row.workspaceId !== claim.workspaceId || row.leaseToken !== claim.leaseToken || row.generation !== claim.generation || !row.leaseExpiresAt || row.leaseExpiresAt <= at || (claim.mode === "delivery" ? row.status !== "running" : row.status !== "delivered" || row.healthStatus !== "running")) return null;
    const snapshot = snapshotFor(row);
    if (row.route !== "integration" || snapshot.configuration.id !== row.configurationId || feedHash(row.snapshot) !== row.snapshotHash) throw new FeedWorkError("invalid_snapshot", "The retained feed source needs an owner review.");
    if (authority) await assertFeedAuthorityInTransaction(tx, actorFor(row), row.workspaceId);
    if (exact) await assertFeedDeliveryCurrentInTransaction(tx, actorFor(row), row.workspaceId, row, at);
    return row;
  }
  async function authorised(claim: ProductFeedClaim, exact: boolean) { return database.$transaction(tx => current(tx, claim, true, exact)); }
  function providerFor(row: ProductFeedDelivery) {
    const provider = providers.find(p => p.key === row.providerKey);
    if (!provider || provider.kind !== row.origin) throw new FeedWorkError("provider_unavailable", "No permitted feed adapter is configured. An owner must review the intended account and delivery route.");
    return provider;
  }
  async function providerAccount(claim: ProductFeedClaim, provider: ProductFeedProvider, row: ProductFeedDelivery) {
    const snapshot = snapshotFor(row), account = snapshot.configuration;
    let verified;
    try { verified = await providerCall(() => provider.authorize({ workspaceId: row.workspaceId, actorId: row.initiatorId, accountId: account.accountId, dataSourceId: account.dataSourceId, verifiedDomain: account.domain }), "temporary_before_send"); }
    catch (error) { if (error instanceof ProductFeedProviderError && error.kind === "temporary_before_send") throw error; throw new FeedWorkError("account_permission", "The provider could not confirm the intended account, domain and source permissions. Resolve account access before retrying."); }
    if (!verified || verified.accountId !== account.accountId || verified.dataSourceId !== account.dataSourceId || verified.verifiedDomain !== account.domain || verified.domainVerified !== true || verified.canManageProducts !== true || verified.canReadStatus !== true || row.providerAccountId !== null && row.providerAccountId !== verified.accountId) throw new FeedWorkError("account_mismatch", "The provider account, owning source or verified domain differs from the reviewed feed. Do not retarget this saved delivery.");
    if (row.providerAccountId !== null) return row;
    return database.$transaction(async tx => {
      const saved = await current(tx, claim, true, claim.mode === "delivery" && !claim.reconcile); if (!saved) return null;
      if (saved.providerAccountId !== null) { if (saved.providerAccountId !== verified.accountId) throw new FeedWorkError("account_mismatch", "The saved provider account changed. Reconcile the original account."); return saved; }
      if (saved.outboundStartedAt) throw new FeedWorkError("account_unverified", "The attempted feed has no retained provider identity. Reconcile its original account.");
      return tx.productFeedDelivery.update({ where: { id: row.id }, data: { providerAccountId: verified.accountId, updatedAt: now() } });
    });
  }
  function lookupFor(row: ProductFeedDelivery): ProductFeedDeliveryLookup {
    const snapshot = snapshotFor(row), file = buildProductFeedFile(snapshot);
    return { reference: row.reference, accountId: snapshot.configuration.accountId, dataSourceId: snapshot.configuration.dataSourceId, versionId: row.id, manifestHash: row.snapshotHash, feedSha256: file.sha256 };
  }
  async function storeOutcome(claim: ProductFeedClaim, receipt: ProductFeedDeliveryReceipt) {
    return database.$transaction(async tx => {
      // Retain a confirmed remote fact even if permission or local values
      // changed while the outbound request was in flight.
      const row = await current(tx, claim, false, false); if (!row) return null;
      const at = now(), acceptedAt = new Date(receipt.acceptedAt);
      if (!row.outboundStartedAt || !productFeedReceiptMatches(receipt, lookupFor(row)) || acceptedAt.getTime() > at.getTime() + 300_000) throw new FeedWorkError("outcome_mismatch", "The returned feed outcome does not match the exact account, source and file. Check the provider before another update.");
      const saved = await tx.productFeedDelivery.update({ where: { id: row.id }, data: { status: "delivered", confirmedAt: acceptedAt, externalReference: receipt.deliveryId, failureCode: null, nextAction: null, leaseToken: null, leaseExpiresAt: null, healthStatus: "queued", healthRequestedAt: at, healthAttempts: 0, nextAttemptAt: at, updatedAt: at } });
      const source = snapshotFor(row).configuration;
      await tx.productFeedConfiguration.updateMany({ where: { id: row.configurationId, workspaceId: row.workspaceId, version: source.version, accountId: source.accountId, dataSourceId: source.dataSourceId, OR: [{ lastSuccessfulAt: null }, { lastSuccessfulAt: { lte: acceptedAt } }] }, data: { lastSuccessfulAt: acceptedAt, lastSuccessfulDeliveryId: row.id } });
      await event(tx, saved, "delivery_confirmed", "confirmed", at, { providerKey: row.providerKey, origin: row.origin, externalReference: receipt.deliveryId });
      return saved;
    });
  }
  async function reconcile(claim: ProductFeedClaim, provider: ProductFeedProvider) {
    const row = await authorised(claim, false); if (!row) return { id: claim.id, status: "lost" as const };
    const outcome = await providerCall(() => provider.findDelivery(lookupFor(row)), "unknown");
    if (outcome.outcome !== "found" || !productFeedReceiptMatches(outcome.receipt, lookupFor(row))) throw new FeedWorkError("outcome_not_established", "The original feed update could not be confirmed. Check its stable reference in the intended account; do not resend an uncertain replacement.");
    const saved = await storeOutcome(claim, outcome.receipt); if (!saved) return { id: claim.id, status: "lost" as const };
    await configuration.hooks?.afterOutcomeStored?.(saved);
    return { id: row.id, status: "delivered" as const };
  }
  async function beginSend(claim: ProductFeedClaim) {
    return database.$transaction(async tx => {
      const row = await current(tx, claim, true, true); if (!row) return null;
      if (row.outboundStartedAt && row.failureCode !== "provider_rejected") return null;
      if (!row.providerAccountId) throw new FeedWorkError("account_unverified", "Verify the intended provider account before sending the feed.");
      const at = now(), saved = await tx.productFeedDelivery.update({ where: { id: row.id }, data: { outboundStartedAt: row.outboundStartedAt ?? at, attemptedAt: at, failureCode: null, nextAction: null, leaseExpiresAt: new Date(at.getTime() + leaseMs), updatedAt: at } });
      await event(tx, saved, "delivery_started", "requested", at, { providerKey: row.providerKey, origin: row.origin });
      return saved;
    });
  }
  function validateHealth(row: ProductFeedDelivery, result: ProductFeedHealthResult) {
    const snapshot = snapshotFor(row), requested = [...snapshot.items.map(item => item.id), ...snapshot.removedIds];
    const at = new Date(result.checkedAt), seen = new Set<string>();
    if (result.accountId !== snapshot.configuration.accountId || result.dataSourceId !== snapshot.configuration.dataSourceId || !Number.isFinite(at.getTime()) || at.getTime() > now().getTime() + 300_000 || !Array.isArray(result.items) || result.items.length !== requested.length) throw new FeedWorkError("health_mismatch", "The provider health result does not cover this exact account, source and item selection.");
    for (const item of result.items) {
      if (!requested.includes(item.offerId) || seen.has(item.offerId) || !["pending", "approved", "disapproved", "removed"].includes(item.status) || !["available", "unavailable", "unknown"].includes(item.landingPage) || !["available", "unavailable", "unknown"].includes(item.image) || !Array.isArray(item.issueCodes) || item.issueCodes.length > 20 || item.issueCodes.some(code => typeof code !== "string" || !/^[a-z0-9_]{1,80}$/u.test(code))) throw new FeedWorkError("health_mismatch", "The provider returned an invalid item health result. Check Merchant Center for the current status.");
      seen.add(item.offerId);
    }
  }
  async function health(claim: ProductFeedClaim, provider: ProductFeedProvider) {
    const row = await authorised(claim, false); if (!row) return { id: claim.id, status: "lost" as const };
    if (!row.confirmedAt || !row.externalReference) throw new FeedWorkError("delivery_unconfirmed", "Confirm delivery before checking processed item status.");
    const snapshot = snapshotFor(row), result = await providerCall(() => provider.checkItems({ accountId: snapshot.configuration.accountId, dataSourceId: snapshot.configuration.dataSourceId, offerIds: [...snapshot.items.map(item => item.id), ...snapshot.removedIds] }), "temporary_before_send");
    validateHealth(row, result);
    return database.$transaction(async tx => {
      const saved = await current(tx, claim, false, false); if (!saved) return { id: claim.id, status: "lost" as const };
      const checkedAt = new Date(result.checkedAt), at = now();
      if (saved.healthCheckedAt && checkedAt < saved.healthCheckedAt) throw new FeedWorkError("stale_health", "The provider returned an older check. Preserve the newer confirmed observations and request a fresh status check.");
      for (const item of result.items) {
        const common = { workspaceId: row.workspaceId, deliveryId: row.id, feedItemId: item.offerId, reference: row.externalReference!, checkedAt, origin: row.origin, actorId: row.initiatorId, actorName: row.initiatorName };
        await tx.productFeedObservation.create({ data: { ...common, kind: "item_approval", status: item.status, code: item.issueCodes[0] ?? null, details: { issueCodes: item.issueCodes, nextAction: item.status === "disapproved" ? "Correct the affected item, review its source and refresh the feed." : item.status === "pending" ? "Wait for provider processing, then check the item again." : "" } } });
        for (const [kind, value] of [["product_url", item.landingPage], ["image_url", item.image]] as const) await tx.productFeedObservation.create({ data: { ...common, kind, status: value === "available" ? "pass" : value === "unavailable" ? "fail" : "not_checked", code: value === "unavailable" ? `${kind}_unavailable` : null, details: { nextAction: value === "unavailable" ? "Restore the public URL and check the exact approved item before refreshing its feed." : "" } } });
      }
      await tx.productFeedDelivery.update({ where: { id: row.id }, data: { healthStatus: "completed", healthCheckedAt: checkedAt, healthFailureCode: null, healthNextAction: null, leaseToken: null, leaseExpiresAt: null, updatedAt: at } });
      await event(tx, saved, "health_checked", "confirmed", at, { itemCount: result.items.length });
      return { id: row.id, status: "health_completed" as const };
    });
  }
  async function fail(claim: ProductFeedClaim, error: unknown, phase: "preflight" | "send" | "lookup" | "health"): Promise<ProcessResult> {
    return database.$transaction(async tx => {
      const row = await current(tx, claim, false, false); if (!row) return { id: claim.id, status: "lost" };
      const at = now(), temporary = error instanceof ProductFeedProviderError && error.kind === "temporary_before_send";
      const reason = error instanceof FeedWorkError ? error.code : error instanceof WorkspaceAccessError ? error.status === 403 ? "authority_lost" : "review_required" : temporary ? "provider_temporary" : "provider_failed";
      if (claim.mode === "health") {
        const retry = temporary && row.healthAttempts < maxAttempts;
        await tx.productFeedDelivery.update({ where: { id: row.id }, data: { healthStatus: retry ? "queued" : "failed", healthFailureCode: reason, healthNextAction: reason === "authority_lost" ? "The initiating owner no longer has access. An authorised owner must request a fresh check." : reason === "stale_health" ? "The provider returned an older check. Newer confirmed observations and the last successful delivery are retained. Request a fresh destination status check." : "The latest health check failed. Last confirmed delivery and item observations remain available; check the source and request another health check.", nextAttemptAt: new Date(at.getTime() + retryDelayMs), leaseToken: null, leaseExpiresAt: null, updatedAt: at } });
        await event(tx, row, "health_failed", "failed", at, { reason });
        return { id: row.id, status: retry ? "queued" : "health_failed" };
      }
      const rejected = phase === "send" && error instanceof ProductFeedProviderError && ["rejected", "temporary_before_send"].includes(error.kind), previouslyRejected = phase === "preflight" && row.failureCode === "provider_rejected";
      const unknown = Boolean(row.outboundStartedAt && !rejected && !previouslyRejected), retry = !unknown && !rejected && temporary && row.attempts < maxAttempts;
      const paused = !unknown && !retry && ["authority_lost", "review_required", "provider_unavailable", "account_permission", "account_mismatch", "account_unverified"].includes(reason);
      const status = unknown ? "needs_reconciliation" : retry ? "queued" : paused ? "paused" : "failed", code = rejected || previouslyRejected ? "provider_rejected" : reason;
      const nextAction = unknown ? "Check the original feed delivery in the intended account using its saved reference. Reconcile the outcome before sending another replacement; an unknown result never permits blind resubmission." : rejected || previouslyRejected ? "The previous provider request was confirmed not accepted. Resolve its account, source or item issue, then retry this same delivery." : paused ? "Review current owner access, account and exact approved source. Correct the blocker before retrying the saved delivery." : retry ? "The provider failed before a feed was sent. This same delivery will retry its preflight check." : "Check the intended account and retained feed source before explicitly retrying.";
      await tx.productFeedDelivery.update({ where: { id: row.id }, data: { status, failureCode: code, nextAction, nextAttemptAt: new Date(at.getTime() + retryDelayMs), leaseToken: null, leaseExpiresAt: null, updatedAt: at } });
      await event(tx, row, unknown ? "reconciliation_required" : "delivery_failed", unknown ? "unknown" : paused ? "held" : "failed", at, { reason, ...(previouslyRejected ? { previousRequestNotAccepted: true } : {}) });
      return { id: row.id, status };
    });
  }
  async function claim(): Promise<ProductFeedClaim | null> {
    const exists = await database.$transaction(async tx => (await tx.$queryRaw<{ available: boolean }[]>`SELECT to_regclass('public.product_feed_deliveries') IS NOT NULL AS available`)[0]?.available === true); if (!exists) return null;
    const at = now(), candidates = await database.productFeedDelivery.findMany({ where: { route: "integration", OR: [{ status: "queued", nextAttemptAt: { lte: at } }, { status: "running", leaseExpiresAt: { lte: at } }, { status: "delivered", healthStatus: "queued", nextAttemptAt: { lte: at } }, { status: "delivered", healthStatus: "running", leaseExpiresAt: { lte: at } }] }, select: { id: true, workspaceId: true }, orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }, { id: "asc" }], take: 50 });
    for (const candidate of candidates) {
      const selected = await database.$transaction(async tx => {
        await lockWorkspace(tx, candidate.workspaceId);
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM product_feed_deliveries WHERE id=${candidate.id}::uuid FOR UPDATE SKIP LOCKED`; if (!locked.length) return null;
        const row = await tx.productFeedDelivery.findUnique({ where: { id: candidate.id } }), at = now();
        if (!row || row.route !== "integration") return null;
        const dueDelivery = row.status === "queued" && row.nextAttemptAt <= at || row.status === "running" && Boolean(row.leaseExpiresAt && row.leaseExpiresAt <= at), dueHealth = row.status === "delivered" && (row.healthStatus === "queued" && row.nextAttemptAt <= at || row.healthStatus === "running" && Boolean(row.leaseExpiresAt && row.leaseExpiresAt <= at));
        if (!dueDelivery && !dueHealth) return null;
        const mode = dueHealth ? "health" as const : "delivery" as const, attempts = dueHealth ? row.healthAttempts : row.attempts;
        if (attempts >= maxAttempts) {
          if (dueHealth) await tx.productFeedDelivery.update({ where: { id: row.id }, data: { healthStatus: "failed", healthFailureCode: "attempts_exhausted", healthNextAction: "Automatic health checks are exhausted. Review the last confirmed facts and request another check.", leaseToken: null, leaseExpiresAt: null, updatedAt: at } });
          else { const rejected = row.failureCode === "provider_rejected", unknown = Boolean(row.outboundStartedAt && !rejected); await tx.productFeedDelivery.update({ where: { id: row.id }, data: { status: unknown ? "needs_reconciliation" : "failed", failureCode: rejected ? "provider_rejected" : "attempts_exhausted", nextAction: unknown ? "Checks are exhausted. Reconcile the saved provider reference; do not resend an uncertain feed replacement." : "Checks are exhausted. No new feed was accepted; correct the preflight issue and explicitly retry.", leaseToken: null, leaseExpiresAt: null, updatedAt: at } }); }
          await event(tx, row, dueHealth ? "health_exhausted" : "delivery_exhausted", !dueHealth && row.outboundStartedAt && row.failureCode !== "provider_rejected" ? "unknown" : "failed", at); return null;
        }
        const leaseToken = randomUUID();
        await tx.productFeedDelivery.update({ where: { id: row.id }, data: { ...(dueHealth ? { healthStatus: "running", healthAttempts: { increment: 1 } } : { status: "running", attempts: { increment: 1 } }), leaseToken, leaseExpiresAt: new Date(at.getTime() + leaseMs), updatedAt: at } });
        return { id: row.id, workspaceId: row.workspaceId, leaseToken, generation: row.generation, mode, reconcile: Boolean(row.outboundStartedAt && row.failureCode !== "provider_rejected") };
      });
      if (selected) return selected;
    }
    return null;
  }
  async function process(selected: ProductFeedClaim): Promise<ProcessResult> {
    let phase: "preflight" | "send" | "lookup" | "health" = "preflight";
    try {
      let row = await authorised(selected, selected.mode === "delivery" && !selected.reconcile); if (!row) return { id: selected.id, status: "lost" };
      if (selected.mode === "delivery" && !selected.reconcile && row.outboundStartedAt && row.failureCode !== "provider_rejected") return { id: selected.id, status: "lost" };
      const provider = providerFor(row); row = await providerAccount(selected, provider, row); if (!row) return { id: selected.id, status: "lost" };
      if (selected.mode === "health") { phase = "health"; return await health(selected, provider); }
      if (selected.reconcile) { phase = "lookup"; return await reconcile(selected, provider); }
      const snapshot = snapshotFor(row), file = buildProductFeedFile(snapshot);
      row = await beginSend(selected); if (!row) return { id: selected.id, status: "lost" };
      phase = "send";
      const sending = row, receipt = await providerCall(() => provider.deliver({ reference: sending.reference, workspaceId: sending.workspaceId, accountId: snapshot.configuration.accountId, dataSourceId: snapshot.configuration.dataSourceId, versionId: sending.id, manifestHash: sending.snapshotHash, feed: { bytes: file.bytes, sha256: file.sha256, contentType: "text/tab-separated-values" }, offerIds: snapshot.items.map(item => item.id), removedOfferIds: snapshot.removedIds }), "unknown");
      await configuration.hooks?.afterProviderAccepted?.(receipt);
      const saved = await storeOutcome(selected, receipt); if (!saved) return { id: selected.id, status: "lost" };
      await configuration.hooks?.afterOutcomeStored?.(saved);
      return { id: row.id, status: "delivered" };
    } catch (error) { if (error instanceof ProductFeedWorkerCrash) throw error; return fail(selected, error, phase); }
  }
  async function runOnce() {
    const selected = await claim(), results = selected ? [await process(selected)] : [];
    return { claimed: results.length, delivered: results.filter(r => r.status === "delivered").length, healthCompleted: results.filter(r => r.status === "health_completed").length, failed: results.filter(r => r.status === "failed" || r.status === "health_failed").length, results };
  }
  return { claim, process, runOnce };
}
