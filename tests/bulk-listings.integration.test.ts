import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { batchConfirmation, bulkAction, bulkRefresh, createBulkListingFixture, executeBulkLocalJourney, previewBulk } from "./helpers/bulk-listings-journey";

register(new URL("./helpers/bulk-listings-runtime-loader.mjs", import.meta.url));

test("PP046 saved bulk previews keep exact members, overrides and independent merchant revisions", { timeout: 240_000 }, async (t) => {
  const fixture = await createBulkListingFixture(); t.after(fixture.close);
  await t.test("all filtered results pin the original24 and preserve a custom override and a later second-tab edit", async () => { await executeBulkLocalJourney(fixture); });
  await t.test("current-page and explicit scopes retain exact IDs after new matching records arrive", async () => {
    const filters = { q: "Botanical", shopId: fixture.shopA.id, page: 1 };
    const pageBefore = await fixture.library.list(fixture.owner, fixture.workspace.id, filters);
    const page = await previewBulk(fixture, { scope: "page", filters, changes: { tags: ["botanical art", "home print"] } });
    assert.equal(page.items.length, 25); assert.deepEqual(new Set(page.items.map((item) => item.listingId)), new Set(pageBefore.records.map((item) => item.listing.id)));
    const chosen = [fixture.listings[3].listing.id, fixture.listings[4].listing.id], selected = await previewBulk(fixture, { scope: "selected", listingIds: chosen, changes: { tags: ["botanical art"] } });
    await fixture.extra("Botanical print added after all page and selected previews");
    assert.deepEqual(new Set((await bulkRefresh(fixture, page)).items.map((item) => item.listingId)), new Set(page.items.map((item) => item.listingId)));
    assert.deepEqual(new Set((await bulkRefresh(fixture, selected)).items.map((item) => item.listingId)), new Set(chosen));
  });
  await t.test("preview, altered confirmation and cancellation do not change local drafts or widen the saved selection", async () => {
    const id = fixture.listings[5].listing.id, before = await fixture.library.get(fixture.owner, fixture.workspace.id, id);
    const preview = await previewBulk(fixture, { scope: "selected", listingIds: [id], changes: { tags: ["safe selected tag"] } });
    assert.deepEqual(await fixture.library.get(fixture.owner, fixture.workspace.id, id), before);
    const body = { ...batchConfirmation(preview), listingIds: [id, fixture.foreign.listing.id] };
    assert.equal((await fixture.http.response("[batchId]/approve", "POST", body, fixture.owner, { batchId: preview.batch.id })).status, 400);
    assert.equal((await fixture.http.response("[batchId]/approve", "POST", { ...batchConfirmation(preview), fingerprint: "f".repeat(64) }, fixture.owner, { batchId: preview.batch.id })).status, 409);
    assert.deepEqual(await fixture.library.get(fixture.owner, fixture.workspace.id, id), before);
    const changed = await previewBulk(fixture, { scope: "selected", listingIds: [id], changes: { tags: ["different proposed tag"] } });
    assert.notEqual(changed.batch.fingerprint, preview.batch.fingerprint);
  });
  await t.test("legacy title-only drafts keep identity and source ownership through a local bulk change", async () => {
    const preview = await previewBulk(fixture, { scope: "selected", listingIds: [fixture.legacy.id], filters: {}, changes: { description: "A new local description on the original legacy listing." } });
    const approved = await bulkAction(fixture, preview, "approve"); await bulkAction(fixture, approved, "apply");
    const after = await fixture.library.get(fixture.owner, fixture.workspace.id, fixture.legacy.id);
    assert.equal(after.listing.id, fixture.legacy.id); assert.equal(after.listing.title, fixture.legacy.title); assert.equal(after.listing.ownerId, fixture.owner.id); assert.equal(after.editor.description, preview.batch.changes.description);
  });
  await t.test("direct requests enforce workspace, owner approval and current grants", async () => {
    const chosen = fixture.listings[6].listing.id;
    const foreign = await fixture.http.response("", "POST", { scope: "selected", listingIds: [chosen, fixture.foreign.listing.id], mode: "local", changes: { tags: ["not allowed"] }, requestKey: randomUUID() });
    assert.ok([400, 403, 404].includes(foreign.status));
    const preview = await previewBulk(fixture, { scope: "selected", listingIds: [chosen], changes: { tags: ["operator authorised local work"] } });
    for (const actor of [fixture.operator, fixture.reviewer, fixture.stranger, fixture.admin]) assert.ok([403, 404].includes((await fixture.http.response("[batchId]/approve", "POST", batchConfirmation(preview), actor, { batchId: preview.batch.id })).status));
    for (const actor of [fixture.stranger, fixture.admin, null]) assert.ok([401, 403, 404].includes((await fixture.http.response("[batchId]", "GET", undefined, actor, { batchId: preview.batch.id })).status));
    assert.equal((await fixture.http.response("", "POST", { scope: "selected", listingIds: [chosen], mode: "local", changes: { tags: ["cross origin"] }, requestKey: randomUUID() }, fixture.owner, {}, "https://untrusted.example.test")).status, 403);
    const approved = await bulkAction(fixture, preview, "approve"); await fixture.invitations.revoke(fixture.owner, fixture.workspace.id, fixture.operator.id);
    assert.equal((await fixture.http.response("[batchId]/apply", "POST", batchConfirmation(approved), fixture.operator, { batchId: approved.batch.id })).status, 403);
    assert.equal(fixture.networkRequests(), 0);
  });
});
