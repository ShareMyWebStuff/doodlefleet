import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { getDatabase } from "../lib/db";
import { createResourceRepository } from "../lib/data/resources";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createApprovalRepository } from "../lib/workspaces/approvals";
import { createShopSetupService } from "../lib/workspaces/shop-setup";
import { createListingLibraryService } from "../lib/listings/service";
import type { ListingEditorDetail, ListingLibraryResult } from "../lib/listings/policy";
import type { PricingDetail } from "../lib/pricing/service";
import { ProductValidationError } from "../lib/products/policy";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors, readyListingEditorCatalogue, type ListingEditorIdentity } from "./helpers/listing-editor-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";
import { mediaGuideImage } from "./helpers/media-pack-fixtures";
import { mockupSha } from "./helpers/mockup-fixtures";
import { setFixtureListingLibraryService } from "./helpers/listing-editor-runtime";

register(new URL("./helpers/listing-editor-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
const serial = (value: unknown) => JSON.parse(JSON.stringify(value));
function saveFields(detail: ListingEditorDetail, changes: Record<string, unknown> = {}) {
  return { expectedVersion: detail.editor.version, expectedTitleVersion: detail.listing.titleVersion, requestKey: randomUUID(), productId: detail.editor.productId, shopId: detail.editor.shopId, channel: detail.editor.channel, market: detail.editor.market, currency: detail.editor.currency, description: detail.editor.description, tags: detail.editor.tags, variants: detail.editor.variants, mediaPackVersionId: detail.editor.mediaPackVersionId, ...changes };
}

test("PP024 listing library preserves dashboard identity and assesses isolated local copy, media and approved-price overrides", async (t) => {
  const database = await createTestDatabase();
  const environmentKeys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"];
  const previous = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  const originalFetch = globalThis.fetch;
  t.after(async () => { globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const actors = await listingEditorActors(database, baseURL, secret);
  const { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, personalWorkspace, shopA, shopB, foreignShop, invitations } = actors;
  const store = renderFixtureStorage();
  let clock = new Date("2026-12-02T15:00:00Z"); const now = () => clock;
  const catalogue = await readyListingEditorCatalogue({ database: database.prisma, store, actor: owner, workspaceId: workspace.id, now });
  const foreignCatalogue = await readyListingEditorCatalogue({ database: database.prisma, store, actor: stranger, workspaceId: foreignWorkspace.id, now });
  const a4 = catalogue.product.variants.find((variant) => variant.sku === "TREX-A4-UNFRAMED")!;
  const a3 = catalogue.product.variants.find((variant) => variant.sku === "TREX-A3-OAK")!;
  assert.ok(a4); assert.ok(a3);
  let a4Price = catalogue.profiles.find((profile) => profile.profile.variantId === a4.id)!;
  const a3Price = catalogue.profiles.find((profile) => profile.profile.variantId === a3.id)!;
  const sourceProduct = await database.prisma.product.findUniqueOrThrow({ where: { id: catalogue.product.product.id } });
  const sourcePriceV1 = serial(a4Price.versions[0]);
  const service = createListingLibraryService({ database: database.prisma, storage: store.storage, now });
  setFixtureListingLibraryService(service);
  const rootRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/route");
  const itemRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/route");
  const previewRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/preview/route");
  const fileRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/media/items/[itemId]/file/route");
  const oldRoute = await import("../app/api/seller/[resource]/route");
  const oldItemRoute = await import("../app/api/workspaces/[workspaceId]/listings/[id]/route");
  const context = (listingId: string, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, listingId }) });
  const rootContext = (wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid }) });
  function request(person: ListingEditorIdentity | null, suffix = "", method = "GET", body?: unknown, wid = workspace.id, origin = baseURL) {
    return new Request(baseURL + `/api/workspaces/${wid}/listing-library` + suffix, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  }
  async function save(detail: ListingEditorDetail, changes: Record<string, unknown> = {}, person = owner) {
    const response = await itemRoute.PATCH(request(person, `/${detail.listing.id}`, "PATCH", saveFields(detail, changes)), context(detail.listing.id));
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    return response.json() as Promise<ListingEditorDetail>;
  }
  async function file(person: ListingEditorIdentity, listing: ListingEditorDetail, itemId = listing.assessment.media.items[0]?.id, url?: string) {
    const item = listing.assessment.media.items.find((entry) => entry.id === itemId); assert.ok(item);
    return fileRoute.GET(new Request(baseURL + (url ?? item.url), { headers: { cookie: person.cookie } }), { params: Promise.resolve({ workspaceId: workspace.id, listingId: listing.listing.id, itemId }) });
  }
  const networkAttempts: string[] = [];
  globalThis.fetch = async (input) => { networkAttempts.push(input instanceof Request ? input.url : String(input)); throw new Error("PP024 local verification disables every marketplace and supplier client."); };
  let legacy!: ListingEditorDetail, main!: ListingEditorDetail, other!: ListingEditorDetail;
  let mainPack!: Awaited<ReturnType<typeof catalogue.approvedPack>>;
  let oldGalleryUrl = "";

  await t.test("the dashboard's existing personal-resource writer creates one T-Rex row that the default library finds without an editor sidecar", async () => {
    const response = await oldRoute.POST(new Request(baseURL + "/api/seller/listings", { method: "POST", headers: { cookie: owner.cookie, origin: baseURL, "content-type": "application/json" }, body: JSON.stringify({ title: "T-Rex legacy nursery draft" }) }), { params: Promise.resolve({ resource: "listings" }) });
    assert.equal(response.status, 201); const { record } = await response.json();
    legacy = await service.get(owner, workspace.id, record.id);
    assert.equal(legacy.listing.title, "T-Rex legacy nursery draft"); assert.equal(legacy.listing.ownerId, owner.id); assert.equal(legacy.editor.version, 0);
    assert.equal(await database.prisma.listingEditorState.count({ where: { listingId: record.id } }), 0);
    const found = await rootRoute.GET(request(owner, "?q=T-Rex"), rootContext()); assert.equal(found.status, 200);
    const result: ListingLibraryResult = await found.json(); assert.equal(result.total, 1); assert.deepEqual(result.records.map((entry) => entry.listing.id), [record.id]);
    assert.equal(legacy.assessment.complete, false); assert.ok(legacy.assessment.missing.some((item) => item.tab === "details" && item.code === "product_missing"));
  });

  await t.test("linking a product preserves the exact existing title, ID, workspace owner and one library record while exposing the remaining tab gaps", async () => {
    const before = await database.prisma.listing.findUniqueOrThrow({ where: { id: legacy.listing.id } });
    legacy = await save(legacy, { productId: catalogue.product.product.id });
    const after = await database.prisma.listing.findUniqueOrThrow({ where: { id: before.id } });
    assert.equal(after.id, before.id); assert.equal(after.ownerId, before.ownerId); assert.equal(after.title, before.title); assert.equal(after.titleVersion, before.titleVersion);
    assert.equal(legacy.editor.productId, catalogue.product.product.id); assert.equal(legacy.assessment.variants.length, 2);
    assert.ok(legacy.assessment.missing.some((item) => item.tab === "details" && item.code === "shop_missing")); assert.ok(legacy.assessment.missing.some((item) => item.tab === "media"));
    const found = await service.list(owner, workspace.id, { q: "T-Rex legacy" }); assert.equal(found.total, 1); assert.equal(found.records[0].listing.id, before.id);
    assert.deepEqual((await service.get(owner, workspace.id, before.id)).editor, legacy.editor);
  });

  await t.test("a product-created Operator draft uses the same listings table and workspace ownership, and concurrent creation retries return one ID", async () => {
    const input = { productId: catalogue.product.product.id, shopId: shopA.id, channel: "etsy", market: "GB", currency: "GBP", requestKey: randomUUID() };
    const response = await rootRoute.POST(request(operator, "", "POST", input), rootContext()); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); main = await response.json();
    const retries = await Promise.all([service.create(operator, workspace.id, input), service.create(operator, workspace.id, input)]);
    assert.equal(retries[0].listing.id, main.listing.id); assert.equal(retries[1].listing.id, main.listing.id);
    assert.equal(main.listing.ownerId, owner.id); assert.equal(main.listing.title, catalogue.product.product.name); assert.equal(main.editor.variants.length, 2);
    assert.equal(await database.prisma.listing.count({ where: { id: main.listing.id } }), 1);
    other = await service.create(owner, workspace.id, { ...input, requestKey: randomUUID(), title: "Separate T-Rex draft" });
    assert.notEqual(other.listing.id, main.listing.id);
    mainPack = await catalogue.approvedPack(main.listing.id, shopA.id); const otherPack = await catalogue.approvedPack(other.listing.id, shopA.id);
    main = await save(main, { description: "A warm T-Rex nursery print with A4 and oak-framed A3 options.", tags: ["nursery", "T-Rex", "wall art"], mediaPackVersionId: mainPack.versions[0].id });
    other = await save(other, { description: "A separate listing-specific description.", tags: ["separate nursery"], mediaPackVersionId: otherPack.versions[0].id });
    assert.equal(main.assessment.complete, true); assert.equal(other.assessment.complete, true);
    assert.deepEqual(main.assessment.media.items.map((item) => item.id), mainPack.versions[0].manifest.items.map((item) => item.id));
  });

  await t.test("title, description, tags and one valid price override survive refresh and saved preview without mutating product, approved price or sibling draft", async () => {
    const sibling = serial(await service.get(owner, workspace.id, other.listing.id));
    main = await save(main, { title: "T-Rex personalised nursery wall art", description: "This listing's warmer copy and oak-frame details.", tags: ["T-Rex gift", "nursery wall art"], variants: main.editor.variants.map((selection) => selection.variantId === a4.id ? { ...selection, priceOverrideMinor: 2200 } : selection) }, operator);
    const previewResponse = await previewRoute.GET(request(operator, `/${main.listing.id}/preview`), context(main.listing.id)); assert.equal(previewResponse.status, 200);
    const preview: ListingEditorDetail = await previewResponse.json();
    assert.equal(preview.listing.title, "T-Rex personalised nursery wall art"); assert.equal(preview.editor.description, "This listing's warmer copy and oak-frame details."); assert.deepEqual(preview.editor.tags, ["T-Rex gift", "nursery wall art"]);
    const price = preview.assessment.variants.find((variant) => variant.id === a4.id)!; assert.equal(price.salePrice?.itemPriceMinor, 2200); assert.equal(price.salePrice?.discountMinor, 200); assert.equal(price.salePrice?.netPriceMinor, 2000); assert.equal(price.salePrice?.overridden, true); assert.equal(price.salePrice?.valid, true);
    assert.deepEqual(await database.prisma.product.findUniqueOrThrow({ where: { id: sourceProduct.id } }), sourceProduct);
    assert.deepEqual(serial((await catalogue.pricing.get(owner, workspace.id, a4Price.profile.id)).versions[0]), sourcePriceV1);
    assert.deepEqual(serial(await service.get(owner, workspace.id, other.listing.id)), sibling);
    assert.equal((await database.prisma.listing.findUniqueOrThrow({ where: { id: main.listing.id } })).title, main.listing.title);
    assert.equal(main.assessment.media.items[0].id, mainPack.versions[0].manifest.heroId);
    assert.equal(networkAttempts.length, 0);
  });

  await t.test("source restoration changes only the chosen title or price and keeps listing-specific copy and the original source records", async () => {
    const description = main.editor.description, tags = main.editor.tags;
    main = await save(main, { restoreTitleFromProduct: true, variants: main.editor.variants.map((selection) => ({ ...selection, priceOverrideMinor: null })) });
    assert.equal(main.listing.title, catalogue.product.product.name); assert.equal(main.editor.description, description); assert.deepEqual(main.editor.tags, tags);
    assert.equal(main.assessment.variants.find((variant) => variant.id === a4.id)?.salePrice?.itemPriceMinor, 2000);
    assert.equal(main.assessment.variants.find((variant) => variant.id === a4.id)?.salePrice?.overridden, false);
    assert.deepEqual(await database.prisma.product.findUniqueOrThrow({ where: { id: sourceProduct.id } }), sourceProduct);
    const titleVersion = main.listing.titleVersion;
    main = await save(main, { restoreTitleFromProduct: true }); assert.equal(main.listing.titleVersion, titleVersion, "An unchanged source-title save cannot invalidate PP005 title consent.");
  });

  await t.test("server price assessment saves incomplete floor and discount exceptions independently and never treats local task or source approval as new consent", async () => {
    main = await save(main, { variants: main.editor.variants.map((selection) => ({ ...selection, priceOverrideMinor: selection.variantId === a4.id ? 1999 : 2499 })) });
    assert.equal(main.assessment.complete, false);
    for (const variantId of [a4.id, a3.id]) { const variant = main.assessment.variants.find((entry) => entry.id === variantId)!; assert.equal(variant.checks.withinLimits, false); assert.equal(variant.salePrice?.valid, false); assert.ok(main.assessment.missing.some((item) => item.tab === "variants" && item.variantId === variantId && item.code === "price_exception_required")); }
    assert.match(main.assessment.variants.find((entry) => entry.id === a4.id)!.checks.failures.join(" "), /discount/iu);
    assert.match(main.assessment.variants.find((entry) => entry.id === a3.id)!.checks.failures.join(" "), /floor/iu);
    assert.deepEqual(serial((await catalogue.pricing.get(owner, workspace.id, a4Price.profile.id)).versions[0]), sourcePriceV1);
    main = await save(main, { variants: main.editor.variants.map((selection) => ({ ...selection, priceOverrideMinor: null })) }); assert.equal(main.assessment.complete, true);
  });

  await t.test("a source's exact approved exception applies only unchanged and is not inherited by a different listing-specific price", async () => {
    const inputs = { ...a4Price.current.snapshot.inputs, itemPriceMinor: 2000, discountMinor: 0, minNetItemPriceMinor: 2100 };
    let exception: PricingDetail = await catalogue.pricing.create(owner, workspace.id, { variantId: a4.id, market: "US", requestKey: randomUUID(), inputs, costMode: "assumption", sourceReference: "Explicit local fixture assumptions for a US-market GBP quote; no FX conversion.", exceptionRequestedReason: "Approve this exact source price below its merchant floor." });
    const review = await catalogue.pricing.requestApproval(owner, workspace.id, exception.profile.id, { revision: 1, dueDate: "2026-12-04", changeSummary: "Exact exception for the source, not for any later listing override." });
    await catalogue.approvals.decide(owner, workspace.id, review.id, { titleVersion: review.titleVersion, pricingRevision: review.pricing!.revision, decision: "approved", reason: "Owner explicitly accepts only the exact GBP20 source exception." }); exception = await catalogue.pricing.get(owner, workspace.id, exception.profile.id);
    let draft = await service.create(owner, workspace.id, { productId: catalogue.product.product.id, shopId: shopA.id, channel: "etsy", market: "US", currency: "GBP", requestKey: randomUUID() });
    draft = await save(draft, { variants: draft.editor.variants.map((selection) => ({ ...selection, enabled: selection.variantId === a4.id, pricingVersionId: selection.variantId === a4.id ? exception.versions[0].id : null, priceOverrideMinor: null })) });
    assert.equal(draft.assessment.variants.find((variant) => variant.id === a4.id)?.checks.sourceExceptionApplied, true);
    draft = await save(draft, { variants: draft.editor.variants.map((selection) => ({ ...selection, priceOverrideMinor: selection.variantId === a4.id ? 1999 : null })) });
    assert.equal(draft.assessment.variants.find((variant) => variant.id === a4.id)?.checks.sourceExceptionApplied, false);
    assert.ok(draft.assessment.missing.some((item) => item.code === "price_exception_required" && item.variantId === a4.id));
    assert.equal((await catalogue.pricing.getVersion(owner, workspace.id, exception.profile.id, 1)).snapshot.inputs.itemPriceMinor, 2000);
  });

  await t.test("title search and shop/channel/completeness filters include legacy drafts and run before bounded pagination", async () => {
    const drafts = createDraftRepository(database.prisma);
    for (let index = 0; index < 30; index++) await drafts.create(owner, workspace.id, { title: `Page-fixture T-Rex ${String(index).padStart(2, "0")}` });
    const one = await service.list(owner, workspace.id, { q: "Page-fixture", page: 1 }), two = await service.list(owner, workspace.id, { q: "Page-fixture", page: 2 });
    assert.equal(one.total, 30); assert.equal(one.records.length, 25); assert.equal(two.total, 30); assert.equal(two.records.length, 5); assert.equal(new Set([...one.records, ...two.records].map((entry) => entry.listing.id)).size, 30);
    const complete = await service.list(owner, workspace.id, { completeness: "complete", shopId: shopA.id, channel: "etsy" }); assert.ok(complete.records.some((entry) => entry.listing.id === main.listing.id));
    const incomplete = await service.list(owner, workspace.id, { completeness: "incomplete", q: "T-Rex legacy", channel: "unassigned" }); assert.equal(incomplete.total, 1); assert.equal(incomplete.records[0].listing.id, legacy.listing.id);
    const otherShop = await service.list(owner, workspace.id, { shopId: shopB.id }); assert.equal(otherShop.total, 0);
    const response = await rootRoute.GET(request(owner, `?q=${encodeURIComponent(main.listing.title)}&shopId=${shopA.id}&channel=etsy&completeness=complete`), rootContext()); assert.equal(response.status, 200); assert.ok(((await response.json()) as ListingLibraryResult).records.some((entry) => entry.listing.id === main.listing.id));
  });

  await t.test("changing destination saves the same draft but removes the old shop's gallery from preview and denies its formerly valid image URL", async () => {
    const before = await service.get(owner, workspace.id, main.listing.id); const hero = before.assessment.media.items[0]; assert.ok(hero); oldGalleryUrl = hero.url;
    const oldFile = await file(owner, before); assert.equal(oldFile.status, 200); const originalBytes = Buffer.from(await oldFile.arrayBuffer()); assert.equal(mockupSha(originalBytes), hero.checksum);
    main = await save(before, { shopId: shopB.id });
    assert.equal(main.listing.id, before.listing.id); assert.equal(main.editor.mediaPackVersionId, before.editor.mediaPackVersionId);
    assert.equal(main.assessment.media.eligible, false); assert.deepEqual(main.assessment.media.items, []); assert.ok(main.assessment.missing.some((item) => item.tab === "media" && item.code === "media_destination_mismatch"));
    const preview = await service.preview(owner, workspace.id, main.listing.id); assert.deepEqual(preview.assessment.media.items, []);
    const deniedImage = await file(owner, before, hero.id, oldGalleryUrl); assert.ok([403, 404, 409].includes(deniedImage.status));
    assert.deepEqual((await catalogue.packs.download(owner, workspace.id, mainPack.pack.id, { itemId: hero.id, version: 1 })).bytes, originalBytes, "The historical PP018 source stays retrievable by its authorised exact-version route.");
    main = await save(main, { shopId: shopA.id }); assert.equal(main.assessment.media.eligible, true);
    const setup = createShopSetupService({ database: database.prisma, now });
    const previousSetup = (await setup.get(owner, workspace.id, shopA.id)).configuration;
    const changedSetup = await setup.save(owner, workspace.id, shopA.id, { revision: previousSetup.revision, channel: "shopify", content: previousSetup.content });
    const changedShopPreview = await service.preview(owner, workspace.id, main.listing.id);
    assert.equal(changedShopPreview.editor.channel, "etsy", "Changing the shop does not silently rewrite an existing listing destination.");
    assert.equal(changedShopPreview.assessment.media.eligible, false);
    assert.deepEqual(changedShopPreview.assessment.media.items, []);
    assert.ok(changedShopPreview.assessment.missing.some((item) => item.code === "shop_channel_mismatch"));
    assert.equal((await file(owner, main, hero.id, oldGalleryUrl)).status, 404, "An old Etsy gallery URL cannot bypass the shop's newly saved channel.");
    await setup.save(owner, workspace.id, shopA.id, { revision: changedSetup.revision, channel: previousSetup.channel, content: previousSetup.content });
    main = await service.get(owner, workspace.id, main.listing.id); assert.equal(main.assessment.media.eligible, true);
  });

  await t.test("approved gallery URLs bind the exact version and checksum when a stable guide item changes", async () => {
    const guideItem = main.assessment.media.items.find((item) => item.kind === "size-guide")!; assert.ok(guideItem);
    const before = main, bytes = await mediaGuideImage("detail");
    const upload = await catalogue.assets.beginUpload(owner, workspace.id, mainPack.pack.id, { requestKey: randomUUID(), filename: "Replacement size guide.png", contentType: "image/png", byteSize: bytes.length }); store.upload(upload.upload.url, bytes); const replacement = await catalogue.assets.completeUpload(owner, workspace.id, mainPack.pack.id, { assetId: upload.assetId });
    mainPack = await catalogue.packs.save(owner, workspace.id, mainPack.pack.id, { revision: mainPack.current.number, heroId: mainPack.current.heroId, requirements: mainPack.current.requirements, items: mainPack.current.items.map((item) => ({ id: item.id, kind: item.kind, altText: item.altText, source: item.id === guideItem.id ? { kind: "asset", assetId: replacement.id } : item.source.kind === "scene" ? { kind: "scene", sceneRevisionId: item.source.sceneRevisionId } : { kind: "asset", assetId: item.source.assetId } })) });
    mainPack = await catalogue.packs.approve(owner, workspace.id, mainPack.pack.id, { revision: mainPack.current.number, inspectedGallery: true });
    main = await save(main, { mediaPackVersionId: mainPack.versions[0].id });
    const updated = main.assessment.media.items.find((item) => item.id === guideItem.id)!; assert.notEqual(updated.checksum, guideItem.checksum); assert.notEqual(updated.url, guideItem.url);
    assert.ok([403, 404, 409].includes((await file(owner, before, guideItem.id, guideItem.url)).status));
    const result = await file(owner, main, updated.id); assert.equal(result.status, 200); assert.deepEqual(Buffer.from(await result.arrayBuffer()), bytes);
    const forged = new URL(updated.url, baseURL); forged.searchParams.set("checksum", "0".repeat(64)); assert.ok([400, 403, 404, 409].includes((await file(owner, main, updated.id, forged.pathname + forged.search)).status));
  });

  await t.test("approved price selection changes at its exact effective time and retained draft prices never silently float to new fees or amounts", async () => {
    clock = new Date("2026-12-02T15:10:00Z");
    a4Price = await catalogue.pricing.save(owner, workspace.id, a4Price.profile.id, { expectedRevision: a4Price.current.number, requestKey: randomUUID(), costMode: "assumption", sourceReference: "Later explicit local price/cost/fee assumptions, retained separately from the earlier quote.", inputs: { ...a4Price.current.snapshot.inputs, itemPriceMinor: 2500, productionCostMinor: 900, shippingCostMinor: 450, listingFeeMinor: 200 }, effectiveFrom: "2026-12-02T15:30:00.000Z" });
    const review = await catalogue.pricing.requestApproval(owner, workspace.id, a4Price.profile.id, { revision: a4Price.current.number, dueDate: "2026-12-04", changeSummary: "Future source price must not silently overwrite saved listing prices." });
    clock = new Date("2026-12-02T15:11:00Z"); await catalogue.approvals.decide(owner, workspace.id, review.id, { titleVersion: review.titleVersion, pricingRevision: review.pricing!.revision, decision: "approved", reason: "Owner accepts the exact future source." });
    clock = new Date("2026-12-02T15:29:59.999Z"); assert.equal((await service.preview(owner, workspace.id, main.listing.id)).assessment.variants.find((variant) => variant.id === a4.id)?.checks.sourceCurrent, true);
    clock = new Date("2026-12-02T15:30:00.000Z"); main = await service.get(owner, workspace.id, main.listing.id);
    const stale = main.assessment.variants.find((variant) => variant.id === a4.id)!; assert.equal(stale.sourcePrice?.itemPriceMinor, 2000); assert.equal(stale.currentPrice?.itemPriceMinor, 2500); assert.equal(stale.checks.sourceCurrent, false); assert.ok(main.assessment.missing.some((item) => item.code === "price_source_outdated"));
    assert.equal((await service.get(owner, workspace.id, other.listing.id)).assessment.variants.find((variant) => variant.id === a4.id)?.salePrice?.itemPriceMinor, 2000);
    main = await save(main, { variants: main.editor.variants.map((selection) => selection.variantId === a4.id ? { ...selection, pricingVersionId: stale.currentPrice!.id } : selection) }); assert.equal(main.assessment.variants.find((variant) => variant.id === a4.id)?.salePrice?.itemPriceMinor, 2500);
    assert.deepEqual(serial(await catalogue.pricing.getVersion(owner, workspace.id, a4Price.profile.id, 1)), sourcePriceV1);
  });

  await t.test("changing currency or channel saves incomplete work without converting an old price or exposing the old destination gallery", async () => {
    const original = main;
    main = await save(main, { currency: "USD", channel: "shopify" }); assert.equal(main.listing.id, original.listing.id); assert.equal(main.assessment.complete, false); assert.deepEqual(main.assessment.media.items, []);
    assert.ok(main.assessment.missing.some((item) => item.code === "shop_channel_mismatch")); assert.ok(main.assessment.missing.some((item) => item.code === "price_missing"));
    assert.ok(main.assessment.variants.filter((variant) => variant.enabled).every((variant) => variant.salePrice === null));
    main = await save(main, { currency: "GBP", channel: "etsy" }); assert.equal(main.assessment.media.eligible, true);
  });

  await t.test("legacy title and catalogue writers preserve consent, existing source identity and later product links", async () => {
    const before = await service.get(owner, workspace.id, main.listing.id), state = serial(before.editor);
    const approvals = createApprovalRepository(database.prisma, { now }); const review = await approvals.request(operator, workspace.id, main.listing.id, { titleVersion: before.listing.titleVersion, approverId: owner.id, dueDate: "2026-12-04", changeSummary: "Title consent stays versioned through the richer draft editor." });
    const response = await oldItemRoute.PATCH(new Request(baseURL + `/api/workspaces/${workspace.id}/listings/${main.listing.id}`, { method: "PATCH", headers: { cookie: operator.cookie, origin: baseURL, "content-type": "application/json" }, body: JSON.stringify({ title: "T-Rex corrected through the existing draft API" }) }), { params: Promise.resolve({ workspaceId: workspace.id, id: main.listing.id }) }); assert.equal(response.status, 200);
    assert.equal((await approvals.get(owner, workspace.id, review.id)).status, "superseded");
    const stale = await itemRoute.PATCH(request(operator, `/${main.listing.id}`, "PATCH", saveFields(before, { description: "A stale browser must not overwrite the later title." })), context(main.listing.id)); assert.equal(stale.status, 409);
    main = await service.get(owner, workspace.id, main.listing.id); assert.equal(main.listing.title, "T-Rex corrected through the existing draft API"); assert.deepEqual(serial(main.editor), state);
    assert.equal((await service.preview(owner, workspace.id, main.listing.id)).listing.title, main.listing.title);
    const titleOnly = await service.create(owner, workspace.id, { title: "Title-only editor later linked by the existing product screen", requestKey: randomUUID() });
    assert.equal(titleOnly.editor.productId, null);
    await catalogue.products.linkListing(operator, workspace.id, catalogue.product.product.id, { variantId: a4.id, listingId: titleOnly.listing.id, shopId: shopB.id, channel: "etsy" });
    const savedState = await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: titleOnly.listing.id } });
    const inferred = await service.get(owner, workspace.id, titleOnly.listing.id);
    assert.equal(inferred.listing.title, titleOnly.listing.title);
    assert.equal(inferred.editor.version, titleOnly.editor.version);
    assert.equal(inferred.editor.productId, catalogue.product.product.id);
    assert.equal(inferred.editor.shopId, shopB.id);
    assert.equal(inferred.editor.channel, "etsy");
    assert.deepEqual(inferred.editor.variants.map((selection) => selection.variantId), [a4.id]);
    assert.deepEqual(await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: titleOnly.listing.id } }), savedState, "Inferring a legitimate late legacy link must not write during GET.");
    const resumed = await save(inferred);
    assert.equal(resumed.editor.productId, catalogue.product.product.id);
    assert.equal((await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: titleOnly.listing.id } })).productId, catalogue.product.product.id, "Saving unchanged inferred values materialises the legitimate catalogue association.");
    let alternate = await catalogue.products.createProduct(owner, workspace.id, { name: "Other local catalogue source", type: "digital", artworkId: catalogue.scenes.print.artworkId });
    alternate = await catalogue.products.addVariant(owner, workspace.id, alternate.product.id, { sku: "PP024-OTHER-LOCAL-SOURCE", status: "active" });
    const untouchedShop = await actors.shops.create(owner, workspace.id, { name: "Fresh destination has no historic product link" });
    assert.equal(await database.prisma.productListingLink.count({ where: { listingId: main.listing.id, shopId: untouchedShop.id } }), 0);
    await assert.rejects(catalogue.products.linkListing(owner, workspace.id, alternate.product.id, { variantId: alternate.variants[0].id, listingId: main.listing.id, shopId: untouchedShop.id, channel: "etsy" }), (error: unknown) => error instanceof ProductValidationError && error.field === "listingId" && error.status === 409);
    assert.equal(await database.prisma.productListingLink.count({ where: { listingId: main.listing.id, productId: alternate.product.id } }), 0, "The old product screen cannot attach a conflicting source through another destination.");
    assert.equal((await service.get(owner, workspace.id, main.listing.id)).editor.productId, catalogue.product.product.id);
  });

  await t.test("direct input cannot link another workspace's product, shop, approved price or gallery and rejected saves leave the last version intact", async () => {
    const foreignDraft = await createResourceRepository(database.prisma).create(stranger, "listings", { title: "Other merchant's private T-Rex" });
    const foreignPack = await foreignCatalogue.approvedPack(foreignDraft.id, foreignShop.id);
    const source = await catalogue.products.createProduct(stranger, foreignWorkspace.id, { name: "Foreign product", type: "digital", artworkId: catalogue.scenes.print.artworkId }).then(() => null, (error: unknown) => error);
    assert.ok(source && typeof source === "object", "Even fixture catalogue setup must reject cross-workspace artwork.");
    const before = await service.get(owner, workspace.id, main.listing.id);
    for (const changes of [{ productId: foreignCatalogue.product.product.id }, { shopId: foreignShop.id }, { variants: before.editor.variants.map((selection) => ({ ...selection, variantId: foreignCatalogue.product.variants[0].id })) }, { variants: before.editor.variants.map((selection) => ({ ...selection, pricingVersionId: foreignCatalogue.profiles[0].versions[0].id })) }, { mediaPackVersionId: foreignPack.versions[0].id }, { actorId: stranger.id, ownerId: stranger.id }]) {
      const response = await itemRoute.PATCH(request(owner, `/${main.listing.id}`, "PATCH", saveFields(before, changes)), context(main.listing.id)); assert.ok([400, 404, 409].includes(response.status), JSON.stringify(await response.clone().json()));
      assert.deepEqual(serial(await service.get(owner, workspace.id, main.listing.id)), serial(before));
    }
    assert.equal((await service.list(stranger, foreignWorkspace.id, { q: "T-Rex" })).records[0].listing.id, foreignDraft.id);
  });

  await t.test("Reviewer read-only projection keeps buyer-facing drafts private without exposing catalogue source costs or edit authority", async () => {
    const response = await itemRoute.GET(request(reviewer, `/${main.listing.id}`), context(main.listing.id)); assert.equal(response.status, 200);
    const viewed: ListingEditorDetail = await response.json(); assert.equal(viewed.permissions.canEdit, false); assert.equal(viewed.listing.title, main.listing.title); assert.deepEqual(viewed.options.products, []); assert.deepEqual(viewed.options.shops, []);
    const text = JSON.stringify(viewed); for (const field of ["productionCostMinor", "shippingCostMinor", "paymentFixedMinor", "assumptionReference", "encryptedCredential", "buyerEmail"]) assert.ok(!text.includes(field), field);
    assert.equal((await file(reviewer, main)).status, 200);
    assert.equal((await itemRoute.PATCH(request(reviewer, `/${main.listing.id}`, "PATCH", saveFields(main)), context(main.listing.id))).status, 403);
    for (const person of [stranger, admin]) {
      assert.equal((await rootRoute.GET(request(person, "?q=T-Rex"), rootContext())).status, 403);
      assert.equal((await itemRoute.GET(request(person, `/${main.listing.id}`), context(main.listing.id))).status, 403);
      assert.equal((await previewRoute.GET(request(person, `/${main.listing.id}/preview`), context(main.listing.id))).status, 403);
      assert.equal((await file(person, main)).status, 403);
    }
    assert.equal((await rootRoute.GET(request(null), rootContext())).status, 401);
    assert.equal((await itemRoute.PATCH(request(owner, `/${main.listing.id}`, "PATCH", saveFields(main), workspace.id, "https://foreign.example.test"), context(main.listing.id))).status, 403);
  });

  await t.test("revocation blocks an already-open edit and fresh or in-flight private reads while the Operator's personal draft writer remains personal", async () => {
    const before = await service.get(operator, workspace.id, main.listing.id), image = before.assessment.media.items[0]; assert.ok(image);
    const read = store.storage.read.bind(store.storage); let entered!: () => void, resume!: () => void;
    const waiting = new Promise<void>((done) => { entered = done; }), released = new Promise<void>((done) => { resume = done; });
    store.storage.read = async (key, limit) => { entered(); await released; return read(key, limit); };
    const pending = file(operator, before);
    const reachedRead = await Promise.race([waiting.then(() => true), pending.then(() => false)]);
    if (!reachedRead) { const response = await pending; resume(); store.storage.read = read; assert.fail(`The authorised gallery request failed before its private read: ${response.status} ${await response.text()}`); }
    await invitations.revoke(owner, workspace.id, operator.id); resume();
    assert.equal((await pending).status, 403); store.storage.read = read;
    const saved = await itemRoute.PATCH(request(operator, `/${main.listing.id}`, "PATCH", saveFields(before, { title: "Revoked edit must not be written" })), context(main.listing.id)); assert.equal(saved.status, 403);
    assert.equal((await previewRoute.GET(request(operator, `/${main.listing.id}/preview`), context(main.listing.id))).status, 403);
    assert.equal((await file(operator, before)).status, 403);
    const unchanged = await service.get(owner, workspace.id, main.listing.id);
    assert.deepEqual(serial(unchanged.listing), serial(before.listing)); assert.deepEqual(serial(unchanged.editor), serial(before.editor));
    const personal = await oldRoute.POST(new Request(baseURL + "/api/seller/listings", { method: "POST", headers: { cookie: operator.cookie, origin: baseURL, "content-type": "application/json" }, body: JSON.stringify({ title: "Operator personal draft still works" }) }), { params: Promise.resolve({ resource: "listings" }) }); assert.equal(personal.status, 201);
    const { record } = await personal.json(); assert.equal((await database.prisma.listing.findUniqueOrThrow({ where: { id: record.id } })).workspaceId, personalWorkspace.id); assert.equal((await database.prisma.listing.findUniqueOrThrow({ where: { id: record.id } })).ownerId, operator.id);
    assert.equal(networkAttempts.length, 0, "Saving, previewing and reading private gallery bytes make no marketplace or supplier call.");
    assert.equal(await database.prisma.order.count(), 0); assert.equal(await database.prisma.marketplaceConnection.count(), 0);
    assert.equal((await catalogue.pricing.getVersion(owner, workspace.id, a3Price.profile.id, 1)).snapshot.inputs.itemPriceMinor, 3000);
  });
});
