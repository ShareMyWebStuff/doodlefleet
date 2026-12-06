import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { getDatabase } from "../../lib/db";
import { createEtsySyncService } from "../../lib/etsy-sync/service";
import type { EtsySyncWithSession } from "../../lib/etsy-sync/policy";
import type { EtsySyncCopyPatch, EtsySyncSession } from "../../lib/etsy/sync-provider";
import { EtsyPublishError } from "../../lib/etsy/publish-provider";
import { listingEditorActors } from "./listing-editor-fixtures";
import { renderFixtureStorage } from "./render-storage";
import { readyEtsySyncCatalogue, etsySyncConnectionFixture } from "./etsy-sync-fixtures";
import { createTestDatabase } from "./database";

/** Real account verification, consent, catalogue, media and PP026 sign-off.
 * Only provider transport and time are controlled; live requests are fenced. */
export async function createScheduledListingFixture(baseURL = "https://doodlefleet.example.test", initialTime = "2026-12-04T08:00:00Z") {
  const database = await createTestDatabase(), secret = randomBytes(48).toString("hex");
  const previous = Object.fromEntries(["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"].map((key) => [key, process.env[key]])), originalFetch = globalThis.fetch;
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  let closed = false, networkRequests = 0, instant = new Date(initialTime);
  async function close() { if (closed) return; closed = true; globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
  try {
    const people = await listingEditorActors(database, baseURL, secret), store = renderFixtureStorage(), now = () => new Date(instant);
    globalThis.fetch = async () => { networkRequests++; throw new Error("Scheduled listing fixtures never call live marketplaces, suppliers or email delivery."); };
    const context = { database: database.prisma, actor: people.owner, workspaceId: people.workspace.id, store, now }, retained = await readyEtsySyncCatalogue(context, people.shopA.id), sync = etsySyncConnectionFixture(context, retained.connection);
    const attempts: { listingId: string; field: string; at: string }[] = [], failures = new Map<string, { afterApply: boolean; kind: "retryable" | "outcome_unknown" }>();
    let beforePatch: (() => Promise<void>) | null = null;
    const withSession: EtsySyncWithSession = (actor, wid, shopId, expected, work, guard) => sync.withSession(actor, wid, shopId, expected, (session) => {
      const proxy: EtsySyncSession = { ...session, async patchCopy(id: string, patch: EtsySyncCopyPatch) {
        const run = beforePatch; beforePatch = null; await run?.();
        attempts.push({ listingId: id, field: patch.field, at: now().toISOString() }); const failure = failures.get(id); failures.delete(id);
        if (failure && !failure.afterApply) throw new EtsyPublishError(failure.kind, "sync_copy");
        const result = await session.patchCopy(id, patch);
        if (failure) throw new EtsyPublishError(failure.kind, "sync_copy"); return result;
      } };
      return work(proxy);
    }, guard);
    const checkConnection = (actor: Parameters<typeof sync.connection.assertSyncAllowed>[0], wid: string, shopId: string) => sync.connection.assertSyncAllowed(actor, wid, shopId);
    const synchronizer = createEtsySyncService({ database: database.prisma, withSession, checkConnection, now });
    let targetIndex = 0;
    async function target(title = "Kingfisher scheduled title") {
      const current = targetIndex++ === 0 ? retained : await retained.another("Kingfisher schedule fixture " + targetIndex), listingId = current.draft.listing.id;
      await synchronizer.prepare(people.owner, people.workspace.id, listingId, { requestKey: randomUUID() });
      const checked = await synchronizer.check(people.owner, people.workspace.id, listingId, { requestKey: randomUUID() }), field = checked.review!.fields.find((entry) => entry.field === "title")!; assert.ok(field);
      await synchronizer.saveLocal(people.owner, people.workspace.id, listingId, { reviewId: checked.review!.id, fingerprint: checked.review!.fingerprint, fieldKey: field.fieldKey, value: title, requestKey: randomUUID() });
      const reviewed = await retained.publication.get(people.owner, people.workspace.id, listingId), approved = await retained.publication.signoff(people.owner, people.workspace.id, listingId, { fingerprint: reviewed.fingerprint, requestKey: randomUUID(), note: "Exact approved title for a controlled-clock scheduling fixture." }); assert.ok(approved.currentApproval);
      return { listingId, externalListingId: checked.externalListingId, title, approved, initialTitle: String(field.remote) };
    }
    return { ...people, database, baseURL, store, now, setTime(value: string | Date) { instant = new Date(value); assert.ok(Number.isFinite(instant.getTime())); }, retained, sync, withSession, checkConnection, synchronizer, target, attempts, failures, fail(id: string, afterApply: boolean, kind: "retryable" | "outcome_unknown" = "outcome_unknown") { failures.set(id, { afterApply, kind }); }, beforePatch(work: () => Promise<void>) { beforePatch = work; }, networkRequests: () => networkRequests, close };
  } catch (error) { await close(); throw error; }
}
export type ScheduledListingFixture = Awaited<ReturnType<typeof createScheduledListingFixture>>;
