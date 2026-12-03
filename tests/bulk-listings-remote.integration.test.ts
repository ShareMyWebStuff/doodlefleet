import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { batchConfirmation, bulkAction, bulkRefresh, createBulkListingFixture, previewBulk } from "./helpers/bulk-listings-journey";
import { prepareBulkRemoteFixture } from "./helpers/bulk-listings-remote-fixture";

register(new URL("./helpers/bulk-listings-runtime-loader.mjs", import.meta.url));

test("PP046 Etsy bulk work reuses saved PP029 jobs, reconciles uncertainty and rechecks launch authority", { timeout: 300_000 }, async (t) => {
  const fixture = await createBulkListingFixture(); t.after(fixture.close);
  const remote = await prepareBulkRemoteFixture(fixture), ids = remote.targets.map((target) => target.listingId);
  let partial!: Awaited<ReturnType<typeof previewBulk>>;
  await t.test("a saved remote batch previews exact approved changes and records success, known failure and unknown outcome independently", async () => {
    const writesBefore = remote.sync.remote.writes.length;
    const preview = await previewBulk(fixture, { scope: "selected", listingIds: ids, mode: "etsy", fields: ["description"], changes: undefined });
    assert.equal(remote.sync.remote.writes.length, writesBefore); assert.equal(preview.items.length, 3);
    assert.ok(preview.items.every((item) => item.changes.some((field) => field.field === "description" && field.before !== field.after)));
    assert.ok(preview.items.every((item) => item.exclusions.length === 0), JSON.stringify(preview.items.map((item) => item.exclusions)));
    const approved = await bulkAction(fixture, preview, "approve");
    remote.fail(remote.targets[1].externalListingId, false); remote.fail(remote.targets[2].externalListingId, true);
    await bulkAction(fixture, approved, "apply"); await remote.drain(); partial = await bulkRefresh(fixture, approved);
    assert.equal(partial.items.find((item) => item.listingId === ids[0])?.status, "applied");
    assert.equal(partial.items.find((item) => item.listingId === ids[1])?.status, "failed");
    assert.equal(partial.items.find((item) => item.listingId === ids[2])?.status, "uncertain");
    assert.ok(partial.items.every((item) => item.syncJobId));
  });
  await t.test("retry touches only the confirmed failure; reconcile reads the timed-out accepted update without another successful write", async () => {
    const successfulAttempts = remote.attempts.filter((item) => item.listingId === remote.targets[0].externalListingId).length, uncertainAttempts = remote.attempts.filter((item) => item.listingId === remote.targets[2].externalListingId).length, childIds = new Map(partial.items.map((item) => [item.listingId, item.syncJobId]));
    await bulkAction(fixture, partial, "retry"); await remote.drain(); const retried = await bulkRefresh(fixture, partial);
    assert.equal(retried.items.find((item) => item.listingId === ids[1])?.status, "applied");
    assert.equal(retried.items.find((item) => item.listingId === ids[2])?.status, "uncertain");
    await bulkAction(fixture, retried, "reconcile"); await remote.drain(); const recovered = await bulkRefresh(fixture, partial);
    assert.ok(recovered.items.every((item) => item.status === "applied"));
    assert.ok(recovered.items.every((item) => item.syncJobId === childIds.get(item.listingId)));
    assert.equal(remote.attempts.filter((item) => item.listingId === remote.targets[0].externalListingId).length, successfulAttempts);
    assert.equal(remote.attempts.filter((item) => item.listingId === remote.targets[2].externalListingId).length, uncertainAttempts);
    assert.ok(recovered.events.length > 0);
    for (const target of remote.targets) assert.equal(remote.sync.remote.snapshot(target.externalListingId).listing.description, target.description);
    const first = recovered.items.find((item) => item.listingId === ids[0])!;
    assert.ok(first.syncHref?.includes(first.syncJobId!));
    assert.ok(first.changes.find((field) => field.field === "description")?.before);
    partial = recovered;
  });
  await t.test("a confirmed success offers a fresh corrective preview while retaining its previous remote value and reference", async () => {
    const item = partial.items.find((entry) => entry.listingId === ids[0])!, before = item.changes.find((field) => field.field === "description")!.before;
    const correction = await fixture.http.call<typeof partial>("[batchId]/correct", "POST", { itemId: item.id, fingerprint: partial.batch.fingerprint, requestKey: randomUUID() }, fixture.owner, { batchId: partial.batch.id });
    assert.equal(correction.batch.mode, "local"); assert.equal(correction.batch.approved, false); assert.equal(correction.items.length, 1); assert.equal(correction.items[0].listingId, ids[0]);
    assert.equal(correction.items[0].changes.find((field) => field.field === "description")?.after, before);
    assert.equal((await bulkRefresh(fixture, partial)).items.find((entry) => entry.id === item.id)?.status, "applied");
    assert.equal(remote.sync.remote.snapshot(remote.targets[0].externalListingId).listing.description, remote.targets[0].description);
    assert.ok(correction.events.some((event) => JSON.stringify(event.details).includes(partial.batch.id)));
  });
  await t.test("a launch hold raised after queueing is rechecked by the existing worker before any Etsy write", async () => {
    await fixture.edit(ids[0], { description: "Owner-approved queued wording held before external execution." });
    const review = await remote.retained.publication.get(fixture.owner, fixture.workspace.id, ids[0]); await remote.retained.publication.signoff(fixture.owner, fixture.workspace.id, ids[0], { fingerprint: review.fingerprint, requestKey: randomUUID(), note: "Exact queued fixture wording approval." });
    const preview = await previewBulk(fixture, { scope: "selected", listingIds: [ids[0]], mode: "etsy", fields: ["description"], changes: undefined }), approved = await bulkAction(fixture, preview, "approve");
    await bulkAction(fixture, approved, "apply"); const writesBefore = remote.sync.remote.writes.length, attemptsBefore = remote.attempts.length, checksBefore = remote.gateChecks();
    remote.setLaunchAllowed(false); await remote.drain(); const blocked = await bulkRefresh(fixture, preview);
    assert.notEqual(blocked.items[0].status, "applied"); assert.match(JSON.stringify(blocked.items[0]), /launch|critical|expansion/iu);
    assert.equal(remote.sync.remote.writes.length, writesBefore); assert.equal(remote.attempts.length, attemptsBefore); assert.ok(remote.gateChecks() > checksBefore);
    remote.setLaunchAllowed(true);
  });
  await t.test("an unresolved timeout is read back before it becomes eligible for a deliberate retry", async () => {
    await fixture.edit(ids[1], { description: "A new exact description after an inconclusive supplier transport timeout." });
    const review = await remote.retained.publication.get(fixture.owner, fixture.workspace.id, ids[1]); await remote.retained.publication.signoff(fixture.owner, fixture.workspace.id, ids[1], { fingerprint: review.fingerprint, requestKey: randomUUID(), note: "Exact fixture approval before the uncertain no-apply result." });
    const preview = await previewBulk(fixture, { scope: "selected", listingIds: [ids[1]], mode: "etsy", fields: ["description"], changes: undefined }), approved = await bulkAction(fixture, preview, "approve"), writesBefore = remote.sync.remote.writes.length;
    remote.fail(remote.targets[1].externalListingId, false, "outcome_unknown"); await bulkAction(fixture, approved, "apply"); await remote.drain();
    const uncertain = await bulkRefresh(fixture, approved); assert.equal(uncertain.items[0].status, "uncertain");
    await bulkAction(fixture, uncertain, "retry"); assert.equal(remote.sync.remote.writes.length, writesBefore);
    const checked = await bulkAction(fixture, uncertain, "reconcile"); assert.equal(checked.items[0].status, "failed"); assert.equal(remote.sync.remote.writes.length, writesBefore);
    await bulkAction(fixture, checked, "retry"); await remote.drain(); assert.equal((await bulkRefresh(fixture, preview)).items[0].status, "applied"); assert.equal(remote.sync.remote.writes.length, writesBefore + 1);
  });
  await t.test("the production-default launch gate blocks a new remote batch without a signed-off pilot", async () => {
    await fixture.edit(ids[0], { description: "A later approved wording waiting for launch readiness." });
    const reviewed = await remote.retained.publication.get(fixture.owner, fixture.workspace.id, ids[0]); await remote.retained.publication.signoff(fixture.owner, fixture.workspace.id, ids[0], { fingerprint: reviewed.fingerprint, requestKey: randomUUID(), note: "Owner approves this exact fixture wording, separate from launch readiness." });
    remote.installDefaultGate();
    const writesBefore = remote.sync.remote.writes.length, attemptsBefore = remote.attempts.length;
    const preview = await previewBulk(fixture, { scope: "selected", listingIds: [ids[0]], mode: "etsy", fields: ["description"], changes: undefined });
    const approved = await bulkAction(fixture, preview, "approve");
    const response = await fixture.http.response("[batchId]/apply", "POST", batchConfirmation(approved), fixture.owner, { batchId: approved.batch.id });
    assert.ok(response.status === 200 || response.status === 409);
    await remote.drain(true);
    const blocked = await bulkRefresh(fixture, preview);
    assert.ok(blocked.items[0].status !== "applied"); assert.match(JSON.stringify(blocked.items[0]), /launch|pilot|sign.off/iu);
    assert.equal(remote.sync.remote.writes.length, writesBefore); assert.equal(remote.attempts.length, attemptsBefore);
    assert.equal(fixture.networkRequests(), 0);
  });
});
