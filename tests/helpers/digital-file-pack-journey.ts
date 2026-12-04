import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createSupplierTrackingService } from "../../lib/supplier-tracking/service";
import type { DigitalFilePackDetail } from "../../lib/digital-file-packs/policy";
import { createDigitalFilePackFixture } from "./digital-file-pack-fixtures";
import { digitalPackHttp, packRoute, digitalOrderRoute, digitalHandoffRoute } from "./digital-file-pack-http";
import { setFixtureDigitalFilePackServices } from "./digital-file-pack-runtime";

export async function digitalPackJourneyFixture(baseURL?: string) {
  const fixture = await createDigitalFilePackFixture(baseURL); setFixtureDigitalFilePackServices(fixture.packs, fixture.digitalOrders);
  const http = digitalPackHttp(fixture.owner, fixture.workspace.id, fixture.baseURL);
  async function get() { return http.call<DigitalFilePackDetail>(packRoute, "GET", undefined, fixture.owner, { listingId: fixture.digitalListingId }); }
  async function save(expectedVersion: number, files = fixture.files, changes: Record<string, unknown> = {}) { return http.call<DigitalFilePackDetail>(packRoute, "PATCH", { expectedVersion, shopId: fixture.shopA.id, channel: "etsy", files, requestKey: randomUUID(), ...changes }, fixture.owner, { listingId: fixture.digitalListingId }); }
  async function release(data: DigitalFilePackDetail, changes: Record<string, unknown> = {}) { assert.ok(data.current); return http.call<DigitalFilePackDetail>(packRoute + "/release", "POST", { revisionId: data.current.id, fingerprint: data.current.fingerprint, requestKey: randomUUID(), confirmed: true, ...changes }, fixture.owner, { listingId: fixture.digitalListingId }); }
  return { ...fixture, http, get, save, release };
}
export type DigitalPackJourneyFixture = Awaited<ReturnType<typeof digitalPackJourneyFixture>>;

/** Normal authenticated entry points for packs and manual handoff, with the
 * actual ingestion and supplier workers over strictly local transports. */
export async function executeDigitalPackJourney(fixture: DigitalPackJourneyFixture) {
  fixture.setTime("2026-12-03T07:30:00Z");
  const missingReview = await fixture.publication.get(fixture.owner, fixture.workspace.id, fixture.digitalListingId); assert.ok(missingReview.validation.blocking.some((issue) => issue.code === "etsy_digital_files_required"));
  const first = await fixture.release(await fixture.save(0)); assert.ok(first.effective); assert.equal(first.effective.manifest.files.length, 3);
  const firstReview = await fixture.publication.get(fixture.owner, fixture.workspace.id, fixture.digitalListingId); assert.equal(firstReview.snapshot.digitalFiles?.revisionId, first.effective.id); assert.equal(firstReview.validation.blocking.some((issue) => issue.code.startsWith("etsy_digital_")), false);
  const original = first.effective, originalHashes = original.manifest.files.map((file) => file.checksum);
  const refreshed = await fixture.get(); assert.equal(refreshed.effective?.id, original.id); assert.deepEqual(refreshed.effective?.manifest.files.map((file) => file.checksum), originalHashes);
  fixture.setTime("2026-12-03T10:00:00Z"); const replacement = await fixture.approvedFile("4:5", 0.1), revisedFiles = [...fixture.files.slice(0, 2), { printApprovalId: replacement.approvalId, filename: "Kingfisher-4x5-v2.png" }];
  const second = await fixture.release(await fixture.save(first.pack!.currentRevision, revisedFiles)); assert.ok(second.effective); assert.notEqual(second.effective.id, original.id); assert.equal(second.effective.manifest.files[0].checksum, originalHashes[0]); assert.notEqual(second.effective.manifest.files[2].checksum, originalHashes[2]);
  const secondReview = await fixture.publication.get(fixture.owner, fixture.workspace.id, fixture.digitalListingId); assert.equal(secondReview.snapshot.digitalFiles?.revisionId, second.effective.id); assert.notEqual(secondReview.fingerprint, firstReview.fingerprint);
  fixture.setTime("2026-12-03T12:00:00Z");
  const early = await fixture.ingest("2026-12-03T08:00:00Z"), late = await fixture.ingest("2026-12-03T11:00:00Z", false);
  const earlyDigital = await fixture.digitalOrders.get(fixture.owner, fixture.workspace.id, early.orderId), lateDigital = await fixture.digitalOrders.get(fixture.owner, fixture.workspace.id, late.orderId);
  const earlyLine = earlyDigital.lines.find((line) => line.lineId === early.digitalLine.id)!, lateLine = lateDigital.lines.find((line) => line.lineId === late.digitalLine.id)!;
  assert.ok(earlyLine); assert.ok(lateLine);
  // These are intentionally asserted from the returned source records, not the
  // current editor pack: imported-late receipts must retain the older version.
  assert.equal(earlyLine.binding?.revisionId, original.id); assert.deepEqual(earlyLine.binding?.manifest.files.map((file) => file.checksum), originalHashes); assert.equal(lateLine.binding?.revisionId, second.effective.id);
  const handoff = { requestKey: randomUUID(), revisionId: original.id, channel: "etsy_manual", reference: "PP049-MANUAL-HANDOFF-1", permissionReference: "Merchant recorded a permitted manual Etsy file handoff; fixture only, no message sent.", occurredAt: fixture.now().toISOString(), confirmed: true };
  await fixture.readiness.saveBuyer(fixture.owner, fixture.workspace.id, early.orderId, { expectedEvidenceId: null, addressAvailability: "available", address: { name: "Fixture Buyer", firstLine: "1 Example Street", secondLine: "", city: "London", region: "", postalCode: "SW1A 1AA", countryIso: "GB" }, gift: { isGift: false, message: "", sender: "", instructions: "" }, personalisation: {}, reference: "Fixture recipient address recorded for the physical A3 framed print only.", requestKey: randomUUID() });
  let review = await fixture.supplierOrders.review(fixture.owner, fixture.workspace.id, early.orderId); assert.equal(review.eligible, true, JSON.stringify(review.blockers)); assert.equal(review.lines.length, 1); assert.equal(review.lines[0].lineId, early.physicalLine!.id);
  review = await fixture.supplierOrders.confirm(fixture.owner, fixture.workspace.id, early.orderId, { fingerprint: review.fingerprint, requestKey: randomUUID(), confirmed: true });
  await Promise.all([fixture.http.call(digitalHandoffRoute, "POST", handoff, fixture.owner, { orderId: early.orderId, lineId: early.digitalLine.id }), fixture.http.call(digitalHandoffRoute, "POST", handoff, fixture.owner, { orderId: early.orderId, lineId: early.digitalLine.id })]);
  const recorded = await fixture.http.call<Awaited<ReturnType<typeof fixture.digitalOrders.get>>>(digitalOrderRoute, "GET", undefined, fixture.owner, { orderId: early.orderId });
  const delivery = recorded.lines.find((line) => line.lineId === early.digitalLine.id)!; assert.equal(delivery.deliveries.length, 1);
  await fixture.supplierWorker().runOnce();
  assert.equal(fixture.transport.submissions.length, 1); assert.equal(fixture.transport.submissions[0].products.length, 1); assert.equal(fixture.transport.submissions[0].products[0].size, "A3"); assert.equal(fixture.transport.submissions[0].products[0].type, "Frame"); assert.equal(fixture.transport.submissions[0].products[0].variant, "Oak"); assert.ok(fixture.supplierFiles.every((file) => file.lineId === early.physicalLine!.id));
  const tracking = createSupplierTrackingService({ database: fixture.database.prisma, now: fixture.now });
  const tracked = await tracking.recordParcel(fixture.owner, fixture.workspace.id, early.orderId, { expectedRevision: 0, reference: "PP049-PHYSICAL-PARCEL", stage: "dispatched", carrier: "Royal Mail", tracking: "PP049-FIXTURE-TRACKING", scope: [{ lineId: early.physicalLine!.id, quantity: 1 }], source: "external_confirmation", checkedAt: fixture.now().toISOString(), evidence: "Fixture external dispatch evidence applies only to the framed print; no buyer notification sent.", confirmed: true, requestKey: randomUUID() });
  assert.equal(tracked.lines.length, 1); assert.equal(tracked.lines[0].lineId, early.physicalLine!.id); assert.ok(tracked.parcels[0].blockers.some((blocker) => blocker.code === "mixed_digital_receipt")); assert.equal(tracked.parcels[0].eligible, false);
  assert.equal(await fixture.database.prisma.etsyDispatchIntent.count({ where: { orderId: early.orderId } }), 0);
  await fixture.ingest("2026-12-03T08:00:00Z", true, early.raw); await fixture.supplierWorker().runOnce();
  const replayed = await fixture.digitalOrders.get(fixture.owner, fixture.workspace.id, early.orderId), replayedLine = replayed.lines.find((line) => line.lineId === early.digitalLine.id)!;
  assert.equal(replayedLine.deliveries.length, 1); assert.equal(replayedLine.binding?.revisionId, original.id); assert.equal(fixture.transport.submissions.length, 1);
  assert.equal(fixture.networkRequests(), 0);
  return { original, second: second.effective, early, late, handoff, report: { provider: "fixture", firstPackFiles: 3, families: original.manifest.files.map((file) => file.size.family), purchaseTimeOriginalVersionPreserved: true, originalChecksums: originalHashes, replacementChecksum: second.effective.manifest.files[2].checksum, latePurchaseUsesReplacement: true, digitalDeliveryRecords: 1, digitalEvidence: "manual_handoff_files_available", supplierSubmissions: 1, supplierProducts: 1, supplierSize: "A3", supplierType: "Frame", supplierVariant: "Oak", mixedReceiptDispatchHeld: true, digitalDispatchNotifications: 0, receiptReplayDuplicates: 0, liveNetworkRequests: fixture.networkRequests() } };
}
