import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createBulkListingService } from "../../lib/bulk-listings/service";
import { createBulkRemoteAdapter } from "../../lib/bulk-listings/remote";
import { WorkspaceAccessError, type WorkspaceActor } from "../../lib/workspaces/access";
import { createEtsySyncService } from "../../lib/etsy-sync/service";
import { createEtsySyncWorker } from "../../lib/etsy-sync/worker";
import { EtsyPublishError } from "../../lib/etsy/publish-provider";
import type { EtsySyncCopyPatch, EtsySyncSession } from "../../lib/etsy/sync-provider";
import type { EtsySyncWithSession } from "../../lib/etsy-sync/policy";
import type { BulkLaunchCheck } from "../../lib/bulk-listings/gate";
import { readyEtsySyncCatalogue, etsySyncConnectionFixture } from "./etsy-sync-fixtures";
import { setFixtureBulkListingService } from "./bulk-listings-runtime";
import { bulkAction, bulkRefresh, previewBulk, type CompleteBulkFixture } from "./bulk-listings-journey";

/** All authorised shop identities, media, approved prices and current sign-offs
 * are genuine application records. Only Etsy transport and the explicit
 * rehearsal launch-gate dependency are local fixtures. No client flag can
 * bypass production launch authority. */
export async function prepareBulkRemoteFixture(fixture: CompleteBulkFixture) {
  const context = { database: fixture.database.prisma, actor: fixture.owner, workspaceId: fixture.workspace.id, store: fixture.store, now: fixture.now }, retained = await readyEtsySyncCatalogue(context, fixture.shopA.id), sync = etsySyncConnectionFixture(context, retained.connection);
  const failures = new Map<string, { afterApply: boolean; kind: "retryable" | "outcome_unknown" }>(), attempts: { listingId: string; field: string }[] = [];
  const withSession: EtsySyncWithSession = (actor, wid, shopId, expected, work, beforeRequest) => sync.withSession(actor, wid, shopId, expected, (session) => {
    const proxy: EtsySyncSession = { ...session, async patchCopy(id: string, patch: EtsySyncCopyPatch) {
      attempts.push({ listingId: id, field: patch.field }); const failure = failures.get(id); failures.delete(id);
      if (failure && !failure.afterApply) throw new EtsyPublishError(failure.kind, "sync_copy");
      const result = await session.patchCopy(id, patch);
      if (failure) throw new EtsyPublishError(failure.kind, "sync_copy"); return result;
    } };
    return work(proxy);
  }, beforeRequest);
  const synchronizer = createEtsySyncService({ database: fixture.database.prisma, withSession, checkConnection: (actor, wid, shopId) => sync.connection.assertSyncAllowed(actor, wid, shopId), now: fixture.now });
  let allowed = true, gateChecks = 0;
  const launchCheck: BulkLaunchCheck = async (_tx, access, shopId) => { gateChecks++; assert.equal(access.id, fixture.workspace.id); assert.equal(shopId, fixture.shopA.id); if (!allowed) throw new WorkspaceAccessError(409, "Fixture launch gate blocks bulk expansion until its critical issue is resolved."); };
  const adapterConfiguration = { database: fixture.database.prisma, withSession, checkConnection: (actor: WorkspaceActor, wid: string, shopId: string) => sync.connection.assertSyncAllowed(actor, wid, shopId), now: fixture.now };
  const adapter = createBulkRemoteAdapter({ ...adapterConfiguration, launchCheck }), service = createBulkListingService({ database: fixture.database.prisma, remote: adapter, now: fixture.now });
  setFixtureBulkListingService(service);
  async function propose(target: typeof retained.draft, description: string) {
    const id = target.listing.id;
    await synchronizer.prepare(fixture.owner, fixture.workspace.id, id, { requestKey: randomUUID() });
    const checked = await synchronizer.check(fixture.owner, fixture.workspace.id, id, { requestKey: randomUUID() }), field = checked.review!.fields.find((item) => item.field === "description")!; assert.ok(field);
    await synchronizer.saveLocal(fixture.owner, fixture.workspace.id, id, { reviewId: checked.review!.id, fingerprint: checked.review!.fingerprint, fieldKey: field.fieldKey, value: description, requestKey: randomUUID() });
    const reviewed = await retained.publication.get(fixture.owner, fixture.workspace.id, id);
    const approved = await retained.publication.signoff(fixture.owner, fixture.workspace.id, id, { fingerprint: reviewed.fingerprint, requestKey: randomUUID(), note: "Owner approves the exact local wording for the PP046 fixture update." }); assert.ok(approved.currentApproval);
    return { listingId: id, externalListingId: checked.externalListingId, description };
  }
  const second = await retained.another("Kingfisher confirmed failure fixture"), third = await retained.another("Kingfisher uncertain response fixture");
  const targets = [await propose(retained.draft, "Kingfisher first owner-approved bulk description."), await propose(second.draft, "Kingfisher second owner-approved bulk description."), await propose(third.draft, "Kingfisher third owner-approved bulk description.")];
  function worker(defaultGate = false) { return createEtsySyncWorker({ database: fixture.database.prisma, withSession, now: fixture.now, retryDelayMs: 0, ...(defaultGate ? {} : { bulkLaunchCheck: launchCheck }) }); }
  async function drain(defaultGate = false) { let claimed = 0; const runner = worker(defaultGate); for (let pass = 0; pass < 15; pass++) { const result = await runner.runOnce(); claimed += result.claimed; if (!result.claimed) return claimed; } throw new Error("The fixture queue did not become idle within its bound."); }
  return { retained, sync, synchronizer, service, withSession, targets, attempts, launchCheck, adapterConfiguration, drain, fail(id: string, afterApply: boolean, kind: "retryable" | "outcome_unknown" = afterApply ? "outcome_unknown" : "retryable") { failures.set(id, { afterApply, kind }); }, setLaunchAllowed(value: boolean) { allowed = value; }, gateChecks: () => gateChecks, installDefaultGate() { const blocked = createBulkListingService({ database: fixture.database.prisma, remote: createBulkRemoteAdapter(adapterConfiguration), now: fixture.now }); setFixtureBulkListingService(blocked); return blocked; } };
}

/** Repeatable fixture-provider recovery through the production HTTP handlers. */
export async function executeBulkRemoteRecovery(fixture: CompleteBulkFixture) {
  const remote = await prepareBulkRemoteFixture(fixture), listingIds = remote.targets.map((target) => target.listingId);
  const preview = await previewBulk(fixture, { scope: "selected", listingIds, mode: "etsy", fields: ["description"], changes: undefined });
  assert.ok(preview.items.every((item) => item.exclusions.length === 0), "All three fixture listings have exact publication approval and an explicitly injected rehearsal launch check.");
  const approved = await bulkAction(fixture, preview, "approve");
  remote.fail(remote.targets[1].externalListingId, false); remote.fail(remote.targets[2].externalListingId, true);
  await bulkAction(fixture, approved, "apply"); await remote.drain(); const partial = await bulkRefresh(fixture, approved);
  assert.deepEqual(partial.items.map((item) => item.status), ["applied", "failed", "uncertain"]);
  const attempts = remote.attempts.filter((item) => item.listingId === remote.targets[0].externalListingId).length, uncertainAttempts = remote.attempts.filter((item) => item.listingId === remote.targets[2].externalListingId).length;
  await bulkAction(fixture, partial, "retry"); await remote.drain(); const retried = await bulkRefresh(fixture, partial);
  assert.deepEqual(retried.items.map((item) => item.status), ["applied", "applied", "uncertain"]);
  await bulkAction(fixture, retried, "reconcile"); const recovered = await bulkRefresh(fixture, retried);
  assert.ok(recovered.items.every((item) => item.status === "applied"));
  assert.equal(remote.attempts.filter((item) => item.listingId === remote.targets[0].externalListingId).length, attempts);
  assert.equal(remote.attempts.filter((item) => item.listingId === remote.targets[2].externalListingId).length, uncertainAttempts);
  assert.ok(recovered.items.every((item) => item.syncJobId === partial.items.find((before) => before.id === item.id)?.syncJobId));
  return { remote, preview, recovered, report: { provider: "fixture", launchAuthority: "trusted server-only rehearsal dependency; production still requires current PP030/045 sign-off", listings: 3, firstPass: { applied: 1, failed: 1, uncertain: 1 }, confirmedFailureRetried: true, timeoutRecoveredByReadback: true, successfulListingNotWrittenTwice: true, originalChildJobIdsRetained: true, finalApplied: 3 } };
}
