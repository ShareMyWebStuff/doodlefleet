import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient, MarketingEmailDelivery, MarketingEmailJob } from "@/generated/prisma/client";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { assertEmailSendAuthority } from "./access";
import type { MarketingEmailCrypto } from "./crypto";
import { assertEmailDeliveryCurrent, emailDeliveryEligibility, emailHash, emailJson, type EmailJobSnapshot } from "./data";
import { formatMarketingEmailSender, type EmailPurpose } from "./policy";
import { MarketingEmailProviderError, marketingEmailReceiptMatches, type MarketingEmailPayload, type MarketingEmailProvider, type MarketingEmailReceipt } from "./provider";

export type MarketingEmailClaim = { id: string; workspaceId: string; leaseToken: string; generation: number; reconcile: boolean };
export class MarketingEmailWorkerCrash extends Error { constructor() { super("Simulated marketing email worker interruption."); this.name = "MarketingEmailWorkerCrash"; } }
class EmailWorkError extends Error { constructor(readonly code: string, message: string) { super(message); } }
type DeliveryRow = MarketingEmailDelivery & { job: MarketingEmailJob };
type FrozenPayload = { payload: MarketingEmailPayload; scopeFingerprint: string };
type Result = { id: string; status: "sent" | "skipped" | "failed" | "queued" | "needs_reconciliation" | "lost" };
const actorFor = (row: DeliveryRow): WorkspaceActor => ({ id: row.job.initiatorId, role: "seller", emailVerified: true });
const knownNotSent = (row: MarketingEmailDelivery) => ["provider_rejected", "known_not_sent"].includes(row.failureCode ?? "");

export function createMarketingEmailWorker(configuration: {
  database: PrismaClient; crypto: MarketingEmailCrypto; baseURL: string; providers: readonly MarketingEmailProvider[]; fromAddress?: string;
  now?: () => Date; leaseMs?: number; retryDelayMs?: number; maxAttempts?: number; providerTimeoutMs?: number;
  hooks?: { afterIntentStored?: (row: MarketingEmailDelivery) => Promise<void>; beforeHandoff?: (row: MarketingEmailDelivery) => Promise<void>; afterProviderAccepted?: (receipt: MarketingEmailReceipt) => Promise<void> };
}) {
  const { database, crypto } = configuration, providers = [...configuration.providers], baseURL = new URL(configuration.baseURL);
  if (baseURL.username || baseURL.password || baseURL.search || baseURL.hash || baseURL.pathname !== "/" || baseURL.protocol !== "https:" && !(baseURL.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(baseURL.hostname))) throw new Error("Use a valid application origin for marketing email links.");
  const leaseMs = configuration.leaseMs ?? 120_000, retryDelayMs = configuration.retryDelayMs ?? 5000, maxAttempts = configuration.maxAttempts ?? 3, providerTimeoutMs = configuration.providerTimeoutMs ?? 25_000;
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 900_000 || !Number.isSafeInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > 300_000 || !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 3 || !Number.isSafeInteger(providerTimeoutMs) || providerTimeoutMs < 1 || providerTimeoutMs > 30_000 || new Set(providers.map(p => p.key)).size !== providers.length || providers.some(p => !Number.isSafeInteger(p.idempotencyWindowMs) || p.idempotencyWindowMs < 1 || p.idempotencyWindowMs > 23 * 3_600_000)) throw new Error("Use unique marketing providers and bounded leases, retries and idempotency windows.");
  function now() { const at = new Date(configuration.now?.() ?? new Date()); if (!Number.isFinite(at.getTime())) throw new Error("Use a valid marketing email worker clock."); return at; }
  async function providerCall<T>(work: () => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([work(), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new MarketingEmailProviderError("unknown", "provider_timeout")), providerTimeoutMs); })]); }
    finally { if (timer) clearTimeout(timer); }
  }
  async function event(tx: Prisma.TransactionClient, row: DeliveryRow, action: string, outcome: "requested" | "confirmed" | "failed" | "unknown" | "held", at: Date, details: Prisma.InputJsonObject = {}) {
    const requestKey = randomUUID();
    await tx.marketingEmailEvent.create({ data: { workspaceId: row.workspaceId, jobId: row.jobId, deliveryId: row.id, action, outcome, actorId: row.job.initiatorId, actorName: row.job.initiatorName, requestKey, fingerprint: emailHash({ deliveryId: row.id, generation: row.generation, action, outcome }), resultId: row.id, details, createdAt: at } });
    try { await appendGovernanceAudit(tx, { workspaceId: row.workspaceId, actor: { id: row.job.initiatorId, name: row.job.initiatorName }, action: `marketing_email_${action}`, subjectType: "marketing_email_delivery", subjectId: row.id, version: String(row.job.revision), outcome, at, requestKey }); }
    catch (error) { if (!(error instanceof WorkspaceAccessError) || error.status !== 403) throw error; }
  }
  async function refreshJob(tx: Prisma.TransactionClient, row: DeliveryRow, at: Date) {
    const states = await tx.marketingEmailDelivery.findMany({ where: { workspaceId: row.workspaceId, jobId: row.jobId }, select: { status: true } });
    const status = states.some(item => ["queued", "running"].includes(item.status)) ? "running" : states.some(item => item.status === "needs_reconciliation") ? "needs_reconciliation" : states.some(item => item.status === "failed") ? "failed" : "completed";
    await tx.marketingEmailJob.update({ where: { id: row.jobId }, data: { status, updatedAt: at } });
  }
  async function current(tx: Prisma.TransactionClient, claim: MarketingEmailClaim, authority = false) {
    await lockWorkspace(tx, claim.workspaceId);
    const row = await tx.marketingEmailDelivery.findUnique({ where: { id: claim.id }, include: { job: true } }), at = now();
    if (!row || row.workspaceId !== claim.workspaceId || row.status !== "running" || row.leaseToken !== claim.leaseToken || row.generation !== claim.generation || !row.leaseExpiresAt || row.leaseExpiresAt <= at) return null;
    const snapshot = row.job.snapshot as unknown as EmailJobSnapshot;
    if (row.erasedAt || row.job.workspaceId !== row.workspaceId || row.job.revisionId !== row.revisionId || snapshot.revisionId !== row.revisionId || emailHash(row.job.snapshot) !== row.job.snapshotHash) throw new EmailWorkError("invalid_delivery", "The retained marketing delivery needs an owner review.");
    if (authority) await assertEmailSendAuthority(tx, actorFor(row), row.workspaceId, snapshot.content.audienceId, row.purpose, at);
    return row;
  }
  function providerFor(row: DeliveryRow) {
    const provider = providers.find(p => p.key === row.job.providerKey && p.kind === row.job.origin);
    if (!provider) throw new EmailWorkError("provider_unavailable", "The original marketing email provider is unavailable. Configure its original route before retrying.");
    return provider;
  }
  function assertSenderConfiguration(row: DeliveryRow) {
    if (configuration.fromAddress === undefined) return;
    const configured = configuration.fromAddress.trim().match(/<([^<>]+)>$/u)?.[1] ?? configuration.fromAddress.trim();
    const content = (row.job.snapshot as unknown as EmailJobSnapshot).content;
    if (configured.toLowerCase() !== content.fromAddress.toLowerCase()) throw new EmailWorkError("sender_configuration_changed", "The configured sender address changed after this revision was approved. Review the intended sender before any new handoff.");
  }
  function frozen(row: DeliveryRow): FrozenPayload {
    const envelope = row.privatePayload as { ciphertext?: string } | null;
    if (!envelope || typeof envelope.ciphertext !== "string" || !row.payloadHash) throw new EmailWorkError("payload_unavailable", "The exact private delivery payload is unavailable. Reconcile this recipient before any further send.");
    let saved: FrozenPayload;
    try { saved = JSON.parse(crypto.decrypt(envelope.ciphertext, `delivery:${row.id}`)) as FrozenPayload; } catch { throw new EmailWorkError("payload_unavailable", "The exact private delivery payload could not be verified securely."); }
    if (!saved.payload || emailHash(saved.payload) !== row.payloadHash || !saved.scopeFingerprint) throw new EmailWorkError("payload_mismatch", "The original email payload failed its integrity check. Do not send a replacement.");
    return saved;
  }
  async function finishWithoutSend(tx: Prisma.TransactionClient, row: DeliveryRow, reason: string, at: Date, provenNoHandoff = false): Promise<Result> {
    const uncertain = Boolean(row.outboundStartedAt && !knownNotSent(row) && !provenNoHandoff);
    const status = uncertain ? "needs_reconciliation" : "skipped";
    await tx.marketingEmailDelivery.update({ where: { id: row.id }, data: { status, failureCode: uncertain ? "consent_changed_unknown" : row.outboundStartedAt ? "known_not_sent" : "recipient_ineligible", nextAction: uncertain ? "Consent changed after an uncertain prior handoff. No further email will be sent. Reconcile the existing provider outcome using the saved delivery reference." : "Recipient consent is no longer eligible for this approved segment. This delivery was skipped; transactional email permissions are unchanged.", leaseToken: null, leaseExpiresAt: null, updatedAt: at } });
    await event(tx, row, uncertain ? "recipient_outcome_held" : "recipient_skipped", uncertain ? "unknown" : "held", at, { reason });
    await refreshJob(tx, row, at);
    return { id: row.id, status };
  }
  async function prepare(claim: MarketingEmailClaim, provider: MarketingEmailProvider): Promise<{ row: DeliveryRow; saved: FrozenPayload } | Result> {
    return database.$transaction(async tx => {
      const row = await current(tx, claim, true); if (!row) return { id: claim.id, status: "lost" };
      const eligibility = await emailDeliveryEligibility(tx, row.workspaceId, row, now());
      if (!eligibility.eligible) return finishWithoutSend(tx, row, "consent_or_suppression_changed", now());
      if (row.privatePayload && row.payloadHash) {
        const saved = frozen(row); if (saved.scopeFingerprint !== provider.scopeFingerprint) throw new EmailWorkError("provider_scope_changed", "The provider credentials now identify a different configuration. Reconcile the original delivery without replaying it against a different account.");
        return { row, saved };
      }
      const checked = await assertEmailDeliveryCurrent(tx, actorFor(row), row.workspaceId, row, now());
      if (!checked.contact?.emailCiphertext) throw new EmailWorkError("recipient_unavailable", "The verified marketing recipient is unavailable.");
      const to = crypto.decrypt(checked.contact.emailCiphertext, `contact:${checked.contact.id}`), content = checked.snapshot.content;
      const token = crypto.signWithdrawal({ workspaceId: row.workspaceId, audienceId: content.audienceId, contactId: row.contactId, addressKey: row.addressKey, purpose: row.purpose as EmailPurpose });
      const unsubscribe = `${baseURL.origin}/email/unsubscribe#token=${encodeURIComponent(token)}`;
      const payload: MarketingEmailPayload = { from: formatMarketingEmailSender(content), to, subject: content.subject, text: `${content.body}\n\nSent by ${content.senderName} for ${checked.snapshot.audience.merchantName}.\nUnsubscribe from this marketing purpose: ${unsubscribe}\nOpening the link displays your preferences. Confirm withdrawal on that page.` };
      const saved: FrozenPayload = { payload, scopeFingerprint: provider.scopeFingerprint };
      const privatePayload = emailJson({ ciphertext: crypto.encrypt(JSON.stringify(saved), `delivery:${row.id}`) });
      const updated = await tx.marketingEmailDelivery.update({ where: { id: row.id }, data: { privatePayload, payloadHash: emailHash(payload), updatedAt: now() }, include: { job: true } });
      return { row: updated, saved };
    });
  }
  async function beginHandoff(claim: MarketingEmailClaim, provider: MarketingEmailProvider) {
    return database.$transaction(async tx => {
      const row = await current(tx, claim, true); if (!row) return null;
      const at = now(), eligibility = await emailDeliveryEligibility(tx, row.workspaceId, row, at);
      if (!eligibility.eligible) return finishWithoutSend(tx, row, "consent_or_suppression_changed", at);
      await assertEmailDeliveryCurrent(tx, actorFor(row), row.workspaceId, row, at);
      assertSenderConfiguration(row);
      if (row.outboundStartedAt && !knownNotSent(row) && !claim.reconcile) return null;
      if (row.outboundStartedAt && !knownNotSent(row) && (!row.idempotencyExpiresAt || row.idempotencyExpiresAt <= at)) throw new EmailWorkError("idempotency_expired", "The original provider deduplication window expired. Reconcile the existing outcome; do not send this recipient again.");
      const saved = frozen(row); if (saved.scopeFingerprint !== provider.scopeFingerprint) throw new EmailWorkError("provider_scope_changed", "The original provider configuration changed. Reconcile it before sending.");
      const expiry = row.outboundStartedAt && !knownNotSent(row) ? row.idempotencyExpiresAt! : new Date(at.getTime() + provider.idempotencyWindowMs);
      const updated = await tx.marketingEmailDelivery.update({ where: { id: row.id }, data: { outboundStartedAt: row.outboundStartedAt ?? at, idempotencyExpiresAt: expiry, attemptedAt: at, failureCode: null, nextAction: null, leaseExpiresAt: new Date(at.getTime() + Math.max(leaseMs, providerTimeoutMs + 5000)), updatedAt: at } });
      await event(tx, row, "handoff_requested", "requested", at);
      return { ...updated, job: row.job };
    });
  }
  async function handoff(claim: MarketingEmailClaim, provider: MarketingEmailProvider, onTransportStart: () => void) {
    // The durable payload and outbound fence have already committed. A shared
    // workspace lock orders a committed withdrawal against this final guard
    // and bounded provider handoff. No remote effect relies on this commit.
    return database.$transaction(async tx => {
      const row = await current(tx, claim, true); if (!row) return null;
      const eligibility = await emailDeliveryEligibility(tx, row.workspaceId, row, now());
      if (!eligibility.eligible) return { blocked: true as const };
      await assertEmailDeliveryCurrent(tx, actorFor(row), row.workspaceId, row, now());
      assertSenderConfiguration(row);
      if (!row.idempotencyExpiresAt || row.idempotencyExpiresAt <= now()) throw new EmailWorkError("idempotency_expired", "The provider deduplication window expired before handoff. Reconcile instead of sending again.");
      const saved = frozen(row); if (saved.scopeFingerprint !== provider.scopeFingerprint) throw new EmailWorkError("provider_scope_changed", "The provider account changed after review. Reconcile the original delivery.");
      return { receipt: await providerCall(() => { onTransportStart(); return provider.send({ reference: row.reference, idempotencyKey: row.reference, payloadHash: row.payloadHash!, payload: saved.payload }); }) };
    }, { timeout: providerTimeoutMs + 10_000, maxWait: providerTimeoutMs + 10_000 });
  }
  async function storeOutcome(claim: MarketingEmailClaim, receipt: MarketingEmailReceipt): Promise<Result> {
    return database.$transaction(async tx => {
      const row = await current(tx, claim); if (!row) return { id: claim.id, status: "lost" };
      const at = now();
      if (!row.outboundStartedAt || !row.payloadHash || !marketingEmailReceiptMatches(receipt, { reference: row.reference, payloadHash: row.payloadHash }) || new Date(receipt.acceptedAt).getTime() > at.getTime() + 300_000) throw new EmailWorkError("outcome_mismatch", "The provider result does not match this exact recipient delivery. Reconcile before another email.");
      await tx.marketingEmailDelivery.update({ where: { id: row.id }, data: { status: "sent", sentAt: new Date(receipt.acceptedAt), providerMessageId: receipt.messageId, failureCode: null, nextAction: null, leaseToken: null, leaseExpiresAt: null, updatedAt: at } });
      await event(tx, row, "provider_accepted", "confirmed", at, { providerMessageId: receipt.messageId, providerStatus: receipt.providerStatus });
      await refreshJob(tx, row, at);
      return { id: row.id, status: "sent" };
    });
  }
  async function fail(claim: MarketingEmailClaim, error: unknown, phase: "preflight" | "lookup" | "send", handoffStarted: boolean): Promise<Result> {
    return database.$transaction(async tx => {
      const row = await current(tx, claim); if (!row) return { id: claim.id, status: "lost" };
      const at = now(), rejected = !claim.reconcile && phase === "send" && error instanceof MarketingEmailProviderError && ["rejected", "temporary_before_send"].includes(error.kind), previousProof = !handoffStarted && knownNotSent(row), noHandoff = !claim.reconcile && !handoffStarted && Boolean(row.outboundStartedAt), unknown = claim.reconcile || Boolean(row.outboundStartedAt && !rejected && !previousProof && !noHandoff);
      const reason = error instanceof EmailWorkError ? error.code : error instanceof WorkspaceAccessError ? error.status === 403 ? "authority_lost" : "review_required" : "provider_failure";
      const canRetry = row.attempts < maxAttempts && (unknown ? Boolean(row.idempotencyExpiresAt && row.idempotencyExpiresAt > at) && !["authority_lost", "review_required", "idempotency_expired", "provider_scope_changed", "sender_configuration_changed"].includes(reason) : error instanceof MarketingEmailProviderError && error.kind === "temporary_before_send");
      const status = canRetry ? "queued" : unknown ? "needs_reconciliation" : "failed", code = rejected ? "provider_rejected" : previousProof ? row.failureCode! : noHandoff ? "known_not_sent" : reason;
      await tx.marketingEmailDelivery.update({ where: { id: row.id }, data: { status, failureCode: code, nextAction: unknown ? "The provider may already have accepted this email. Recovery uses the same immutable payload and key only while its original deduplication window remains valid and consent is still current; otherwise reconcile without sending again." : reason === "authority_lost" ? "The initiating actor no longer has the current audience-purpose send grant. An authorised owner must review this job." : "No message was confirmed accepted. Resolve the approved revision or provider issue, then retry this same recipient delivery.", leaseToken: null, leaseExpiresAt: null, nextAttemptAt: new Date(at.getTime() + retryDelayMs), updatedAt: at } });
      await event(tx, row, unknown ? "outcome_unknown" : "delivery_failed", unknown ? "unknown" : "failed", at, { reason });
      await refreshJob(tx, row, at);
      return { id: row.id, status };
    });
  }
  async function claim(): Promise<MarketingEmailClaim | null> {
    const exists = await database.$transaction(async tx => (await tx.$queryRaw<{ available: boolean }[]>`SELECT to_regclass('public.marketing_email_deliveries') IS NOT NULL AS available`)[0]?.available === true); if (!exists) return null;
    const at = now(), candidates = await database.marketingEmailDelivery.findMany({ where: { OR: [{ status: "queued", nextAttemptAt: { lte: at } }, { status: "running", leaseExpiresAt: { lte: at } }] }, select: { id: true, workspaceId: true }, orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }, { id: "asc" }], take: 50 });
    for (const candidate of candidates) {
      const selected = await database.$transaction(async tx => {
        await lockWorkspace(tx, candidate.workspaceId);
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM marketing_email_deliveries WHERE id=${candidate.id}::uuid FOR UPDATE SKIP LOCKED`; if (!locked.length) return null;
        const row = await tx.marketingEmailDelivery.findUnique({ where: { id: candidate.id }, include: { job: true } }), at = now();
        if (!row || !(row.status === "queued" && row.nextAttemptAt <= at || row.status === "running" && row.leaseExpiresAt && row.leaseExpiresAt <= at)) return null;
        if (row.attempts >= maxAttempts) { const unknown = Boolean(row.outboundStartedAt && !knownNotSent(row)); await tx.marketingEmailDelivery.update({ where: { id: row.id }, data: { status: unknown ? "needs_reconciliation" : "failed", failureCode: knownNotSent(row) ? row.failureCode : "attempts_exhausted", nextAction: unknown ? "Automatic recovery is exhausted. Reconcile the original provider reference without sending a new email." : "Automatic preflight checks are exhausted. Resolve the issue and explicitly retry this same delivery.", leaseToken: null, leaseExpiresAt: null, updatedAt: at } }); await event(tx, row, "retries_exhausted", unknown ? "unknown" : "failed", at); await refreshJob(tx, row, at); return null; }
        const leaseToken = randomUUID(); await tx.marketingEmailDelivery.update({ where: { id: row.id }, data: { status: "running", attempts: { increment: 1 }, leaseToken, leaseExpiresAt: new Date(at.getTime() + leaseMs), updatedAt: at } }); await tx.marketingEmailJob.update({ where: { id: row.jobId }, data: { status: "running", updatedAt: at } });
        return { id: row.id, workspaceId: row.workspaceId, leaseToken, generation: row.generation, reconcile: Boolean(row.outboundStartedAt && !knownNotSent(row)) };
      });
      if (selected) return selected;
    }
    return null;
  }
  async function process(selected: MarketingEmailClaim): Promise<Result> {
    let phase: "preflight" | "lookup" | "send" = "preflight";
    let handoffStarted = false;
    try {
      const initial = await database.$transaction(async tx => {
        const row = await current(tx, selected, true); if (!row) return null;
        const eligibility = await emailDeliveryEligibility(tx, row.workspaceId, row, now());
        return eligibility.eligible ? row : finishWithoutSend(tx, row, "consent_or_suppression_changed", now());
      });
      if (!initial) return { id: selected.id, status: "lost" }; if (!("job" in initial)) return initial;
      const provider = providerFor(initial), prepared = await prepare(selected, provider); if ("status" in prepared) return prepared;
      if (!selected.reconcile && prepared.row.outboundStartedAt && !knownNotSent(prepared.row)) return { id: selected.id, status: "lost" };
      if (selected.reconcile) {
        phase = "lookup";
        const found = await providerCall(() => provider.find({ reference: prepared.row.reference, payloadHash: prepared.row.payloadHash!, payload: prepared.saved.payload, providerMessageId: prepared.row.providerMessageId }));
        if (found.outcome === "found") return await storeOutcome(selected, found.receipt);
        if (!prepared.row.idempotencyExpiresAt || prepared.row.idempotencyExpiresAt <= now()) throw new EmailWorkError("idempotency_expired", "The existing outcome could not be confirmed before the provider deduplication window expired.");
      }
      phase = "preflight";
      const intent = await beginHandoff(selected, provider); if (!intent) return { id: selected.id, status: "lost" }; if (!("job" in intent)) return intent;
      await configuration.hooks?.afterIntentStored?.(intent);
      await configuration.hooks?.beforeHandoff?.(intent);
      phase = "send";
      const result = await handoff(selected, provider, () => { handoffStarted = true; }); if (!result) return { id: selected.id, status: "lost" };
      if ("blocked" in result) { return database.$transaction(async tx => { const row = await current(tx, selected); return row ? finishWithoutSend(tx, row, "consent_changed_before_handoff", now(), !selected.reconcile && !handoffStarted) : { id: selected.id, status: "lost" as const }; }); }
      await configuration.hooks?.afterProviderAccepted?.(result.receipt);
      return await storeOutcome(selected, result.receipt);
    } catch (error) { if (error instanceof MarketingEmailWorkerCrash) throw error; return fail(selected, error, phase, handoffStarted); }
  }
  async function runOnce() { const selected = await claim(), results = selected ? [await process(selected)] : []; return { claimed: results.length, sent: results.filter(r => r.status === "sent").length, skipped: results.filter(r => r.status === "skipped").length, failed: results.filter(r => r.status === "failed").length, results }; }
  return { claim, process, runOnce };
}
