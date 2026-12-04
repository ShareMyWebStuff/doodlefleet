import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import type { DigitalFilePackDetail } from "../lib/digital-file-packs/policy";
import type { DigitalOrderDetail } from "../lib/digital-file-packs/delivery-policy";
import { resolveDigitalPackAtPurchase } from "../lib/digital-file-packs/data";
import { digitalPackJourneyFixture, executeDigitalPackJourney } from "./helpers/digital-file-pack-journey";
import { digitalHash } from "./helpers/digital-file-pack-fixtures";
import { packRoute, digitalOrderRoute, digitalHandoffRoute } from "./helpers/digital-file-pack-http";

register(new URL("./helpers/digital-file-pack-runtime-loader.mjs", import.meta.url));

test("PP049 preserves exact digital versions at purchase and separates mixed fulfilment through authenticated entry points", { timeout: 360_000 }, async (t) => {
  const fixture = await digitalPackJourneyFixture(); t.after(fixture.close);
  let journey!: Awaited<ReturnType<typeof executeDigitalPackJourney>>;
  await t.test("three approved Kingfisher files survive refresh, late imports retain version one and mixed replay creates one handoff and one physical submission", async () => {
    journey = await executeDigitalPackJourney(fixture);
    assert.deepEqual(journey.original.manifest.files.map((file) => file.size.family), ["A4", "2:3", "4:5"]);
    assert.equal(journey.original.number, 1); assert.equal(journey.second.number, 2);
    const digital = await fixture.digitalOrders.get(fixture.owner, fixture.workspace.id, journey.early.orderId), line = digital.lines[0];
    assert.equal(line.deliveries[0].kind, "manual_handoff"); assert.equal(line.deliveries[0].source, "merchant"); assert.equal(line.deliveries[0].reference, journey.handoff.reference);
    assert.equal(line.deliveries[0].actorName, "supplier-connection-owner"); assert.ok(line.deliveries[0].occurredAt); assert.ok(line.deliveries[0].createdAt);
  });
  await t.test("private manifest versions and downloaded bytes retain their original checksums after replacement", async () => {
    const original = await fixture.http.call<DigitalFilePackDetail>(packRoute + "/versions/[revisionId]", "GET", undefined, fixture.owner, { listingId: fixture.digitalListingId, revisionId: journey.original.id });
    assert.equal(original.current!.id, journey.original.id); assert.deepEqual(original.current!.manifest, journey.original.manifest);
    for (const file of journey.original.manifest.files) {
      const response = await fixture.http.response(packRoute + "/versions/[revisionId]/files/[itemId]", "GET", undefined, fixture.owner, { listingId: fixture.digitalListingId, revisionId: journey.original.id, itemId: file.id });
      assert.equal(response.status, 200); assert.equal(digitalHash(Buffer.from(await response.arrayBuffer())), file.checksum); assert.match(response.headers.get("cache-control") ?? "", /private.*no-store/u); assert.match(response.headers.get("content-disposition") ?? "", new RegExp(file.filename.replaceAll(".", "\\."), "u"));
    }
    const file = journey.original.manifest.files[2], purchased = await fixture.http.response("workspaces/[workspaceId]/orders/[orderId]/lines/[lineId]/digital-files/items/[itemId]", "GET", undefined, fixture.owner, { orderId: journey.early.orderId, lineId: journey.early.digitalLine.id, itemId: file.id });
    assert.equal(purchased.status, 200); assert.equal(digitalHash(Buffer.from(await purchased.arrayBuffer())), file.checksum);
  });
  await t.test("an incomplete draft saves without changing the effective version and the server blocks invalid release", async () => {
    const before = await fixture.get(), incomplete = await fixture.save(before.pack!.currentRevision, []);
    assert.equal(incomplete.current!.validation.valid, false); assert.ok(incomplete.current!.validation.issues.some((issue) => issue.code === "files_required")); assert.equal(incomplete.effective!.id, journey.second.id);
    const response = await fixture.http.response(packRoute + "/release", "POST", { revisionId: incomplete.current!.id, fingerprint: incomplete.current!.fingerprint, confirmed: true, requestKey: randomUUID() }, fixture.owner, { listingId: fixture.digitalListingId });
    assert.equal(response.status, 400); assert.equal((await fixture.get()).effective!.id, journey.second.id);
  });
  await t.test("the file-count and unsupported-format failures identify the saved file or rule and never release it", async () => {
    let current = await fixture.get(); const files = Array.from({ length: 6 }, (_, index) => ({ printApprovalId: fixture.a4.approvalId, filename: `Kingfisher-A4-${index + 1}.png` }));
    current = await fixture.save(current.pack!.currentRevision, files); assert.ok(current.current!.validation.issues.some((issue) => issue.code === "file_count"));
    let response = await fixture.http.response(packRoute + "/release", "POST", { revisionId: current.current!.id, fingerprint: current.current!.fingerprint, confirmed: true, requestKey: randomUUID() }, fixture.owner, { listingId: fixture.digitalListingId }); assert.equal(response.status, 400);
    current = await fixture.save(current.pack!.currentRevision, [{ printApprovalId: fixture.a4.approvalId, filename: "Kingfisher.tiff" }]);
    assert.ok(current.current!.validation.issues.some((issue) => issue.code === "format" && issue.message.includes("Kingfisher.tiff")));
    response = await fixture.http.response(packRoute + "/release", "POST", { revisionId: current.current!.id, fingerprint: current.current!.fingerprint, confirmed: true, requestKey: randomUUID() }, fixture.owner, { listingId: fixture.digitalListingId }); assert.equal(response.status, 400); assert.equal((await fixture.get()).effective!.id, journey.second.id);
  });
  await t.test("missing purchase-time files hold only the digital line and never require a physical address or supplier mapping", async () => {
    const old = await fixture.ingest("2026-12-03T07:15:00Z", false), ready = await fixture.readiness.get(fixture.owner, fixture.workspace.id, old.orderId);
    assert.equal(ready.address.status, "not_required"); assert.equal(ready.lines.length, 1); assert.deepEqual(ready.lines[0].blockers.map((item) => item.code), ["digital_pack"]);
    const detail = await fixture.digitalOrders.get(fixture.owner, fixture.workspace.id, old.orderId); assert.equal(detail.lines[0].binding?.revisionId, null); assert.equal(detail.lines[0].canRecordHandoff, false);
    await fixture.ingest("2026-12-03T07:15:00Z", false, old.raw); assert.equal((await fixture.digitalOrders.get(fixture.owner, fixture.workspace.id, old.orderId)).lines[0].binding?.revisionId, null);
    const handoff = await fixture.http.response(digitalHandoffRoute, "POST", { ...journey.handoff, requestKey: randomUUID(), reference: "MISSING-PACK-HANDOFF" }, fixture.owner, { orderId: old.orderId, lineId: old.digitalLine.id }); assert.ok([409, 404].includes(handoff.status));
  });
  await t.test("a digital pack hold leaves the mixed physical line eligible and changing digital history cannot repeat the supplier submission", async () => {
    const old = await fixture.ingest("2026-12-03T07:15:00Z");
    const ready = await fixture.readiness.saveBuyer(fixture.owner, fixture.workspace.id, old.orderId, { expectedEvidenceId: null, addressAvailability: "available", address: { name: "Fixture Buyer", firstLine: "1 Example Street", secondLine: "", city: "London", region: "", postalCode: "SW1A 1AA", countryIso: "GB" }, gift: { isGift: false, message: "", sender: "", instructions: "" }, personalisation: {}, reference: "Physical-only address for a mixed fixture with a missing digital pack.", requestKey: randomUUID() });
    assert.equal(ready.lines.find((line) => line.id === old.physicalLine!.id)!.ready, true); assert.deepEqual(ready.lines.find((line) => line.id === old.digitalLine.id)!.blockers.map((item) => item.code), ["digital_pack"]);
    const before = fixture.transport.submissions.length, review = await fixture.supplierOrders.review(fixture.owner, fixture.workspace.id, old.orderId); assert.equal(review.eligible, true, JSON.stringify(review.blockers));
    await fixture.supplierOrders.confirm(fixture.owner, fixture.workspace.id, old.orderId, { fingerprint: review.fingerprint, confirmed: true, requestKey: randomUUID() }); await fixture.supplierWorker().runOnce(); assert.equal(fixture.transport.submissions.length, before + 1); assert.equal(fixture.transport.submissions.at(-1)!.products.length, 1);
  });
  await t.test("another workspace and unauthorised accounts cannot retrieve packs, private files or record handoff evidence", async () => {
    const file = journey.original.manifest.files[0], params = { listingId: fixture.digitalListingId, revisionId: journey.original.id, itemId: file.id };
    for (const person of [fixture.stranger, fixture.admin, fixture.reviewer]) {
      const read = await fixture.http.response(packRoute, "GET", undefined, person, params); assert.ok([403, 404].includes(read.status));
      const bytes = await fixture.http.response(packRoute + "/versions/[revisionId]/files/[itemId]", "GET", undefined, person, params); assert.ok([403, 404].includes(bytes.status));
      const handoff = await fixture.http.response(digitalHandoffRoute, "POST", { ...journey.handoff, requestKey: randomUUID() }, person, { orderId: journey.early.orderId, lineId: journey.early.digitalLine.id }); assert.ok([403, 404].includes(handoff.status));
    }
    const foreign = await fixture.http.response(packRoute + "/versions/[revisionId]", "GET", undefined, fixture.stranger, { ...params, workspaceId: fixture.foreignWorkspace.id }); assert.ok([403, 404].includes(foreign.status));
    const unauthenticated = await fixture.http.response(digitalOrderRoute, "GET", undefined, null, { orderId: journey.early.orderId }); assert.equal(unauthenticated.status, 401);
    const wrongOrigin = await fixture.http.response(digitalHandoffRoute, "POST", { ...journey.handoff, requestKey: randomUUID() }, fixture.owner, { orderId: journey.early.orderId, lineId: journey.early.digitalLine.id }, "https://other.example.test"); assert.equal(wrongOrigin.status, 403);
    const unchanged = await fixture.http.call<DigitalOrderDetail>(digitalOrderRoute, "GET", undefined, fixture.owner, { orderId: journey.early.orderId }); assert.equal(unchanged.lines[0].deliveries.length, 1);
  });
  await t.test("a saved handoff reference cannot target a different line or silently change the recorded evidence", async () => {
    const changed = await fixture.http.response(digitalHandoffRoute, "POST", { ...journey.handoff, requestKey: randomUUID(), permissionReference: "Changed evidence must be reviewed separately." }, fixture.owner, { orderId: journey.early.orderId, lineId: journey.early.digitalLine.id }); assert.equal(changed.status, 409);
    const wrongVersion = await fixture.http.response(digitalHandoffRoute, "POST", { ...journey.handoff, requestKey: randomUUID(), revisionId: journey.second.id }, fixture.owner, { orderId: journey.early.orderId, lineId: journey.early.digitalLine.id }); assert.equal(wrongVersion.status, 409);
    assert.equal(fixture.networkRequests(), 0);
  });
  await t.test("a replacement cannot share an effective instant with the previous release or reinterpret an existing purchase", async () => {
    fixture.setTime("2026-12-03T12:00:00.000Z");
    const current = await fixture.get(), first = await fixture.release(await fixture.save(current.pack!.currentRevision)); assert.ok(first.effective);
    const prior = first.effective;
    const draft = await fixture.save(first.pack!.currentRevision, fixture.files.map((file) => ({ ...file, filename: file.filename.replace(".png", "-next.png") })));
    const rejected = await fixture.http.response(packRoute + "/release", "POST", { revisionId: draft.current!.id, fingerprint: draft.current!.fingerprint, confirmed: true, requestKey: randomUUID() }, fixture.owner, { listingId: fixture.digitalListingId });
    assert.equal(rejected.status, 409); assert.equal((await rejected.json()).field, "time");
    const resolve = (purchaseAt: string) => fixture.database.prisma.$transaction((tx) => resolveDigitalPackAtPurchase(tx, { workspaceId: fixture.workspace.id, listingId: fixture.digitalListingId, shopId: fixture.shopA.id, channel: "etsy", purchaseAt: new Date(purchaseAt) }));
    assert.equal((await resolve("2026-12-03T12:00:00.000Z"))!.id, prior.id);
    await fixture.release(first); // A retry of the same released version remains idempotent.
    assert.equal((await resolve("2026-12-03T12:00:00.000Z"))!.id, prior.id);
    fixture.setTime("2026-12-03T12:00:00.001Z"); const replacement = await fixture.release(draft); assert.ok(replacement.effective);
    assert.notEqual(replacement.effective.id, prior.id);
    assert.equal((await resolve("2026-12-03T12:00:00.000Z"))!.id, prior.id);
    assert.equal((await resolve("2026-12-03T12:00:00.001Z"))!.id, replacement.effective.id);
    assert.equal(fixture.networkRequests(), 0);
  });
});
