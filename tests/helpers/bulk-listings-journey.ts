import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createBulkListingService } from "../../lib/bulk-listings/service";
import type { BulkListingDetail } from "../../lib/bulk-listings/policy";
import { bulkListingFixtureBase } from "./bulk-listings-fixtures";
import { bulkListingHttp } from "./bulk-listings-http";
import { setFixtureBulkListingService } from "./bulk-listings-runtime";

export async function createBulkListingFixture(baseURL?: string) {
  const fixture = await bulkListingFixtureBase(baseURL), service = createBulkListingService({ database: fixture.database.prisma, now: fixture.now });
  setFixtureBulkListingService(service);
  return { ...fixture, service, http: bulkListingHttp(fixture.owner, fixture.workspace.id, fixture.baseURL) };
}
export type CompleteBulkFixture = Awaited<ReturnType<typeof createBulkListingFixture>>;
export const batchConfirmation = (data: BulkListingDetail) => ({ fingerprint: data.batch.fingerprint, confirmed: true, requestKey: randomUUID() });
export async function previewBulk(fixture: CompleteBulkFixture, body: Record<string, unknown>) { return fixture.http.call<BulkListingDetail>("", "POST", { scope: "filtered", filters: { q: "Botanical", shopId: fixture.shopA.id }, mode: "local", changes: { description: "A considered botanical print for a warm, natural home." }, requestKey: randomUUID(), ...body }); }
export async function bulkAction(fixture: CompleteBulkFixture, data: BulkListingDetail, action: string, body: Record<string, unknown> = {}) { return fixture.http.call<BulkListingDetail>("[batchId]/" + action, "POST", { ...batchConfirmation(data), ...body }, fixture.owner, { batchId: data.batch.id }); }
export async function bulkRefresh(fixture: CompleteBulkFixture, data: BulkListingDetail) { return fixture.http.call<BulkListingDetail>("[batchId]", "GET", undefined, fixture.owner, { batchId: data.batch.id }); }

/** Normal authenticated application handlers carry every preview, owner
 * decision and execution. Evidence is limited to fixture IDs and counts. */
export async function executeBulkLocalJourney(fixture: CompleteBulkFixture) {
  const before = await previewBulk(fixture, {});
  assert.equal(before.items.length, 24);
  assert.equal(before.batch.scope, "filtered");
  assert.deepEqual(new Set(before.items.map((item) => item.listingId)), new Set(fixture.listings.map((item) => item.listing.id)));
  assert.ok(before.items.every((item) => item.shopId === fixture.shopA.id && item.shopName.includes("CosyHousePrints")));
  const custom = before.items.find((item) => item.listingId === fixture.listings[0].listing.id)!;
  assert.ok(custom.changes.some((field) => field.field === "description" && field.action === "preserved"));
  assert.ok(custom.exclusions.length > 0);
  const retained = custom.changes.find((field) => field.field === "description")!; assert.equal(retained.after, retained.before);
  const untouchedBeforeApproval = await fixture.library.get(fixture.owner, fixture.workspace.id, fixture.listings[2].listing.id);
  assert.equal(untouchedBeforeApproval.editor.description, "");
  const added = await fixture.extra();
  const staleId = fixture.listings[1].listing.id, newerText = "The merchant's newer description from a second tab.";
  await fixture.edit(staleId, { description: newerText });
  const approved = await bulkAction(fixture, before, "approve");
  assert.equal(approved.batch.approved, true);
  const result = await bulkAction(fixture, approved, "apply"), reopened = await bulkRefresh(fixture, result);
  assert.equal(reopened.items.length, 24);
  assert.ok(!reopened.items.some((item) => item.listingId === added.listing.id));
  assert.equal(reopened.items.find((item) => item.listingId === staleId)?.status, "requires_review");
  assert.equal(reopened.counts.applied, 22);
  assert.equal((await fixture.library.get(fixture.owner, fixture.workspace.id, staleId)).editor.description, newerText);
  assert.equal((await fixture.library.get(fixture.owner, fixture.workspace.id, fixture.listings[0].listing.id)).editor.description, fixture.listings[0].editor.description);
  assert.equal((await fixture.library.get(fixture.owner, fixture.workspace.id, added.listing.id)).editor.description, "");
  assert.equal((await fixture.library.get(fixture.owner, fixture.workspace.id, fixture.listings[2].listing.id)).editor.description, before.batch.changes.description);
  const afterRetry = await bulkAction(fixture, reopened, "retry");
  assert.equal(afterRetry.items.find((item) => item.listingId === staleId)?.status, "requires_review");
  assert.equal(afterRetry.counts.applied, 22);
  assert.equal(fixture.networkRequests(), 0);
  return { before, added, staleId, reopened: afterRetry, report: { mode: "fixture", savedSelection: 24, laterMatchingListingExcluded: true, customDescriptionPreserved: true, newerTabEditPreserved: true, applied: 22, requiresReview: 1, preservedOverrideExclusions: 1, refreshRetainsResults: true, marketplaceWrites: 0 } };
}
