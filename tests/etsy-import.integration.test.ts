import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { getDatabase } from "../lib/db";
import { createEtsyImportService } from "../lib/etsy-imports/service";
import type { EtsyImportBatchDetail, EtsyImportItemRecord, EtsyListingImportSummary } from "../lib/etsy-imports/policy";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createSupplierService } from "../lib/suppliers/service";
import { createListingProfileService } from "../lib/listing-profiles/service";
import { ProductValidationError } from "../lib/products/policy";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors, type ListingEditorIdentity } from "./helpers/listing-editor-fixtures";
import { etsyImportConnectionFixture, readyEtsyImportDraft, type EtsyFixtureListing } from "./helpers/etsy-import-fixtures";
import { setFixtureEtsyImportService } from "./helpers/etsy-import-runtime";
import { setFixtureListingLibraryService } from "./helpers/listing-editor-runtime";
import { catalogueArtwork } from "./helpers/product-fixtures";
import { readyPricingCatalogue } from "./helpers/pricing-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

register(new URL("./helpers/etsy-import-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
function selection(item: EtsyImportItemRecord, changes: Record<string, unknown> = {}) {
  return { fingerprint: item.fingerprint, requestKey: randomUUID(), action: item.outcome === "match" ? "match" : "create", listingId: item.proposedTarget?.listingId ?? null, productId: item.proposedTarget?.productId ?? null, variations: item.variations.map((variation) => ({ externalVariationId: variation.externalVariationId, variantId: variation.proposedVariantId })), ...changes };
}

test("PP027 read-only Etsy imports retain reviewed external identities, merchant draft edits and independent supplier readiness", async (t) => {
  const database = await createTestDatabase();
  const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const actors = await listingEditorActors(database, baseURL, secret);
  const { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, personalWorkspace, shopA, shopB, foreignShop } = actors;
  const store = renderFixtureStorage(), clock = new Date("2026-12-02T18:00:00Z"), now = () => clock;
  const context = { database: database.prisma, store, actor: owner, workspaceId: workspace.id, now };
  const retained = await readyEtsyImportDraft(context, shopA.id), { library, products } = retained;
  const a4 = retained.product.variants.find((variant) => variant.sku === "TREX-A4-UNFRAMED")!, a3 = retained.product.variants.find((variant) => variant.sku === "TREX-A3-OAK")!;
  assert.ok(a4); assert.ok(a3);
  let alternate = await products.createProduct(owner, workspace.id, { name: "Different Botanical product", type: "physical", artworkId: retained.product.product.sourceArtwork.id });
  alternate = await products.addVariant(owner, workspace.id, alternate.product.id, { sku: "BOTANICAL-A4-OTHER", size: "A4", frame: "Unframed", finish: "Matt", status: "active" });
  const foreignArtwork = await catalogueArtwork({ ...context, actor: stranger, workspaceId: foreignWorkspace.id }, "Other merchant private Kingfisher");
  let foreignProduct = await products.createProduct(stranger, foreignWorkspace.id, { name: "Private other Kingfisher", type: "physical", artworkId: foreignArtwork.artworkId });
  foreignProduct = await products.addVariant(stranger, foreignWorkspace.id, foreignProduct.product.id, { sku: a4.sku, size: "A4", frame: "Unframed", finish: "Matt", status: "active" });
  const rows: EtsyFixtureListing[] = [
    { id: "61001", title: "Kingfisher Etsy title must not overwrite my draft", variations: [{ id: "6100101", sku: a4.sku, properties: [{ name: "Size", value: "A4" }, { name: "Frame", value: "Unframed" }] }, { id: "6100102", sku: a3.sku, properties: [{ name: "Size", value: "A3" }, { name: "Frame", value: "Light oak" }] }] },
    { id: "61002", title: "Ambiguous mixed-product listing", variations: [{ id: "6100201", sku: a4.sku }, { id: "6100202", sku: alternate.variants[0].sku }] },
    { id: "61003", title: retained.draft.listing.title, variations: [{ id: "6100301", sku: null, properties: [{ name: "Size", value: "Legacy unrecorded option" }] }] },
    { id: "61004", title: "Merchant chooses to skip this listing", variations: [{ id: "6100401", sku: "SKIP-FIXTURE-OPTION" }] },
  ];
  const provider = await etsyImportConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopA.id, baseURL, rows, now });
  const service = createEtsyImportService({ database: database.prisma, fetchListings: (actor, wid, shopId) => provider.connection.readListings(actor, wid, shopId), checkConnection: (actor, wid, shopId) => provider.connection.assertReadListingsAllowed(actor, wid, shopId), now });
  setFixtureEtsyImportService(service); setFixtureListingLibraryService(library);
  const rootRoute = await import("../app/api/workspaces/[workspaceId]/etsy-imports/route");
  const batchRoute = await import("../app/api/workspaces/[workspaceId]/etsy-imports/[batchId]/route");
  const confirmRoute = await import("../app/api/workspaces/[workspaceId]/etsy-imports/[batchId]/items/[itemId]/confirm/route");
  const linksRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/etsy/route");
  const reviewRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/etsy/review/route");
  const productionRoute = await import("../app/api/workspaces/[workspaceId]/etsy-imports/links/[linkId]/eligibility/route");
  const listingRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/route");
  function request(person: ListingEditorIdentity | null, method = "GET", body?: unknown, suffix = "", wid = workspace.id, origin = baseURL) { return new Request(`${baseURL}/api/workspaces/${wid}/etsy-imports${suffix}`, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
  const rootContext = (wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid }) });
  const batchContext = (batchId: string, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, batchId }) });
  async function preview(requestKey = randomUUID()) { const response = await rootRoute.POST(request(owner, "POST", { shopId: shopA.id, requestKey }), rootContext()); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); return response.json() as Promise<EtsyImportBatchDetail>; }
  async function batch(batchId: string) { const response = await batchRoute.GET(request(owner, "GET", undefined, `/${batchId}`), batchContext(batchId)); assert.equal(response.status, 200); return response.json() as Promise<EtsyImportBatchDetail>; }
  async function confirm(batchId: string, item: EtsyImportItemRecord, body = selection(item), person = owner) { return confirmRoute.POST(request(person, "POST", body, `/${batchId}/items/${item.id}/confirm`), { params: Promise.resolve({ workspaceId: workspace.id, batchId, itemId: item.id }) }); }
  async function listingLinks(listingId: string, person = owner) { const response = await linksRoute.GET(request(person), { params: Promise.resolve({ workspaceId: workspace.id, listingId }) }); assert.equal(response.status, 200); return response.json() as Promise<EtsyListingImportSummary>; }
  function item(data: EtsyImportBatchDetail, id: string) { const row = data.items.find((candidate) => candidate.externalListingId === id); assert.ok(row, `The complete paginated snapshot includes external listing ${id}.`); return row; }
  async function localDraft() { return { row: await database.prisma.listing.findUniqueOrThrow({ where: { id: retained.draft.listing.id } }), editor: await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: retained.draft.listing.id } }), product: await database.prisma.product.findUniqueOrThrow({ where: { id: retained.product.product.id } }), variants: await database.prisma.productVariant.findMany({ where: { productId: retained.product.product.id }, orderBy: { id: "asc" } }), prices: await database.prisma.pricingVersion.findMany({ where: { workspaceId: workspace.id }, orderBy: { id: "asc" } }), media: await database.prisma.mediaPackVersion.findMany({ where: { workspaceId: workspace.id }, orderBy: { id: "asc" } }) }; }
  const original = await localDraft(), listingCount = await database.prisma.listing.count({ where: { workspaceId: workspace.id } });
  const outboundAttempts: string[] = [];
  globalThis.fetch = async (input) => { outboundAttempts.push(input instanceof Request ? input.url : String(input)); throw new Error("All live provider and supplier submission calls are disabled in PP027 verification."); };
  let current!: EtsyImportBatchDetail, firstLinkId = "", legacyListingId = "", firstBatchId = ""; let firstItem!: EtsyImportItemRecord, firstBody!: ReturnType<typeof selection>;

  await t.test("paginated preview fetches every read-only Etsy listing and inventory page without changing local catalogue records", async () => {
    const response = await rootRoute.GET(request(owner), rootContext()); assert.equal(response.status, 200); const options = await response.json(); assert.equal(options.shops[0].id, shopA.id); assert.equal(options.shops[0].externalShopName, "CosyHousePrints");
    current = await preview(); assert.equal(current.items.length, 4); assert.equal(current.batch.shopId, shopA.id); assert.equal(current.batch.externalShopId, provider.externalShopId);
    assert.deepEqual(await localDraft(), original); assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), listingCount);
    const pages = provider.requests.filter((entry) => entry.path.endsWith("/listings")); assert.ok(pages.some((entry) => entry.state === "active" && Number(entry.offset) >= 2));
    assert.deepEqual(new Set(pages.map((entry) => entry.state)), new Set(["active", "draft", "inactive", "sold_out", "expired"]));
    assert.ok(provider.requests.every((entry) => entry.method === "GET")); assert.equal(outboundAttempts.length, 0);
    assert.ok(!JSON.stringify(current).includes("fixture-import-access")); assert.ok(!JSON.stringify(current).includes("encryptedTokens"));
  });

  await t.test("exact workspace SKUs propose the existing Kingfisher target while mixed products conflict and a matching title alone creates no identity", async () => {
    const kingfisher = item(current, "61001"); assert.equal(kingfisher.outcome, "match"); assert.equal(kingfisher.proposedTarget?.listingId, retained.draft.listing.id); assert.equal(kingfisher.proposedTarget.productId, retained.product.product.id);
    assert.deepEqual(kingfisher.variations.map((variation) => [variation.externalVariationId, variation.proposedVariantId, variation.matchedBy]), [["6100101", a4.id, "sku"], ["6100102", a3.id, "sku"]]);
    assert.equal(item(current, "61002").outcome, "conflict"); assert.equal(item(current, "61003").outcome, "create"); assert.equal(item(current, "61003").proposedTarget?.listingId ?? null, null);
    assert.ok(!current.choices.products.some((product) => product.id === foreignProduct.product.id));
    const denied = await confirm(current.batch.id, item(current, "61002"), selection(item(current, "61002"), { action: "match", listingId: null, productId: null })); assert.ok(denied.status >= 400 && denied.status < 500);
    assert.equal(await database.prisma.etsyExternalListing.count(), 0);
  });

  await t.test("reviewed Kingfisher confirmation keeps its canonical ID and every local edit while both external variation IDs resolve to exact SKUs", async () => {
    const kingfisher = item(current, "61001"), body = selection(kingfisher); firstBatchId = current.batch.id; firstItem = kingfisher; firstBody = body;
    const responses = await Promise.all([confirm(current.batch.id, kingfisher, body), confirm(current.batch.id, kingfisher, body)]);
    for (const response of responses) assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    assert.deepEqual(await localDraft(), original); assert.equal(await database.prisma.etsyExternalListing.count(), 1); assert.equal(await database.prisma.etsyExternalVariation.count(), 2);
    const linked = await listingLinks(retained.draft.listing.id); assert.equal(linked.links.length, 1); firstLinkId = linked.links[0].id;
    assert.equal(linked.links[0].externalShopId, provider.externalShopId); assert.equal(linked.links[0].externalListingId, "61001"); assert.equal(linked.unmappedCount, 0);
    assert.deepEqual(linked.links[0].variations.map((variation) => [variation.externalVariationId, variation.variantId, variation.localSku]).sort(), [["6100101", a4.id, a4.sku], ["6100102", a3.id, a3.sku]].sort());
    assert.equal((await library.get(owner, workspace.id, retained.draft.listing.id)).listing.title, original.row.title);
  });

  await t.test("explicit Skip resolves a conflict or unwanted listing without creating a catalogue record", async () => {
    for (const id of ["61002", "61004"]) { current = await batch(current.batch.id); const selected = item(current, id); const response = await confirm(current.batch.id, selected, selection(selected, { action: "skip", listingId: null, productId: null, variations: [] })); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); }
    current = await batch(current.batch.id); assert.equal(current.batch.skipped, 2); assert.equal(item(current, "61002").status, "skipped");
    assert.equal(await database.prisma.etsyExternalListing.count(), 1); assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), listingCount);
  });

  await t.test("a failed legacy-row transaction rolls back and the same reviewed retry resumes a partially completed batch exactly once", async () => {
    current = await batch(current.batch.id); const legacy = item(current, "61003"), body = selection(legacy, { action: "create", listingId: null, productId: null, variations: [{ externalVariationId: "6100301", variantId: null }] });
    await database.pool.query("CREATE FUNCTION pp027_fixture_interrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.external_variation_id='6100301' THEN RAISE EXCEPTION 'Disposable interrupted-row fixture'; END IF; RETURN NEW; END $$");
    await database.pool.query("CREATE TRIGGER pp027_fixture_interrupt BEFORE INSERT ON etsy_external_variations FOR EACH ROW EXECUTE FUNCTION pp027_fixture_interrupt()");
    const failed = await confirm(current.batch.id, legacy, body); assert.ok(failed.status >= 400); assert.equal(await database.prisma.etsyExternalListing.count(), 1); assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), listingCount);
    assert.equal(item(await batch(current.batch.id), "61003").status, "pending");
    await database.pool.query("DROP TRIGGER pp027_fixture_interrupt ON etsy_external_variations"); await database.pool.query("DROP FUNCTION pp027_fixture_interrupt()");
    const retried = await Promise.all([confirm(current.batch.id, legacy, body), confirm(current.batch.id, legacy, body)]); for (const response of retried) assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    current = await batch(current.batch.id); legacyListingId = item(current, "61003").resultListingId!; assert.ok(legacyListingId); assert.notEqual(legacyListingId, retained.draft.listing.id);
    assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), listingCount + 1); assert.equal(await database.prisma.etsyExternalListing.count(), 2); assert.equal(await database.prisma.etsyExternalVariation.count({ where: { externalVariationId: "6100301" } }), 1);
    assert.equal(item(current, "61001").resultListingId, retained.draft.listing.id);
  });

  await t.test("unmatched legacy imports remain ordinary drafts in the library and retained-payload review never refetches Etsy", async () => {
    const legacy = await library.get(owner, workspace.id, legacyListingId); assert.equal(legacy.listing.status, "draft"); assert.equal(legacy.listing.title, rows[2].title); assert.equal(legacy.editor.productId, null);
    const listed = await library.list(owner, workspace.id, { q: legacy.listing.title }); assert.ok(listed.records.some((record) => record.listing.id === legacyListingId));
    const links = await listingLinks(legacyListingId); assert.equal(links.unmappedCount, 1); assert.equal(links.links[0].variations[0].externalVariationId, "6100301"); assert.equal(links.links[0].variations[0].variantId, null); assert.ok(links.links[0].reviewHref.includes("etsy"));
    const networkCount = provider.requests.length;
    const response = await reviewRoute.POST(request(owner, "POST", { requestKey: randomUUID() }), { params: Promise.resolve({ workspaceId: workspace.id, listingId: legacyListingId }) });
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); const retainedReview = await response.json() as EtsyImportBatchDetail;
    assert.equal(retainedReview.batch.source, "local_review"); assert.equal(retainedReview.batch.shopId, shopA.id); assert.equal(provider.requests.length, networkCount);
    assert.equal(item(retainedReview, "61003").proposedTarget?.listingId, legacyListingId);
  });

  await t.test("a second complete import resolves existing external identities first even when the remote title and SKU changed", async () => {
    const older = await preview(), olderItem = item(older, "61001");
    const changedRows = structuredClone(rows); changedRows[0].title = "Remote copy changed after import"; changedRows[0].variations[0].sku = "REMOTE-RENAMED-SKU";
    provider.setRows(changedRows);
    const repeated = await preview(), kingfisher = item(repeated, "61001");
    assert.equal(kingfisher.outcome, "match"); assert.equal(kingfisher.proposedTarget?.listingId, retained.draft.listing.id);
    assert.equal(kingfisher.variations[0].matchedBy, "external"); assert.equal(kingfisher.variations[0].proposedVariantId, a4.id);
    const response = await confirm(repeated.batch.id, kingfisher); assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    assert.equal(await database.prisma.etsyExternalListing.count({ where: { externalListingId: "61001" } }), 1); assert.equal(await database.prisma.etsyExternalVariation.count({ where: { externalVariationId: "6100101" } }), 1);
    assert.deepEqual(await localDraft(), original);
    assert.equal((await listingLinks(retained.draft.listing.id)).links[0].id, firstLinkId);
    const stale = await confirm(older.batch.id, olderItem); assert.equal(stale.status, 409, "An older unconfirmed fetch cannot reverse the source inventory retained by a newer completed import.");
    assert.equal((await confirm(firstBatchId, firstItem, firstBody)).status, 200, "An original applied receipt remains an idempotent retry, without rewriting the newer source snapshot.");
    provider.setRows(rows);
  });

  await t.test("multiple unbound local candidates require an explicit target and preserve the selected existing draft", async () => {
    const duplicateOne = await library.create(owner, workspace.id, { productId: retained.product.product.id, shopId: shopA.id, channel: "etsy", title: "First explicit candidate", description: "First local wording", requestKey: randomUUID() });
    const duplicateTwo = await library.create(owner, workspace.id, { productId: retained.product.product.id, shopId: shopA.id, channel: "etsy", title: "Second explicit candidate", description: "Second local wording", requestKey: randomUUID() });
    const remote: EtsyFixtureListing = { id: "62001", title: "A completely different title cannot choose between exact SKU targets", variations: [{ id: "6200101", sku: a4.sku }] };
    const nonExact: EtsyFixtureListing = { id: "62002", title: retained.draft.listing.title, variations: [{ id: "6200201", sku: a4.sku.toLowerCase() }, { id: "6200202", sku: " " + a3.sku + " " }] };
    provider.setRows([...rows, remote, nonExact]); const compared = await preview(), conflict = item(compared, remote.id);
    const caseMismatch = item(compared, nonExact.id); assert.equal(caseMismatch.outcome, "create"); assert.equal(caseMismatch.proposedTarget, null); assert.ok(caseMismatch.variations.every((variation) => variation.proposedVariantId === null), "SKU proposals use exact equality, without case folding or trimming.");
    assert.equal(conflict.outcome, "conflict"); assert.ok(conflict.candidates.some((candidate) => candidate.listingId === duplicateOne.listing.id)); assert.ok(conflict.candidates.some((candidate) => candidate.listingId === duplicateTwo.listing.id));
    assert.ok(!conflict.candidates.some((candidate) => candidate.listingId === retained.draft.listing.id), "An external listing already bound to another Etsy identity cannot be collapsed into a new one.");
    const denied = await confirm(compared.batch.id, conflict, selection(conflict, { action: "match", listingId: null })); assert.ok(denied.status >= 400 && denied.status < 500);
    const response = await confirm(compared.batch.id, conflict, selection(conflict, { action: "match", listingId: duplicateTwo.listing.id, productId: retained.product.product.id, variations: [{ externalVariationId: "6200101", variantId: a4.id }] }));
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    assert.equal((await library.get(owner, workspace.id, duplicateTwo.listing.id)).editor.description, duplicateTwo.editor.description);
    assert.equal((await listingLinks(duplicateTwo.listing.id)).links[0].externalListingId, remote.id);
    assert.equal((await listingLinks(duplicateOne.listing.id)).links.length, 0);
    provider.setRows(rows);
  });

  await t.test("external identity mapping never approves supplier production and unresolved legacy variations have a specific hold", async () => {
    const legacyLinks = await listingLinks(legacyListingId), legacyLink = legacyLinks.links[0];
    const unmapped = await service.productionEligibility(owner, workspace.id, legacyLink.id, { externalVariationId: "6100301", market: "GB" });
    assert.equal(unmapped.productionReady, false); assert.ok(unmapped.blockers.some((blocker) => blocker.code === "unmapped_external_variation")); assert.ok(unmapped.blockers.every((blocker) => blocker.href));
    const suppliers = createSupplierService({ database: database.prisma, now });
    const beforeApprovals = await database.prisma.approvalRequest.count({ where: { workspaceId: workspace.id, subjectKind: { in: ["supplier_quality", "supplier_spend"] } } });
    const prepared = await service.prepareReview(owner, workspace.id, legacyListingId, { requestKey: randomUUID() }); const legacy = item(prepared, "61003");
    const mapped = await confirm(prepared.batch.id, legacy, selection(legacy, { action: "match", listingId: legacyListingId, productId: retained.product.product.id, variations: [{ externalVariationId: "6100301", variantId: a4.id }] }));
    assert.equal(mapped.status, 200, JSON.stringify(await mapped.clone().json()));
    const matched = await service.productionEligibility(owner, workspace.id, legacyLink.id, { externalVariationId: "6100301", market: "GB" });
    assert.equal(matched.variantId, a4.id); assert.equal(matched.productionReady, false); assert.ok(matched.blockers.some((blocker) => blocker.code === "missing_mapping"));
    assert.equal(await database.prisma.approvalRequest.count({ where: { workspaceId: workspace.id, subjectKind: { in: ["supplier_quality", "supplier_spend"] } } }), beforeApprovals);
    assert.equal((await suppliers.productionEligibility(owner, workspace.id, retained.product.product.id, a4.id, { market: "GB" })).productionReady, false);
    const ready = await readyPricingCatalogue(context);
    const supplierApproved = await ready.supplier.productionEligibility(owner, workspace.id, ready.physical.product.id, ready.physical.variants[0].id, { market: "GB" }); assert.equal(supplierApproved.productionReady, true);
    const readyDraft = await library.create(owner, workspace.id, { productId: ready.physical.product.id, shopId: shopA.id, channel: "etsy", title: "Existing supplier-qualified A4 listing", requestKey: randomUUID() });
    const readyRow: EtsyFixtureListing = { id: "63001", title: "Supplier-qualified external A4", variations: [{ id: "6300101", sku: ready.physical.variants[0].sku }] };
    provider.setRows([...rows, readyRow]); const compared = await preview(), selected = item(compared, readyRow.id);
    assert.equal(selected.proposedTarget?.listingId, readyDraft.listing.id);
    const beforeMappings = await database.prisma.supplierVariantMapping.count();
    assert.equal((await confirm(compared.batch.id, selected)).status, 200);
    const readyLink = (await listingLinks(readyDraft.listing.id)).links[0];
    assert.equal((await service.productionEligibility(owner, workspace.id, readyLink.id, { externalVariationId: "6300101", market: "GB" })).productionReady, true);
    assert.equal(await database.prisma.supplierVariantMapping.count(), beforeMappings, "Importing reuses existing sign-off; it never creates or approves a supplier mapping.");
    assert.equal((await ready.supplier.productionEligibility(owner, workspace.id, ready.physical.product.id, ready.physical.variants[0].id, { market: "GB" })).productionReady, true);
    provider.setRows(rows);
  });

  await t.test("a large legacy inventory retains all 4900 unmapped external variations on initial confirmation and retry", async () => {
    const variationCount = 4900;
    const legacyInventory: EtsyFixtureListing = { id: "64001", title: "Legacy listing with individually retained variations", variations: Array.from({ length: variationCount }, (_, index) => ({ id: String(6400100 + index), sku: null })) };
    provider.setRows([...rows, legacyInventory]);
    try {
      const compared = await preview(), selected = item(compared, legacyInventory.id), body = selection(selected);
      assert.equal(selected.variations.length, variationCount); assert.equal(selected.outcome, "create");
      for (const variation of selected.variations) assert.equal(variation.proposedVariantId, null);
      const before = await database.prisma.listing.count();
      const first = await confirm(compared.batch.id, selected, body); assert.equal(first.status, 200, JSON.stringify(await first.clone().json()));
      const completed = await first.json() as EtsyImportBatchDetail, saved = item(completed, legacyInventory.id); assert.ok(saved.resultListingId);
      const linked = await listingLinks(saved.resultListingId); assert.equal(linked.unmappedCount, variationCount); assert.equal(linked.links[0].variations.length, variationCount);
      assert.deepEqual(new Set(linked.links[0].variations.map((variation) => variation.externalVariationId)), new Set(legacyInventory.variations.map((variation) => variation.id)));
      const repeated = await confirm(compared.batch.id, selected, body); assert.equal(repeated.status, 200, JSON.stringify(await repeated.clone().json()));
      assert.equal(await database.prisma.listing.count(), before + 1); assert.equal(await database.prisma.etsyExternalListing.count({ where: { externalListingId: legacyInventory.id } }), 1);
      assert.equal(await database.prisma.etsyExternalVariation.count({ where: { link: { externalListingId: legacyInventory.id } } }), variationCount);
    } finally { provider.setRows(rows); }
  });

  await t.test("a strong SKU match links an existing active listing without changing its ID, lifecycle or saved editor values", async () => {
    const canonical = await library.create(owner, workspace.id, { productId: alternate.product.id, shopId: shopA.id, channel: "etsy", title: "Already active Botanical local title", description: "Existing active description remains the merchant's wording.", tags: ["botanical", "saved locally"], requestKey: randomUUID() });
    await database.prisma.listing.update({ where: { id: canonical.listing.id }, data: { status: "active" } });
    async function preservedActive() { return { listing: await database.prisma.listing.findUniqueOrThrow({ where: { id: canonical.listing.id } }), editor: await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: canonical.listing.id } }) }; }
    const before = await preservedActive(), count = await database.prisma.listing.count();
    const remote: EtsyFixtureListing = { id: "65001", title: "Provider title must not replace an active local title", variations: [{ id: "6500101", sku: alternate.variants[0].sku }] };
    provider.setRows([...rows, remote]);
    try {
      const compared = await preview(), selected = item(compared, remote.id);
      assert.equal(selected.outcome, "match"); assert.equal(selected.proposedTarget?.listingId, canonical.listing.id);
      const confirmed = await confirm(compared.batch.id, selected); assert.equal(confirmed.status, 200, JSON.stringify(await confirmed.clone().json()));
      assert.deepEqual(await preservedActive(), before); assert.equal(await database.prisma.listing.count(), count);
      const linked = await listingLinks(canonical.listing.id); assert.equal(linked.links[0].externalListingId, remote.id); assert.equal(linked.links[0].variations[0].variantId, alternate.variants[0].id);
      const again = await preview(), retained = item(again, remote.id); assert.equal(retained.outcome, "match"); assert.equal(retained.variations[0].matchedBy, "external"); assert.equal(retained.proposedTarget?.listingId, canonical.listing.id);
      assert.equal((await confirm(again.batch.id, retained)).status, 200); assert.deepEqual(await preservedActive(), before);
      assert.equal((await linksRoute.GET(request(operator), { params: Promise.resolve({ workspaceId: workspace.id, listingId: canonical.listing.id }) })).status, 404, "Metadata-only import matching does not extend an operator's draft-only access.");
    } finally { provider.setRows(rows); }
  });

  await t.test("an imported product pin protects a sparse canonical draft through older catalogue links and editor saves while allowing profile copy changes", async () => {
    const sparse = await library.create(owner, workspace.id, { title: "Sparse merchant draft with an explicit imported product", description: "Sparse draft local wording", shopId: shopA.id, channel: "etsy", requestKey: randomUUID() });
    const remote: EtsyFixtureListing = { id: "66001", title: "Provider sparse listing must retain the local draft", variations: [{ id: "6600101", sku: null }] };
    provider.setRows([...rows, remote]);
    async function sparseRecords() { return { listing: await database.prisma.listing.findUniqueOrThrow({ where: { id: sparse.listing.id } }), editor: await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: sparse.listing.id } }), catalogue: await database.prisma.productListingLink.findMany({ where: { listingId: sparse.listing.id } }), external: await database.prisma.etsyExternalListing.findMany({ where: { listingId: sparse.listing.id }, include: { variations: true } }) }; }
    try {
      const compared = await preview(), selected = item(compared, remote.id);
      const response = await confirm(compared.batch.id, selected, selection(selected, { action: "match", listingId: sparse.listing.id, productId: retained.product.product.id, variations: [{ externalVariationId: "6600101", variantId: null }] }));
      assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
      const pinned = await sparseRecords(); assert.equal(pinned.editor.productId, null); assert.equal(pinned.external[0].productId, retained.product.product.id); assert.equal(pinned.external[0].variations[0].variantId, null); assert.deepEqual(pinned.catalogue, []);
      await assert.rejects(products.linkListing(owner, workspace.id, alternate.product.id, { variantId: alternate.variants[0].id, listingId: sparse.listing.id, shopId: shopB.id, channel: "etsy" }), (error: unknown) => error instanceof ProductValidationError && error.status === 409 && error.field === "listingId");
      assert.deepEqual(await sparseRecords(), pinned, "A conflicting legacy catalogue write cannot attach another product or destination.");
      const changed = await listingRoute.PATCH(request(owner, "PATCH", { expectedVersion: sparse.editor.version, expectedTitleVersion: sparse.listing.titleVersion, requestKey: randomUUID(), productId: alternate.product.id }), { params: Promise.resolve({ workspaceId: workspace.id, listingId: sparse.listing.id }) });
      assert.equal(changed.status, 409, JSON.stringify(await changed.clone().json())); assert.equal((await changed.json()).field, "productId");
      assert.deepEqual(await sparseRecords(), pinned, "A conflicting editor request rolls back its sidecar and materialised catalogue links.");
      const profiles = createListingProfileService({ database: database.prisma, now });
      const profile = await profiles.create(owner, workspace.id, { name: "Sparse imported copy", fields: { description: "Permitted profile description on the retained imported product." }, requestKey: randomUUID() });
      const comparison = await profiles.preview(owner, workspace.id, profile.profile.id, sparse.listing.id);
      await profiles.apply(owner, workspace.id, profile.profile.id, sparse.listing.id, { versionId: comparison.version.id, expectedEditorVersion: comparison.editorVersion, expectedTitleVersion: comparison.listing.titleVersion, previewFingerprint: comparison.fingerprint, fields: ["description"], requestKey: randomUUID() });
      const updated = await sparseRecords(); assert.equal(updated.editor.productId, null); assert.equal(updated.editor.description, profile.current.fields.description); assert.equal(updated.editor.version, pinned.editor.version + 1); assert.deepEqual(updated.catalogue, []); assert.deepEqual(updated.external, pinned.external); assert.equal(updated.listing.id, pinned.listing.id); assert.equal(updated.listing.title, pinned.listing.title);
    } finally { provider.setRows(rows); }
  });

  await t.test("a legacy external identity reports Conflict when new SKU evidence disagrees with its subsequently linked canonical product", async () => {
    const legacy: EtsyFixtureListing = { id: "67001", title: "Previously unmatched legacy listing", variations: [{ id: "6700101", sku: null }] };
    provider.setRows([...rows, legacy]);
    try {
      const initial = await preview(), selected = item(initial, legacy.id), imported = await confirm(initial.batch.id, selected);
      assert.equal(imported.status, 200, JSON.stringify(await imported.clone().json()));
      const applied = item(await imported.json() as EtsyImportBatchDetail, legacy.id); assert.ok(applied.resultListingId);
      const listingId = applied.resultListingId;
      await products.linkListing(owner, workspace.id, alternate.product.id, { variantId: alternate.variants[0].id, listingId, shopId: shopA.id, channel: "etsy" });
      async function retainedCanonical() { return { listing: await database.prisma.listing.findUniqueOrThrow({ where: { id: listingId } }), editor: await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId } }), catalogue: await database.prisma.productListingLink.findMany({ where: { listingId } }), external: await database.prisma.etsyExternalListing.findMany({ where: { listingId }, include: { variations: true } }) }; }
      const before = await retainedCanonical(); assert.equal(before.editor.productId, null); assert.equal(before.external[0].productId, null); assert.equal((await library.get(owner, workspace.id, listingId)).editor.productId, alternate.product.id);
      provider.setRows([...rows, { ...legacy, variations: [{ id: "6700101", sku: a4.sku }] }]);
      const refreshed = await preview(), conflict = item(refreshed, legacy.id);
      assert.equal(conflict.outcome, "conflict"); assert.equal(conflict.proposedTarget?.listingId, listingId); assert.equal(conflict.proposedTarget?.productId, alternate.product.id); assert.match(conflict.reason, /product|retained|canonical/iu);
      assert.equal(conflict.variations[0].proposedVariantId, a4.id, "The conflicting exact SKU remains visible as evidence for an explicit choice.");
      assert.deepEqual(await retainedCanonical(), before, "Fetching and previewing preserve the merchant's subsequently chosen canonical product.");
      const rejected = await confirm(refreshed.batch.id, conflict, selection(conflict, { action: "match", listingId, productId: retained.product.product.id, variations: [{ externalVariationId: "6700101", variantId: a4.id }] }));
      assert.equal(rejected.status, 409, JSON.stringify(await rejected.clone().json())); assert.deepEqual(await retainedCanonical(), before);
    } finally { provider.setRows(rows); }
  });

  await t.test("direct requests reject unreviewed variations and foreign products, variants, local drafts and shop connections", async () => {
    const compared = await preview(), mixed = item(compared, "61002");
    const foreignDraft = await createDraftRepository(database.prisma).create(stranger, foreignWorkspace.id, { title: "Private foreign draft" });
    for (const changes of [
      { action: "create", productId: foreignProduct.product.id, variations: mixed.variations.map((variation) => ({ externalVariationId: variation.externalVariationId, variantId: foreignProduct.variants[0].id })) },
      { action: "match", listingId: foreignDraft.id, productId: foreignProduct.product.id },
      { action: "create", productId: retained.product.product.id, variations: [{ externalVariationId: "99999999", variantId: a4.id }] },
      { action: "create", ownerId: stranger.id, title: "Forged overwrite", payload: rows[0] },
    ]) { const denied = await confirm(compared.batch.id, mixed, selection(mixed, changes)); assert.ok(denied.status >= 400 && denied.status < 500, `A direct foreign or fabricated target must fail: ${denied.status}`); }
    assert.equal((await batch(compared.batch.id)).items.find((candidate) => candidate.id === mixed.id)!.status, "pending");
    const calls = provider.requests.length;
    const wrongShop = await rootRoute.POST(request(owner, "POST", { shopId: foreignShop.id, requestKey: randomUUID() }), rootContext()); assert.equal(wrongShop.status, 404);
    const wrongWorkspace = await rootRoute.POST(request(owner, "POST", { shopId: foreignShop.id, requestKey: randomUUID() }, "", foreignWorkspace.id), rootContext(foreignWorkspace.id)); assert.equal(wrongWorkspace.status, 403);
    assert.equal(provider.requests.length, calls); assert.equal((await library.get(stranger, foreignWorkspace.id, foreignDraft.id)).listing.title, foreignDraft.title);
  });

  await t.test("owner authority, verified sessions, origin and direct private reads are rechecked on every import operation", async () => {
    const compared = await preview(), pending = item(compared, "61004");
    for (const person of [null, operator, reviewer, stranger, admin]) {
      const status = person ? 403 : 401;
      assert.equal((await rootRoute.GET(request(person), rootContext())).status, status);
      assert.equal((await rootRoute.POST(request(person, "POST", { shopId: shopA.id, requestKey: randomUUID() }), rootContext())).status, status);
      assert.equal((await batchRoute.GET(request(person), batchContext(compared.batch.id))).status, status);
      const response = await confirmRoute.POST(request(person, "POST", selection(pending)), { params: Promise.resolve({ workspaceId: workspace.id, batchId: compared.batch.id, itemId: pending.id }) }); assert.equal(response.status, status);
      assert.equal((await linksRoute.GET(request(person), { params: Promise.resolve({ workspaceId: workspace.id, listingId: retained.draft.listing.id }) })).status, person?.id === operator.id ? 200 : status);
      assert.equal((await productionRoute.GET(request(person, "GET", undefined, `?market=GB&externalVariationId=6100101`), { params: Promise.resolve({ workspaceId: workspace.id, linkId: firstLinkId }) })).status, person?.id === operator.id ? 200 : status);
    }
    const consentScopes = provider.configuration.deployment.approvedScopes;
    provider.configuration.deployment.approvedScopes = ["shops_r"];
    const callCount = provider.requests.length;
    const scopeDenied = await confirm(compared.batch.id, pending, selection(pending, { action: "skip", listingId: null, productId: null, variations: [] })); assert.equal(scopeDenied.status, 403);
    assert.equal(provider.requests.length, callCount, "Lost app permission is rejected before any Etsy request or local mutation.");
    provider.configuration.deployment.approvedScopes = consentScopes;
    assert.equal((await rootRoute.POST(request(owner, "POST", { shopId: shopA.id, requestKey: randomUUID() }, "", workspace.id, "https://untrusted.example.test"), rootContext())).status, 403);
    assert.equal((await confirmRoute.POST(request(owner, "POST", selection(pending), "", workspace.id, "https://untrusted.example.test"), { params: Promise.resolve({ workspaceId: workspace.id, batchId: compared.batch.id, itemId: pending.id }) })).status, 403);
    const personal = await createDraftRepository(database.prisma).create(operator, personalWorkspace.id, { title: "Operator still has a personal draft" }); assert.equal(personal.title, "Operator still has a personal draft");
    assert.equal((await library.get(operator, workspace.id, retained.draft.listing.id)).listing.id, retained.draft.listing.id);
  });

  await t.test("transient fetch failures leave local records intact and disconnected consent cannot confirm an old preview", async () => {
    const localBefore = await localDraft(); const failedKey = randomUUID(); provider.setTransient(true);
    const failed = await rootRoute.POST(request(owner, "POST", { shopId: shopA.id, requestKey: failedKey }), rootContext()); assert.ok([409, 429, 502, 503].includes(failed.status)); assert.ok(!JSON.stringify(await failed.json()).includes("fixture_retryable_provider"));
    assert.deepEqual(await localDraft(), localBefore); provider.setTransient(false);
    const recovered = await service.preview(owner, workspace.id, { shopId: shopA.id, requestKey: failedKey }); assert.equal(recovered.items.length, 4);
    const selected = item(recovered, "61004"), counts = { listings: await database.prisma.listing.count(), links: await database.prisma.etsyExternalListing.count() };
    const stagedBefore = await database.prisma.etsyImportBatch.count(), interruptedKey = randomUUID(), gate = provider.blockSecondListingPage();
    const interrupted = service.preview(owner, workspace.id, { shopId: shopA.id, requestKey: interruptedKey });
    const interruption = assert.rejects(interrupted, (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 409));
    await gate.started; await provider.connection.disconnect(owner, workspace.id, shopA.id); gate.release(); await interruption;
    assert.equal(await database.prisma.etsyImportBatch.count(), stagedBefore, "A lost connection during pagination cannot stage an incomplete import.");
    const denied = await confirm(recovered.batch.id, selected, selection(selected, { action: "create", listingId: null, productId: null, variations: selected.variations.map((variation) => ({ externalVariationId: variation.externalVariationId, variantId: null })) })); assert.ok(denied.status >= 400 && denied.status < 500);
    assert.equal(await database.prisma.listing.count(), counts.listings); assert.equal(await database.prisma.etsyExternalListing.count(), counts.links);
    assert.equal(item(await batch(recovered.batch.id), "61004").status, "pending");
    assert.ok(provider.requests.every((entry) => entry.method === "GET")); assert.equal(outboundAttempts.length, 0);
    assert.equal(await database.prisma.order.count(), 0);
  });
});
