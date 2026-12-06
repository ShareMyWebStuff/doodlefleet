import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:etsy-sync -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run this fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  let database; const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Live network requests are disabled in this fixture."); };
    const [{ createTestDatabase }, { listingEditorActors }, { renderFixtureStorage }, { readyEtsySyncCatalogue, etsySyncConnectionFixture }, { createEtsySyncService }, { createEtsySyncWorker }] = await Promise.all([
      import("../tests/helpers/database.ts"), import("../tests/helpers/listing-editor-fixtures.ts"), import("../tests/helpers/render-storage.ts"), import("../tests/helpers/etsy-sync-fixtures.ts"), import("../lib/etsy-sync/service.ts"), import("../lib/etsy-sync/worker.ts"),
    ]);
    console.log("Preparing disposable Etsy sync data. All provider traffic is local fixture traffic; no real shop can be changed.");
    database = await createTestDatabase(); const now = () => new Date(), baseURL = "https://doodlefleet.example.test";
    const { owner, stranger, workspace, shopA } = await listingEditorActors(database, baseURL, randomBytes(36).toString("base64url"));
    const context = { database: database.prisma, actor: owner, workspaceId: workspace.id, store: renderFixtureStorage(), now };
    const saved = await readyEtsySyncCatalogue(context, shopA.id), fixture = etsySyncConnectionFixture(context, saved.connection);
    const service = createEtsySyncService({ database: database.prisma, withSession: fixture.withSession, checkConnection: (actor, wid, shopId) => fixture.connection.assertSyncAllowed(actor, wid, shopId), now });
    const worker = () => createEtsySyncWorker({ database: database.prisma, withSession: fixture.withSession, now, retryDelayMs: 0 });
    const listingId = saved.draft.listing.id, externalId = saved.published.job.externalListingId, a4Sku = "TREX-A4-UNFRAMED"; assert.ok(externalId);
    const check = () => service.check(owner, workspace.id, listingId, { requestKey: randomUUID() });
    const field = (data, name, sku) => { const found = data.review.fields.find((entry) => entry.field === name && (!sku || entry.sku === sku)); assert.ok(found, "The fixture contains the requested exact field."); return found; };
    const proposal = (data, selected, value) => service.saveLocal(owner, workspace.id, listingId, { reviewId: data.review.id, fingerprint: data.review.fingerprint, fieldKey: selected.fieldKey, value, requestKey: randomUUID() });
    async function apply(data, decisions) {
      const body = { reviewId: data.review.id, fingerprint: data.review.fingerprint, decisions }, preview = await service.preview(owner, workspace.id, listingId, body); assert.equal(preview.canApply, true, JSON.stringify(preview.effects));
      return service.apply(owner, workspace.id, listingId, { ...body, requestKey: randomUUID(), confirmed: true });
    }
    let current = await check(), price = field(current, "price", a4Sku); assert.equal(price.baseline.minor, 2400);
    await proposal(current, price, { minor: 2500, currency: "GBP" }); fixture.remote.setPrice(externalId, a4Sku, 2600);
    current = await check(); price = field(current, "price", a4Sku); assert.equal(price.classification, "conflict"); assert.deepEqual([price.baseline.minor, price.local.minor, price.remote.minor], [2400, 2500, 2600]);
    console.log("1. Exact price conflict: Last synced £24, DoodleFleet £25, Etsy £26.");
    const accepted = await apply(current, [{ fieldKey: price.fieldKey, choice: "accept_remote" }]); await worker().runOnce();
    const local = await saved.library.get(owner, workspace.id, listingId); assert.equal(local.assessment.variants.find((entry) => entry.sku === a4Sku).salePrice.netPriceMinor, 2600); assert.equal(fixture.remote.writes.length, 0); assert.equal((await service.job(owner, workspace.id, accepted.job.id)).job.confirmed, 1);
    console.log("2. Accepted Etsy: the real local listing preview now shows £26, including its existing discount. No Etsy field was written.");

    current = await check(); await proposal(current, field(current, "description"), "Owner-approved updated Kingfisher description."); fixture.remote.setStock(externalId, a4Sku, 7);
    const reviewed = await saved.publication.get(owner, workspace.id, listingId); const approved = await saved.publication.signoff(owner, workspace.id, listingId, { fingerprint: reviewed.fingerprint, requestKey: randomUUID(), note: "Owner approves this exact local description and current GBP26 price for the fixture update." }); assert.ok(approved.currentApproval);
    current = await check(); const description = field(current, "description"), changed = await apply(current, [{ fieldKey: description.fieldKey, choice: "keep_local" }]); await worker().runOnce();
    assert.equal((await service.job(owner, workspace.id, changed.job.id)).job.confirmed, 1); assert.equal(fixture.remote.snapshot(externalId).inventory.products.find((entry) => entry.sku === a4Sku).offerings[0].quantity, 7);
    console.log("3. Applied only the approved description; Etsy's independent stock change remains seven.");

    current = await check(); await proposal(current, field(current, "description"), "Identical agreed wording on both sides."); fixture.remote.setDescription(externalId, "Identical agreed wording on both sides."); current = await check(); assert.equal(field(current, "description").classification, "both_same");
    const stale = field(current, "price", a4Sku); fixture.remote.setPrice(externalId, a4Sku, 2700); await assert.rejects(() => service.preview(owner, workspace.id, listingId, { reviewId: current.review.id, fingerprint: current.review.fingerprint, decisions: [{ fieldKey: stale.fieldKey, choice: "accept_remote" }] }), (error) => error.status === 409);
    console.log("4. Identical wording creates no conflict. A later Etsy price change rejects the stale decision before any write.");

    current = await check(); const stocks = current.review.fields.filter((entry) => entry.field === "stock" && entry.available); assert.equal(stocks.length, 3);
    const batch = await apply(current, stocks.map((entry, index) => ({ fieldKey: entry.fieldKey, choice: "merge", value: 20 + index, target: "etsy" })));
    fixture.remote.fail(stocks[1].sku, "quantity", { afterApply: true }); fixture.remote.removeVariant(externalId, stocks[2].sku); await worker().runOnce();
    const partial = await service.job(owner, workspace.id, batch.job.id); assert.ok(partial.job.confirmed >= 1); assert.ok(partial.job.unavailable >= 1); const writes = fixture.remote.writes.length;
    await service.retry(owner, workspace.id, batch.job.id, { requestKey: randomUUID() }); await worker().runOnce(); const recovered = await service.job(owner, workspace.id, batch.job.id);
    assert.equal(recovered.job.confirmed, 2); assert.equal(recovered.job.unavailable, 1); assert.equal(fixture.remote.writes.length, writes); await assert.rejects(() => service.job(stranger, workspace.id, batch.job.id), (error) => error.status === 403);
    console.log("5. One stock update confirmed, one lost its accepted response, and a third variant disappeared. Recovery read back the uncertain update, resent neither confirmed result and retained the unavailable hold and decision history.");
    console.log("Etsy sync fixture passed. No live Etsy listing or supplier order was changed.");
  } catch {
    console.error("The disposable sync fixture failed. Run the focused etsy-sync tests for diagnostics; private provider data and credentials are not printed."); process.exitCode = 1;
  } finally { globalThis.fetch = originalFetch; await database?.close(); console.log("Disposable sync data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Sync fixture cleanup could not finish; inspect temporary PostgreSQL processes."); process.exitCode = 1; });
