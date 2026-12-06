import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getDatabase } from "../../lib/db";
import { createEtsyPublishingService } from "../../lib/etsy-publishing/service";
import { createEtsyPublishingWorker } from "../../lib/etsy-publishing/worker";
import { createTestDatabase } from "./database";
import { supplierConnectionActors } from "./supplier-connection-fixtures";
import { renderFixtureStorage } from "./render-storage";
import { etsyPublishingConnectionFixture, readyEtsyPublishingDraft } from "./etsy-publishing-fixtures";

export const CONTENT_CALENDAR_FIXTURE_ORIGIN = "https://doodlefleet.example.test";
export const creativeChecksum = (bytes: Buffer | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Builds a genuine approved PP018 pack and a PP028 fixture-confirmed listing.
 * This never reads a deployment database or makes live provider requests. */
export async function createContentCalendarFixture(options: { migrateThrough?: string; baseURL?: string; withLiveListing?: boolean } = {}) {
  const database = await createTestDatabase(options), baseURL = options.baseURL ?? CONTENT_CALENDAR_FIXTURE_ORIGIN;
  const secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  let closed = false, networkRequests = 0, clock = new Date("2026-12-04T12:00:00.000Z");
  const now = () => new Date(clock);
  async function close() {
    if (closed) return; closed = true; globalThis.fetch = originalFetch;
    await getDatabase().$disconnect(); await database.close();
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
  try {
    const people = await supplierConnectionActors(database, baseURL, secret), store = renderFixtureStorage();
    await database.prisma.workspace.update({ where: { id: people.workspace.id }, data: { name: "CosyHousePrints" } });
    globalThis.fetch = async () => { networkRequests++; throw new Error("Content-calendar fixtures cannot contact external providers."); };
    const context = { database: database.prisma, actor: people.owner, workspaceId: people.workspace.id, store, now };
    let retained: Awaited<ReturnType<typeof readyEtsyPublishingDraft>> | null = null;
    let publicationFixture: Awaited<ReturnType<typeof etsyPublishingConnectionFixture>> | null = null;
    let published: Awaited<ReturnType<ReturnType<typeof createEtsyPublishingService>["get"]>> | null = null;
    if (options.withLiveListing !== false) {
      retained = await readyEtsyPublishingDraft(context, people.shopA.id);
      publicationFixture = await etsyPublishingConnectionFixture({ database: database.prisma, actor: people.owner, workspaceId: people.workspace.id, shopId: people.shopA.id, baseURL, now });
      const publishing = createEtsyPublishingService({ database: database.prisma, checkConnection: (actor, wid, shopId) => publicationFixture!.connection.assertPublishAllowed(actor, wid, shopId), now });
      const review = await publishing.review(people.owner, people.workspace.id, retained.draft.listing.id), approval = review.review.currentApproval;
      assert.ok(approval); assert.deepEqual(review.blockers, []);
      const queued = await publishing.enqueue(people.owner, people.workspace.id, retained.draft.listing.id, { signoffId: approval.id, fingerprint: approval.fingerprint, requestKey: randomUUID(), confirmed: true });
      const worker = createEtsyPublishingWorker({ database: database.prisma, storage: store.storage, withSession: publicationFixture.withSession, now, retryDelayMs: 0 });
      await worker.runOnce(); published = await publishing.get(people.owner, people.workspace.id, queued.job.id);
      assert.equal(published.job.status, "published"); assert.equal(published.job.remoteState, "active"); assert.ok(published.job.externalListingUrl); assert.ok(published.job.verifiedAt);
    }
    const providerCallsAtCalendarStart = publicationFixture?.remote.calls.length ?? 0;
    return { ...people, workspace: { ...people.workspace, name: "CosyHousePrints" }, database, store, baseURL, secret, now, context, retained, publicationFixture, published,
      tick(milliseconds = 1001) { clock = new Date(clock.getTime() + milliseconds); },
      setTime(value: string) { const at = new Date(value); assert.ok(Number.isFinite(at.getTime())); clock = at; },
      providerCallsAtCalendarStart, networkRequests: () => networkRequests,
      assertNoMarketingProviderCalls() { assert.equal(publicationFixture?.remote.calls.length ?? 0, providerCallsAtCalendarStart); assert.equal(networkRequests, 0); }, close,
    };
  } catch (error) { await close(); throw error; }
}
export type ContentCalendarFixture = Awaited<ReturnType<typeof createContentCalendarFixture>>;
