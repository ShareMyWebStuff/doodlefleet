import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** A disposable service-level walkthrough: no live Etsy, storage or supplier calls. */
export async function main(args = process.argv.slice(2)) {
  if (args.some((argument) => argument !== "--smoke") || args.length > 1) {
    console.error("Usage: npm run demo:etsy-imports -- [--smoke]"); process.exitCode = 1; return;
  }
  const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
  if (resolve(process.cwd()) !== root) {
    console.error("Run the Etsy import fixture from the DoodleFleet repository root."); process.exitCode = 1; return;
  }
  let database;
  const originalFetch = globalThis.fetch;
  try {
    const [{ createTestDatabase }, { listingEditorActors }, { renderFixtureStorage }, { readyEtsyImportDraft, etsyImportConnectionFixture }, { createEtsyImportService }] = await Promise.all([
      import("../tests/helpers/database.ts"), import("../tests/helpers/listing-editor-fixtures.ts"), import("../tests/helpers/render-storage.ts"),
      import("../tests/helpers/etsy-import-fixtures.ts"), import("../lib/etsy-imports/service.ts"),
    ]);
    console.log("Preparing a disposable local Etsy import. Existing DATABASE_URL and live provider credentials are not used.");
    globalThis.fetch = async () => { throw new Error("Live network calls are disabled in the disposable Etsy import fixture."); };
    database = await createTestDatabase();
    const baseURL = "https://doodlefleet.example.test";
    const actors = await listingEditorActors(database, baseURL, randomBytes(36).toString("base64url"));
    const { owner, stranger, workspace, shopA } = actors;
    const context = { database: database.prisma, store: renderFixtureStorage(), actor: owner, workspaceId: workspace.id };
    const saved = await readyEtsyImportDraft(context, shopA.id);
    const a4 = saved.product.variants.find((variant) => variant.sku === "TREX-A4-UNFRAMED");
    const a3 = saved.product.variants.find((variant) => variant.sku === "TREX-A3-OAK"); assert.ok(a4); assert.ok(a3);
    let other = await saved.products.createProduct(owner, workspace.id, { name: "Botanical second product", type: "physical", artworkId: saved.product.product.sourceArtwork.id });
    other = await saved.products.addVariant(owner, workspace.id, other.product.id, { sku: "BOTANICAL-A4-OTHER", size: "A4", frame: "Unframed", finish: "Matt", status: "active" });
    const rows = [
      { id: "61001", title: "Kingfisher from Etsy", variations: [{ id: "6100101", sku: a4.sku }, { id: "6100102", sku: a3.sku }] },
      { id: "61002", title: "Ambiguous listing needing a human choice", variations: [{ id: "6100201", sku: a4.sku }, { id: "6100202", sku: other.variants[0].sku }] },
      { id: "61003", title: "Legacy listing without a SKU", variations: [{ id: "6100301", sku: null }] },
      { id: "61004", title: "Merchant chooses to skip", state: "expired", variations: [{ id: "6100401", sku: null }] },
    ];
    const fixture = await etsyImportConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopA.id, rows, baseURL });
    const service = createEtsyImportService({ database: database.prisma,
      fetchListings: (actor, wid, shopId) => fixture.connection.readListings(actor, wid, shopId),
      checkConnection: (actor, wid, shopId) => fixture.connection.assertReadListingsAllowed(actor, wid, shopId),
    });
    const localDraft = () => Promise.all([
      database.prisma.listing.findUniqueOrThrow({ where: { id: saved.draft.listing.id } }),
      database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: saved.draft.listing.id } }),
    ]);
    const before = await localDraft(), originalCount = await database.prisma.listing.count();
    const requestKey = randomUUID();
    let current = await service.preview(owner, workspace.id, { shopId: shopA.id, requestKey });
    assert.equal(current.items.length, 4); assert.deepEqual(await localDraft(), before); assert.equal(await database.prisma.listing.count(), originalCount);
    assert.ok(fixture.requests.some((request) => request.state === "active" && request.offset === "2"));
    assert.equal(new Set(fixture.requests.filter((request) => request.path.endsWith("/listings")).map((request) => request.state)).size, 5);
    console.log("1. Preview fetched all five listing states and both fixture pages; local listings are unchanged.");
    const row = (id) => { const result = current.items.find((item) => item.externalListingId === id); assert.ok(result); return result; };
    const selection = (item, changes = {}) => ({ fingerprint: item.fingerprint, requestKey: randomUUID(), action: item.outcome === "match" ? "match" : "create", listingId: item.proposedTarget?.listingId ?? null, productId: item.proposedTarget?.productId ?? null, variations: item.variations.map((variation) => ({ externalVariationId: variation.externalVariationId, variantId: variation.proposedVariantId })), ...changes });
    assert.equal(row("61001").outcome, "match"); assert.equal(row("61002").outcome, "conflict"); assert.equal(row("61003").outcome, "create");
    const matched = row("61001"), decision = selection(matched);
    await Promise.all([service.confirmItem(owner, workspace.id, current.batch.id, matched.id, decision), service.confirmItem(owner, workspace.id, current.batch.id, matched.id, decision)]);
    const links = await service.listing(owner, workspace.id, saved.draft.listing.id);
    assert.deepEqual(links.links[0].variations.map((variation) => variation.localSku).sort(), [a4.sku, a3.sku].sort());
    assert.deepEqual(await localDraft(), before);
    console.log("2. Confirmed Kingfisher once despite duplicate clicks; its original draft ID, copy, media and prices are preserved.");
    current = await service.get(owner, workspace.id, current.batch.id);
    for (const id of ["61002", "61004"]) {
      const item = row(id); current = await service.confirmItem(owner, workspace.id, current.batch.id, item.id, selection(item, { action: "skip", listingId: null, productId: null, variations: [] }));
    }
    console.log("3. Explicitly skipped the conflict and unwanted listing; neither created a local record.");
    // Simulate returning to an interrupted, partially confirmed batch.
    current = await service.get(owner, workspace.id, current.batch.id);
    const legacy = row("61003"); current = await service.confirmItem(owner, workspace.id, current.batch.id, legacy.id, selection(legacy, { action: "create", listingId: null, productId: null, variations: [{ externalVariationId: "6100301", variantId: null }] }));
    const legacyId = row("61003").resultListingId; assert.ok(legacyId);
    assert.equal((await saved.library.get(owner, workspace.id, legacyId)).listing.title, rows[2].title);
    const legacyLink = (await service.listing(owner, workspace.id, legacyId)).links[0];
    const blocked = await service.productionEligibility(owner, workspace.id, legacyLink.id, { externalVariationId: "6100301", market: "GB" });
    assert.equal(blocked.productionReady, false); assert.equal(blocked.blockers[0].code, "unmapped_external_variation");
    console.log("4. Resumed the partial batch and created an accessible legacy draft; its unresolved variation blocks supplier fulfilment.");
    const repeated = await service.preview(owner, workspace.id, { shopId: shopA.id, requestKey: randomUUID() });
    const repeatedMatch = repeated.items.find((item) => item.externalListingId === "61001"); assert.ok(repeatedMatch);
    await service.confirmItem(owner, workspace.id, repeated.batch.id, repeatedMatch.id, selection(repeatedMatch));
    assert.equal(await database.prisma.etsyExternalListing.count({ where: { externalListingId: "61001" } }), 1);
    assert.equal(await database.prisma.etsyExternalVariation.count({ where: { externalVariationId: "6100101" } }), 1);
    await assert.rejects(() => service.get(stranger, workspace.id, current.batch.id), (error) => error.status === 403);
    assert.ok(fixture.requests.every((request) => request.method === "GET"));
    assert.equal(await database.prisma.listing.count(), originalCount + 1); assert.equal(await database.prisma.order.count(), 0);
    console.log("5. Repeated the import without duplicate links; another seller is denied. No Etsy writes, supplier submissions or orders occurred.");
    console.log("Disposable Etsy import fixture passed. This is mocked verification; no live shop authorisation or Etsy data was used.");
  } catch {
    console.error("The disposable Etsy import fixture failed. Run db:generate and the focused Etsy import tests to diagnose; no provider credentials or private responses are printed.");
    process.exitCode = 1;
  } finally {
    globalThis.fetch = originalFetch;
    await database?.close();
    console.log("Disposable Etsy import data removed.");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => {
  console.error("Disposable Etsy import cleanup could not finish. Check local temporary PostgreSQL processes."); process.exitCode = 1;
});
