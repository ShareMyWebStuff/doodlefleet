import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient, SocialPublicationAttempt } from "@/generated/prisma/client";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { readContentCreative } from "@/lib/content-calendar/creative";
import { validateOffer } from "@/lib/content-calendar/time";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { lockWorkspace, WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { assertSocialPostingAuthority, socialTablesAvailable } from "./access";
import { assertPublicationCurrentInTransaction, publicPostUrl } from "./data";
import type { SocialPublicationSnapshot, SocialPublicationStatus } from "./policy";
import { SocialProviderError, socialReceiptMatches, type SocialPostLookup, type SocialPostReceipt, type SocialProviderAccount, type SocialPublicationProvider } from "./provider";

export type SocialPublicationClaim = { id: string; workspaceId: string; leaseToken: string; generation: number; reconcile: boolean };
export type SocialPublicationProcessResult = { id: string; status: SocialPublicationStatus | "lost" };
/** Test hook: leave the persisted claim/fence intact, like a process exiting. */
export class SocialPublicationWorkerCrash extends Error { constructor() { super("Simulated social worker interruption."); this.name = "SocialPublicationWorkerCrash"; } }
class WorkError extends Error { constructor(readonly code: string, message: string) { super(message); } }
const actorFor = (row: SocialPublicationAttempt): WorkspaceActor => ({ id: row.initiatedById, role: "seller", emailVerified: true });
const snapshotFor = (row: SocialPublicationAttempt) => row.snapshot as unknown as SocialPublicationSnapshot;
const eventHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function createSocialPublicationWorker(configuration: {
  database: PrismaClient; storage: ArtworkStorage; providers: readonly SocialPublicationProvider[];
  now?: () => Date; leaseMs?: number; retryDelayMs?: number; maxAttempts?: number; providerTimeoutMs?: number;
  hooks?: { afterProviderAccepted?: (receipt: SocialPostReceipt) => Promise<void>; afterOutcomeStored?: (attempt: SocialPublicationAttempt) => Promise<void> };
}) {
  const { database, storage } = configuration, providers = [...configuration.providers];
  const leaseMs = configuration.leaseMs ?? 120_000, retryDelayMs = configuration.retryDelayMs ?? 5000, maxAttempts = configuration.maxAttempts ?? 3, providerTimeoutMs = configuration.providerTimeoutMs ?? 30_000;
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 900_000 || !Number.isSafeInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > 300_000 || !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 3 || !Number.isSafeInteger(providerTimeoutMs) || providerTimeoutMs < 1 || providerTimeoutMs > 60_000 || new Set(providers.map((provider) => provider.key)).size !== providers.length) throw new Error("Use unique social adapters and bounded leases/retries.");
  function now() { const value = new Date(configuration.now?.() ?? new Date()); if (!Number.isFinite(value.getTime())) throw new Error("Use a valid social worker clock."); return value; }
  async function providerCall<T>(work: () => Promise<T>, outcome: "temporary_before_send" | "unknown"): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([work(), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new SocialProviderError(outcome, "provider_timeout")), providerTimeoutMs); })]); }
    finally { if (timer) clearTimeout(timer); }
  }

  async function event(tx: Prisma.TransactionClient, row: SocialPublicationAttempt, action: string, outcome: "requested" | "confirmed" | "failed" | "unknown" | "held", at: Date, details: Prisma.InputJsonObject = {}) {
    const requestKey = randomUUID();
    await tx.socialPostEvent.create({ data: { workspaceId: row.workspaceId, attemptId: row.id, action, actorId: row.initiatedById, actorName: row.initiatedByName, outcome, requestKey, requestFingerprint: eventHash({ id: row.id, generation: row.generation, action, outcome }), resultId: row.id, details, createdAt: at } });
    // An in-flight provider write may return after revocation. Its confirmed
    // facts must survive even though the original actor cannot start new work.
    // The social history always retains that initiating actor. Do not weaken
    // the existing Activity permission guard to manufacture another identity.
    try { await appendGovernanceAudit(tx, { workspaceId: row.workspaceId, actor: { id: row.initiatedById, name: row.initiatedByName }, action: `social_${action}`, subjectType: "social_publication", subjectId: row.id, version: String(row.revision), outcome, at, requestKey }); }
    catch (error) { if (!(error instanceof WorkspaceAccessError) || error.status !== 403) throw error; }
  }
  async function current(tx: Prisma.TransactionClient, claim: SocialPublicationClaim, authority: boolean, exactRevision: boolean) {
    await lockWorkspace(tx, claim.workspaceId);
    const row = await tx.socialPublicationAttempt.findUnique({ where: { id: claim.id } }), at = now();
    if (!row || row.workspaceId !== claim.workspaceId || row.status !== "running" || row.leaseToken !== claim.leaseToken || row.generation !== claim.generation || !row.leaseExpiresAt || row.leaseExpiresAt <= at) return null;
    const snapshot = snapshotFor(row);
    if (row.route !== "integration" || snapshot.entryId !== row.entryId || snapshot.entryRevisionId !== row.entryRevisionId || snapshot.revision !== row.revision) throw new WorkError("invalid_attempt", "The saved publication identity needs an owner review.");
    if (authority) await assertSocialPostingAuthority(tx, actorFor(row), row.workspaceId, snapshot.channel, snapshot.account, at);
    if (exactRevision) await assertPublicationCurrentInTransaction(tx, actorFor(row), row.workspaceId, row, at, { execution: true });
    return row;
  }
  async function authorised(claim: SocialPublicationClaim, exactRevision: boolean) { return database.$transaction((tx) => current(tx, claim, true, exactRevision)); }
  function providerFor(row: SocialPublicationAttempt) {
    const snapshot = snapshotFor(row), provider = providers.find((item) => item.key === row.providerKey && item.supports(snapshot.channel));
    if (!provider || provider.kind !== row.evidenceOrigin) throw new WorkError("provider_unavailable", "No permitted adapter is configured for this publication route. An owner must review its account and route.");
    return provider;
  }
  async function providerAccount(claim: SocialPublicationClaim, provider: SocialPublicationProvider, row: SocialPublicationAttempt) {
    const snapshot = snapshotFor(row);
    let account: SocialProviderAccount;
    try { account = await providerCall(() => provider.authorize({ workspaceId: row.workspaceId, actorId: row.initiatedById, channel: snapshot.channel, account: snapshot.account, accountOwner: snapshot.accountOwner, providerAccountId: row.providerAccountId }), "temporary_before_send"); }
    catch (error) { if (error instanceof SocialProviderError && error.kind === "temporary_before_send") throw error; throw new WorkError("account_permission", "The provider could not confirm current publishing and outcome-read permissions for the intended account. Reconnect or resolve its permission before retrying."); }
    if (!account || typeof account.accountId !== "string" || !account.accountId || account.accountId.length > 500 || /[\s\u0000-\u001f\u007f]/u.test(account.accountId) || typeof account.accountName !== "string" || !account.accountName.trim() || account.canPublish !== true || account.canReadOutcome !== true || row.providerAccountId !== null && account.accountId !== row.providerAccountId) throw new WorkError("account_mismatch", "The authorised provider account differs from the publication's intended account. Resolve the account mismatch before any new post.");
    if (row.providerAccountId !== null) return row;
    // The attempt already exists before even this permission read. Resolve its
    // intended label to a verified provider identity once, then freeze that ID.
    // A future adapter response can never silently retarget the original job.
    return database.$transaction(async (tx) => {
      const saved = await current(tx, claim, true, true); if (!saved) return null;
      if (saved.providerAccountId !== null) { if (saved.providerAccountId !== account.accountId) throw new WorkError("account_mismatch", "A different account now owns this saved publication. Reconcile it before any new post."); return saved; }
      if (saved.outboundStartedAt) throw new WorkError("account_unverified", "An attempted publication has no retained provider account. Reconcile the original account before any further operation.");
      const at = now(), bound = await tx.socialPublicationAttempt.update({ where: { id: saved.id }, data: { providerAccountId: account.accountId, updatedAt: at } });
      await event(tx, bound, "account_verified", "confirmed", at, { providerKey: provider.key, providerAccountId: account.accountId, evidenceOrigin: provider.kind });
      return bound;
    });
  }
  function lookupFor(row: SocialPublicationAttempt): SocialPostLookup {
    const snapshot = snapshotFor(row);
    return { reference: row.externalReference, accountId: row.providerAccountId!, channel: snapshot.channel, expected: { creativeSha256: snapshot.creative.sha256, copy: snapshot.copy, altText: snapshot.altText, destinationUrl: snapshot.destination.url } };
  }
  async function storeOutcome(claim: SocialPublicationClaim, receipt: SocialPostReceipt) {
    return database.$transaction(async (tx) => {
      // This is evidence retention, not another outbound operation. Preserve
      // the real outcome if a revision or grant changed while the call ran.
      const row = await current(tx, claim, false, false); if (!row) return null;
      if (!row.outboundStartedAt || !socialReceiptMatches(receipt, lookupFor(row)) || new Date(receipt.publishedAt).getTime() > now().getTime() + 300_000) throw new WorkError("outcome_mismatch", "The provider outcome does not match the exact intended post. Check that account before any further action.");
      const at = now(), snapshot = snapshotFor(row), publishedAt = new Date(receipt.publishedAt), url = publicPostUrl(snapshot.channel, receipt.url);
      const outsideOffer = Boolean(snapshot.content.offer && validateOffer(snapshot.content.offer.validFrom, snapshot.content.offer.validUntil, publishedAt).length);
      const saved = await tx.socialPublicationAttempt.update({ where: { id: row.id }, data: { status: "published", providerPostId: receipt.id, publicPostUrl: url, publishedAt, confirmedAt: at, failureCode: outsideOffer ? "outside_approved_offer" : null, nextAction: outsideOffer ? "The existing post was published outside the approved offer period. Review and correct the post on the intended account; record the follow-up without creating a second post." : null, nextAttemptAt: null, leaseToken: null, leaseExpiresAt: null, updatedAt: at } });
      await event(tx, saved, "publication_confirmed", "confirmed", at, { providerPostId: receipt.id, providerKey: row.providerKey, evidenceOrigin: row.evidenceOrigin, outsideApprovedOffer: outsideOffer });
      if (outsideOffer) await event(tx, saved, "publication_offer_warning", "held", at, { reason: "outside_approved_offer" });
      return saved;
    });
  }
  async function needsReconciliation(claim: SocialPublicationClaim, reason: string) {
    return database.$transaction(async (tx) => {
      const row = await current(tx, claim, false, false); if (!row) return { id: claim.id, status: "lost" as const };
      const at = now(); await tx.socialPublicationAttempt.update({ where: { id: row.id }, data: { status: "needs_reconciliation", failureCode: reason, nextAction: "Check the existing post on the intended account using this publication reference. Record the confirmed existing post, or request another outcome check. Do not create another post while this outcome is uncertain.", nextAttemptAt: null, leaseToken: null, leaseExpiresAt: null, updatedAt: at } });
      await event(tx, row, "reconciliation_required", "unknown", at, { reason });
      return { id: row.id, status: "needs_reconciliation" as const };
    });
  }
  async function findExisting(claim: SocialPublicationClaim, provider: SocialPublicationProvider, row: SocialPublicationAttempt) {
    const refreshed = await authorised(claim, false); if (!refreshed) return { id: claim.id, status: "lost" as const };
    const result = await providerCall(() => provider.findPost(lookupFor(refreshed)), "unknown");
    if (result.outcome !== "found" || !socialReceiptMatches(result.post, lookupFor(refreshed))) return needsReconciliation(claim, result.outcome === "not_found" ? "outcome_not_established" : "outcome_unknown");
    const saved = await storeOutcome(claim, result.post); if (!saved) return { id: claim.id, status: "lost" as const };
    await configuration.hooks?.afterOutcomeStored?.(saved);
    return { id: row.id, status: "published" as const };
  }
  async function beginCreate(claim: SocialPublicationClaim) {
    return database.$transaction(async (tx) => {
      const row = await current(tx, claim, true, true); if (!row) return null;
      // A repeated delivery of the same claim cannot race a second create.
      // Only a proven rejected create permits a later explicit retry.
      if (row.outboundStartedAt && row.failureCode !== "provider_rejected") return null;
      if (!row.providerAccountId) throw new WorkError("account_unverified", "Verify this publication's intended provider account before sending.");
      const at = now(), saved = await tx.socialPublicationAttempt.update({ where: { id: row.id }, data: { outboundStartedAt: row.outboundStartedAt ?? at, attemptedAt: at, failureCode: null, nextAction: null, leaseExpiresAt: new Date(at.getTime() + leaseMs), updatedAt: at } });
      await event(tx, saved, "publication_started", "requested", at, { providerKey: row.providerKey, evidenceOrigin: row.evidenceOrigin });
      return saved;
    });
  }
  async function failure(claim: SocialPublicationClaim, error: unknown, phase: "preflight" | "create" | "lookup") {
    return database.$transaction(async (tx) => {
      const row = await current(tx, claim, false, false); if (!row) return { id: claim.id, status: "lost" as const };
      const outbound = Boolean(row.outboundStartedAt), at = now();
      const rejected = phase === "create" && error instanceof SocialProviderError && ["rejected", "temporary_before_send"].includes(error.kind);
      // The sticky outbound fence can belong to an earlier rejected request.
      // A preflight failure sends nothing, so it cannot erase that evidence or
      // turn a safe explicit retry into an unrecoverable unknown outcome.
      const previouslyRejected = phase === "preflight" && outbound && row.failureCode === "provider_rejected";
      const provenPreSend = error instanceof SocialProviderError && error.kind === "temporary_before_send";
      const unknown = outbound && !rejected && !previouslyRejected;
      const code = rejected ? "provider_rejected" : error instanceof WorkError ? error.code : error instanceof WorkspaceAccessError ? error.status === 403 ? "authority_lost" : error.status === 503 ? "creative_unavailable" : "review_required" : unknown ? "outcome_unknown" : provenPreSend ? "preflight_temporary" : "publication_failed";
      const temporary = (!outbound || previouslyRejected) && provenPreSend && row.attempts < maxAttempts;
      const paused = !unknown && !temporary && ["authority_lost", "provider_unavailable", "account_permission", "account_mismatch", "account_unverified", "review_required"].includes(code);
      const status = unknown ? "needs_reconciliation" : temporary ? "queued" : paused ? "paused" : "failed";
      const nextAction = unknown ? `${error instanceof WorkError ? error.message + " " : code === "authority_lost" ? "The initiating operator no longer has posting authority. Restore its exact channel/account grant or reconcile manually. " : ""}The post may already exist. Check the intended account using the saved reference before retrying. An unknown result never permits another create request.` : rejected ? "The provider confirmed that no post was created. Correct its rejection and retry this same publication attempt." : error instanceof WorkError ? error.message : code === "authority_lost" ? "The initiating operator no longer has current posting authority. The owner must restore the exact channel/account grant or reconcile an existing post." : code === "review_required" ? "The approved revision, destination, account, source or offer is no longer eligible. Open the calendar entry and resolve the blocker before resuming." : code === "creative_unavailable" ? "The exact approved creative cannot be verified. Restore its retained file before retrying this attempt." : temporary ? "The provider failed before sending. This same attempt will retry its preflight check." : "The publication could not complete safely. Review its account and saved attempt before retrying.";
      await tx.socialPublicationAttempt.update({ where: { id: row.id }, data: { status, failureCode: previouslyRejected ? "provider_rejected" : code, nextAction: previouslyRejected ? `${nextAction} The earlier provider request was confirmed not created; this preflight check sent no new post.` : nextAction, nextAttemptAt: temporary ? new Date(at.getTime() + Math.min(retryDelayMs * 2 ** Math.max(0, row.attempts - 1), 300_000)) : null, leaseToken: null, leaseExpiresAt: null, updatedAt: at } });
      await event(tx, row, unknown ? "reconciliation_required" : "publication_failed", unknown ? "unknown" : paused ? "held" : "failed", at, { reason: code, ...(previouslyRejected ? { previousRequestNotCreated: true } : {}) });
      return { id: row.id, status: status as SocialPublicationStatus };
    });
  }
  async function claim(): Promise<SocialPublicationClaim | null> {
    if (!await database.$transaction((tx) => socialTablesAvailable(tx))) return null;
    const at = now(), candidates = await database.socialPublicationAttempt.findMany({ where: { route: "integration", OR: [{ status: "queued", scheduledAt: { lte: at }, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: at } }] }, { status: "running", leaseExpiresAt: { lte: at } }] }, select: { id: true, workspaceId: true }, orderBy: [{ scheduledAt: "asc" }, { createdAt: "asc" }, { id: "asc" }], take: 50 });
    for (const candidate of candidates) {
      const selected = await database.$transaction(async (tx) => {
        await lockWorkspace(tx, candidate.workspaceId);
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM social_publication_attempts WHERE id=${candidate.id}::uuid FOR UPDATE SKIP LOCKED`; if (!locked.length) return null;
        const row = await tx.socialPublicationAttempt.findUnique({ where: { id: candidate.id } }), checked = now();
        if (!row || row.route !== "integration" || !(row.status === "queued" && row.scheduledAt <= checked && (!row.nextAttemptAt || row.nextAttemptAt <= checked) || row.status === "running" && row.leaseExpiresAt && row.leaseExpiresAt <= checked)) return null;
        if (row.attempts >= maxAttempts) { const previouslyRejected = row.failureCode === "provider_rejected", unknown = Boolean(row.outboundStartedAt && !previouslyRejected); await tx.socialPublicationAttempt.update({ where: { id: row.id }, data: { status: unknown ? "needs_reconciliation" : "failed", failureCode: previouslyRejected ? "provider_rejected" : "attempts_exhausted", nextAction: previouslyRejected ? "Automatic preflight checks are exhausted. The earlier provider request was confirmed not created. Resolve the account or approval issue, then explicitly retry this same saved publication." : "Automatic checks are exhausted. Review this same saved publication and its intended account before explicitly retrying or reconciling it.", leaseToken: null, leaseExpiresAt: null, updatedAt: checked } }); await event(tx, row, "attempts_exhausted", unknown ? "unknown" : "failed", checked, previouslyRejected ? { previousRequestNotCreated: true } : {}); return null; }
        const leaseToken = randomUUID(); await tx.socialPublicationAttempt.update({ where: { id: row.id }, data: { status: "running", leaseToken, leaseExpiresAt: new Date(checked.getTime() + leaseMs), attempts: { increment: 1 }, updatedAt: checked } });
        return { id: row.id, workspaceId: row.workspaceId, leaseToken, generation: row.generation, reconcile: Boolean(row.outboundStartedAt && row.failureCode !== "provider_rejected") };
      });
      if (selected) return selected;
    }
    return null;
  }
  async function process(selected: SocialPublicationClaim): Promise<SocialPublicationProcessResult> {
    let phase: "preflight" | "create" | "lookup" = "preflight";
    try {
      let row = await authorised(selected, !selected.reconcile); if (!row) return { id: selected.id, status: "lost" };
      if (!selected.reconcile && row.outboundStartedAt && row.failureCode !== "provider_rejected") return { id: selected.id, status: "lost" };
      const provider = providerFor(row); row = await providerAccount(selected, provider, row); if (!row) return { id: selected.id, status: "lost" };
      if (selected.reconcile) { phase = "lookup"; return await findExisting(selected, provider, row); }
      const snapshot = snapshotFor(row), bytes = await readContentCreative(storage, snapshot.creative);
      row = await beginCreate(selected); if (!row) return { id: selected.id, status: "lost" };
      phase = "create";
      const sending = row;
      const receipt = await providerCall(() => provider.createPost({ reference: sending.externalReference, workspaceId: sending.workspaceId, accountId: sending.providerAccountId!, channel: snapshot.channel, creative: { bytes, sha256: snapshot.creative.sha256, contentType: "image/png" }, copy: snapshot.copy, altText: snapshot.altText, destinationUrl: snapshot.destination.url, scheduledAt: snapshot.scheduledAt }), "unknown");
      await configuration.hooks?.afterProviderAccepted?.(receipt);
      const saved = await storeOutcome(selected, receipt); if (!saved) return { id: selected.id, status: "lost" };
      await configuration.hooks?.afterOutcomeStored?.(saved);
      return { id: selected.id, status: "published" };
    } catch (error) { if (error instanceof SocialPublicationWorkerCrash) throw error; return failure(selected, error, phase); }
  }
  async function runOnce() {
    const selected = await claim(), results = selected ? [await process(selected)] : [];
    return { claimed: results.length, published: results.filter((result) => result.status === "published").length, completed: results.filter((result) => result.status === "published").length, failed: results.filter((result) => result.status === "failed").length, queued: results.filter((result) => result.status === "queued").length, paused: results.filter((result) => result.status === "paused").length, needsReconciliation: results.filter((result) => result.status === "needs_reconciliation").length, lost: results.filter((result) => result.status === "lost").length, results };
  }
  return { claim, process, runOnce };
}
