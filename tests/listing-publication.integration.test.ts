import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { getDatabase } from "../lib/db";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createApprovalRepository } from "../lib/workspaces/approvals";
import { createListingProfileService } from "../lib/listing-profiles/service";
import { createShopSetupService } from "../lib/workspaces/shop-setup";
import { createListingPublicationService } from "../lib/listing-publication/service";
import type { ListingPublicationReview } from "../lib/listing-publication/policy";
import { validateListingForPublication } from "../lib/listing-publication/rules";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors, type ListingEditorIdentity } from "./helpers/listing-editor-fixtures";
import { listingProfileSaveFields } from "./helpers/listing-profile-fixtures";
import { publicationFixtureSettings, readyListingPublicationDraft } from "./helpers/listing-publication-fixtures";
import { setFixtureListingPublicationService } from "./helpers/listing-publication-runtime";
import { setFixtureListingLibraryService } from "./helpers/listing-editor-runtime";
import { renderFixtureStorage } from "./helpers/render-storage";

register(new URL("./helpers/listing-publication-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
function confirmation(review: ListingPublicationReview, changes: Record<string, unknown> = {}) {
  return { fingerprint: review.fingerprint, requestKey: randomUUID(), reviewedSnapshot: review.snapshot, note: "Owner inspected this exact saved listing and destination.", ...changes };
}
function immutableHistory(value: Record<string, unknown>) { return Object.fromEntries(Object.entries(value).filter(([field]) => field !== "isCurrent")); }

test("PP026 publication sign-off validates and approves the exact destination-specific saved listing through real sessions", async (t) => {
  const database = await createTestDatabase();
  const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const actors = await listingEditorActors(database, baseURL, secret);
  const { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, personalWorkspace, shopA, shopB, invitations } = actors;
  const store = renderFixtureStorage(); let clock = new Date("2026-12-02T17:00:00Z"); const now = () => clock;
  const retained = await readyListingPublicationDraft({ database: database.prisma, actor: owner, workspaceId: workspace.id, store, now }, shopA.id);
  const { library } = retained; let kingfisher = retained.draft;
  const a4VariantId = retained.product.variants.find((variant) => variant.sku === "TREX-A4-UNFRAMED")!.id;
  const setup = createShopSetupService({ database: database.prisma });
  const shop = await setup.get(owner, workspace.id, shopA.id);
  await setup.save(owner, workspace.id, shopA.id, { revision: shop.configuration?.revision ?? 0, channel: "etsy", content: { ...shop.configuration!.content, delivery: { destinations: "GB - United Kingdom", processingEstimate: "Made to order; dispatch in 1 to 3 business days." } } });
  const service = createListingPublicationService({ database: database.prisma, storage: store.storage, now });
  setFixtureListingPublicationService(service); setFixtureListingLibraryService(library);
  const route = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/publication/route");
  const signoffRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/publication/signoff/route");
  const historyRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/publication/history/[approvalId]/route");
  const fileRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/publication/history/[approvalId]/media/[itemId]/file/route");
  const decisionRoute = await import("../app/api/workspaces/[workspaceId]/approvals/[id]/decision/route");
  const context = (listingId = kingfisher.listing.id, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, listingId }) });
  function request(person: ListingEditorIdentity | null, method = "GET", body?: unknown, suffix = "", listingId = kingfisher.listing.id, wid = workspace.id, origin = baseURL) {
    return new Request(`${baseURL}/api/workspaces/${wid}/listing-library/${listingId}/publication${suffix}`, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  }
  async function get(person = owner, listingId = kingfisher.listing.id, wid = workspace.id) {
    const response = await route.GET(request(person, "GET", undefined, "", listingId, wid), context(listingId, wid));
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); assert.match(response.headers.get("cache-control") ?? "", /no-store/u);
    return response.json() as Promise<ListingPublicationReview>;
  }
  async function saveSettings(review: ListingPublicationReview, changes: Record<string, unknown>, person = operator) {
    const response = await route.PATCH(request(person, "PATCH", { expectedVersion: review.settings.version, requestKey: randomUUID(), content: { ...review.settings.content, ...changes } }), context());
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); return get();
  }
  async function signoff(review: ListingPublicationReview, person: ListingEditorIdentity | null = owner, changes: Record<string, unknown> = {}) {
    return signoffRoute.POST(request(person, "POST", confirmation(review, changes), "/signoff"), context());
  }
  async function approve(input?: ListingPublicationReview) {
    const response = await signoff(input ?? await get()); assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    const fresh = await get(); assert.ok(fresh.currentApproval); assert.equal(fresh.currentApproval.fingerprint, fresh.fingerprint); return fresh;
  }
  async function history(approvalId: string, person: ListingEditorIdentity | null = owner, listingId = kingfisher.listing.id, wid = workspace.id) {
    return historyRoute.GET(request(person, "GET", undefined, `/history/${approvalId}`, listingId, wid), { params: Promise.resolve({ workspaceId: wid, listingId, approvalId }) });
  }
  async function historyFile(approvalId: string, itemId: string, person: ListingEditorIdentity | null = owner, listingId = kingfisher.listing.id, wid = workspace.id) {
    return fileRoute.GET(request(person, "GET", undefined, `/history/${approvalId}/media/${itemId}/file`, listingId, wid), { params: Promise.resolve({ workspaceId: wid, listingId, approvalId, itemId }) });
  }
  const attempts: string[] = [];
  globalThis.fetch = async (input) => { attempts.push(input instanceof Request ? input.url : String(input)); throw new Error("PP026 validation and sign-off must not call a marketplace or supplier."); };
  let review!: ListingPublicationReview, firstApprovalId = "", firstHistory: unknown, firstHeroBytes!: Uint8Array;

  await t.test("missing universal attributes and physical delivery are blocking, with exact editor targets and versioned official sources", async () => {
    review = await get();
    review = await saveSettings(review, { ...publicationFixtureSettings, whoMade: "", shippingProfileId: "" });
    const codes = review.validation.blocking.map((issue) => issue.code);
    assert.ok(codes.includes("etsy_who_made")); assert.ok(codes.includes("etsy_shipping_profile"));
    assert.equal(review.validation.blocking.find((issue) => issue.code === "etsy_who_made")!.focus, "publication-who-made");
    assert.equal(review.validation.blocking.find((issue) => issue.code === "etsy_shipping_profile")!.focus, "publication-shipping-profile");
    const variantTargets = validateListingForPublication({ detail: { ...review.detail, assessment: { ...review.detail.assessment, missing: [{ tab: "variants", code: "variant_retired", variantId: a4VariantId, message: "Retired offered option" }, { tab: "variants", code: "price_exception_required", variantId: a4VariantId, message: "Listing override needs review" }] } }, settings: review.settings.content, shopDelivery: review.shopDelivery });
    assert.equal(variantTargets.blocking.find((issue) => issue.code === "pp_listing_variant_retired")!.focus, `listing-offer-${a4VariantId}`);
    assert.equal(variantTargets.blocking.find((issue) => issue.code === "pp_listing_price_exception_required")!.focus, `listing-price-${a4VariantId}`);
    assert.equal(review.currentApproval, null); assert.equal(review.permissions.canSignoff, true);
    assert.equal(review.validation.ruleSet.id, "etsy-listing-review"); assert.ok(review.validation.ruleSet.version);
    assert.ok(review.validation.ruleSet.sources.length > 1);
    for (const issue of review.validation.blocking) { assert.ok(issue.field); assert.ok(issue.message); }
    const denied = await signoff(review); assert.ok([400, 409, 422].includes(denied.status));
    assert.equal(await database.prisma.approvalRequest.count({ where: { workspaceId: workspace.id, subjectKind: "listing_publication" } }), 0);
  });

  await t.test("fixing required values permits owner approval while image-size and SEO advice remain nonblocking", async () => {
    review = await saveSettings(review, { whoMade: publicationFixtureSettings.whoMade, shippingProfileId: publicationFixtureSettings.shippingProfileId });
    assert.deepEqual(review.validation.blocking, []); assert.ok(review.validation.advisories.some((issue) => issue.code === "seo_media_size"));
    const draftBefore = await database.prisma.listing.findUniqueOrThrow({ where: { id: kingfisher.listing.id } });
    let timeReads = 0;
    const advancingClock = createListingPublicationService({ database: database.prisma, storage: store.storage, now: () => new Date(clock.getTime() + timeReads++ * 1000) });
    const timedReview = await advancingClock.get(owner, workspace.id, kingfisher.listing.id); timeReads = 0;
    const timedApproval = await advancingClock.signoff(owner, workspace.id, kingfisher.listing.id, confirmation(timedReview));
    assert.equal(timeReads, 1, "Validation and its recorded consent share one server-time linearisation point, even when the clock advances.");
    assert.equal(timedApproval.currentApproval!.createdAt.getTime(), clock.getTime());
    review = await approve(review); const approved = review.currentApproval!; firstApprovalId = approved.approvalId;
    assert.equal(approved.actorId, owner.id); assert.equal(approved.ruleSetVersion, review.validation.ruleSet.version);
    assert.deepEqual(approved.snapshot.destination, review.snapshot.destination); assert.equal(approved.snapshot.destination.shopId, shopA.id);
    assert.equal(approved.snapshot.destination.channel, "etsy"); assert.deepEqual(approved.snapshot.listing, review.snapshot.listing);
    assert.deepEqual(await database.prisma.listing.findUniqueOrThrow({ where: { id: kingfisher.listing.id } }), draftBefore);
    const requestRow = await database.prisma.approvalRequest.findUniqueOrThrow({ where: { id: approved.approvalId } });
    assert.equal(requestRow.subjectKind, "listing_publication"); assert.equal(requestRow.status, "approved"); assert.equal(requestRow.decisionActorId, owner.id); assert.ok(requestRow.decisionAt);
    assert.ok(await database.prisma.approvalEvent.count({ where: { approvalRequestId: approved.approvalId, event: "approved" } }));
    const historyResponse = await history(firstApprovalId); assert.equal(historyResponse.status, 200); firstHistory = immutableHistory(await historyResponse.json());
    const hero = approved.snapshot.media.heroId!; const response = await historyFile(firstApprovalId, hero); assert.equal(response.status, 200); firstHeroBytes = new Uint8Array(await response.arrayBuffer()); assert.ok(firstHeroBytes.length);
  });

  await t.test("verified channel boundaries remain blocking while optional tags, image recommendations and conventions are identified separately", () => {
    const validate = (detail = structuredClone(review.detail), settings = { ...review.settings.content }) => validateListingForPublication({ detail, settings, shopDelivery: review.shopDelivery });
    const base = validate(); assert.deepEqual(base.blocking, []);
    assert.ok(base.advisories.some((issue) => issue.code === "seo_tags" && issue.origin === "seo"));
    assert.ok(base.advisories.some((issue) => issue.code === "seller_recorded_metadata" && issue.origin === "seller_convention"));
    const title = structuredClone(review.detail); title.listing.title = "x".repeat(140); assert.ok(!validate(title).blocking.some((issue) => issue.code === "etsy_title_length"));
    title.listing.title += "x"; assert.ok(validate(title).blocking.some((issue) => issue.code === "etsy_title_length" && issue.origin === "channel"));
    title.listing.title = "Kingfisher 🐦 print"; assert.ok(validate(title).blocking.some((issue) => issue.code === "etsy_title_characters"));
    title.listing.title = "Bird & botanical & print"; assert.ok(validate(title).blocking.some((issue) => issue.code === "etsy_title_punctuation"));
    const tags = structuredClone(review.detail); tags.editor.tags = []; assert.ok(!validate(tags).blocking.some((issue) => issue.field === "tags"));
    tags.editor.tags = Array.from({ length: 14 }, (_, index) => `tag ${index}`); assert.ok(validate(tags).blocking.some((issue) => issue.code === "etsy_tag_count"));
    tags.editor.tags = ["x".repeat(21), "#invalid"]; const invalidTags = validate(tags); assert.ok(invalidTags.blocking.some((issue) => issue.code === "etsy_tag_length")); assert.ok(invalidTags.blocking.some((issue) => issue.code === "etsy_tag_characters"));
    tags.editor.tags = ["Maple™", "Élodie-Rose", "bird's print"]; assert.ok(!validate(tags).blocking.some((issue) => issue.code === "etsy_tag_characters"));
    const images = structuredClone(review.detail); images.assessment.media.items = Array.from({ length: 21 }, (_, index) => ({ ...images.assessment.media.items[0], id: `fixture-image-${index}` })); assert.ok(validate(images).blocking.some((issue) => issue.code === "etsy_media_count"));
    const digital = structuredClone(review.detail); digital.assessment.product!.type = "digital"; assert.ok(validate(digital).blocking.some((issue) => issue.code === "etsy_digital_variants"));
    const quantity = validate(undefined, { ...review.settings.content, quantity: 0 }); assert.ok(quantity.blocking.some((issue) => issue.code === "etsy_quantity" && issue.origin === "channel"));
    const noPolicy = validate(undefined, { ...review.settings.content, returnPolicyId: "", returnPolicyExemption: "" }); assert.ok(noPolicy.blocking.some((issue) => issue.code === "pp_return_policy_evidence" && issue.origin === "seller_convention"));
    assert.ok(!validate(undefined, { ...review.settings.content, returnPolicyId: "", returnPolicyExemption: "Fixture merchant checked shop-country exemption separately from the sales market." }).blocking.some((issue) => issue.code === "pp_return_policy_evidence"));
    assert.ok(validate(undefined, { ...review.settings.content, returnPolicyId: "not-an-id", returnPolicyExemption: "A reference cannot make an invalid ID valid." }).blocking.some((issue) => issue.code === "etsy_return_policy_id"));
    const shopDelivery = validateListingForPublication({ detail: review.detail, settings: review.settings.content, shopDelivery: { destinations: null, processingEstimate: null } });
    for (const code of ["pp_shop_delivery", "pp_shop_processing"]) { const issue = shopDelivery.blocking.find((entry) => entry.code === code)!; assert.equal(issue.tab, "shop"); assert.ok(issue.href.includes(`/shops/${shopA.id}/setup?`)); }
    const price = structuredClone(review.detail); assert.ok(price.assessment.variants[0].salePrice); price.assessment.variants[0].salePrice.netPriceMinor = 0; const convention = validate(price); assert.ok(convention.blocking.some((issue) => issue.code === "pp_positive_price" && issue.origin === "seller_convention"));
    for (const issue of [...invalidTags.blocking, ...quantity.blocking, ...convention.blocking]) { assert.ok(issue.fix); assert.ok(issue.href.includes(`/${kingfisher.listing.id}?`)); assert.ok(issue.focus); assert.ok(issue.source.id); assert.ok(issue.source.url === null || issue.source.url.startsWith("https://")); }
  });

  await t.test("same-revision confirmations and concurrent retries retain one original sign-off and unchanged saves keep it current", async () => {
    const body = confirmation(review), count = await database.prisma.approvalRequest.count({ where: { workspaceId: workspace.id, subjectKind: "listing_publication" } });
    const responses = await Promise.all([signoffRoute.POST(request(owner, "POST", body, "/signoff"), context()), signoffRoute.POST(request(owner, "POST", body, "/signoff"), context())]);
    for (const response of responses) assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    assert.equal(await database.prisma.approvalRequest.count({ where: { workspaceId: workspace.id, subjectKind: "listing_publication" } }), count);
    kingfisher = await library.get(owner, workspace.id, kingfisher.listing.id);
    await library.save(owner, workspace.id, kingfisher.listing.id, listingProfileSaveFields(kingfisher));
    review = await get(); assert.equal(review.currentApproval?.approvalId, firstApprovalId);
    assert.deepEqual(immutableHistory(await (await history(firstApprovalId)).json()), firstHistory);
  });

  await t.test("owner confirmation revalidates a stale price preview and reports the changed values without approving the new price", async () => {
    const stale = review, count = review.history.length;
    kingfisher = await library.get(owner, workspace.id, kingfisher.listing.id);
    kingfisher = await library.save(operator, workspace.id, kingfisher.listing.id, listingProfileSaveFields(kingfisher, { variants: kingfisher.editor.variants.map((variant) => variant.variantId === a4VariantId ? { ...variant, priceOverrideMinor: 2300 } : variant) }));
    const response = await signoff(stale); assert.equal(response.status, 409); const result = await response.json();
    assert.ok(Array.isArray(result.changedFields) && result.changedFields.length); assert.ok(result.currentReview || result.review);
    review = await get(); assert.equal(review.currentApproval, null); assert.equal(review.history.length, count);
    review = await approve(review); assert.equal(review.history.length, count + 1); assert.notEqual(review.currentApproval!.approvalId, firstApprovalId);
    assert.notDeepEqual(review.currentApproval!.snapshot.variants, review.history.find((entry) => entry.approvalId === firstApprovalId)!.snapshot.variants);
  });

  await t.test("a profile copy edit or offered-variant change requires fresh sign-off while every earlier decision stays retrievable", async () => {
    const profiles = createListingProfileService({ database: database.prisma, now });
    const profile = await profiles.create(owner, workspace.id, { name: "Publication copy revision", fields: { description: "Revised Kingfisher buyer-facing description for the exact listing sign-off." }, requestKey: randomUUID() });
    const comparison = await profiles.preview(operator, workspace.id, profile.profile.id, kingfisher.listing.id);
    await profiles.apply(operator, workspace.id, profile.profile.id, kingfisher.listing.id, { versionId: comparison.version.id, expectedEditorVersion: comparison.editorVersion, expectedTitleVersion: comparison.listing.titleVersion, previewFingerprint: comparison.fingerprint, fields: ["description"], requestKey: randomUUID() });
    review = await get(); assert.equal(review.currentApproval, null); review = await approve(review);
    await createDraftRepository(database.prisma).update(operator, workspace.id, kingfisher.listing.id, { title: "Kingfisher botanical wall art" });
    review = await get(); assert.equal(review.currentApproval, null); review = await approve(review);
    kingfisher = await library.get(owner, workspace.id, kingfisher.listing.id);
    kingfisher = await library.save(owner, workspace.id, kingfisher.listing.id, listingProfileSaveFields(kingfisher, { variants: kingfisher.editor.variants.map((variant, index) => index === 1 ? { ...variant, enabled: false } : variant) }));
    review = await get(); assert.equal(review.currentApproval, null); review = await approve(review);
    assert.deepEqual(immutableHistory(await (await history(firstApprovalId)).json()), firstHistory);
  });

  await t.test("replacing the selected hero needs a new sign-off and old approved image bytes remain private and retrievable", async () => {
    let pack = await retained.packs.get(owner, workspace.id, retained.pack.pack.id);
    const oldHero = pack.current.heroId, newHero = pack.current.items.find((item) => item.kind === "scene" && item.id !== oldHero)!.id;
    pack = await retained.packs.save(owner, workspace.id, pack.pack.id, { revision: pack.current.number, heroId: newHero, requirements: pack.current.requirements, items: pack.current.items.map((item) => ({ id: item.id, kind: item.kind, altText: item.altText, source: item.source.kind === "scene" ? { kind: "scene", sceneRevisionId: item.source.sceneRevisionId } : { kind: "asset", assetId: item.source.assetId } })) });
    pack = await retained.packs.approve(owner, workspace.id, pack.pack.id, { revision: pack.current.number, inspectedGallery: true });
    kingfisher = await library.get(owner, workspace.id, kingfisher.listing.id);
    kingfisher = await library.save(owner, workspace.id, kingfisher.listing.id, listingProfileSaveFields(kingfisher, { mediaPackVersionId: pack.versions[0].id }));
    review = await get(); assert.equal(review.currentApproval, null); assert.equal(review.snapshot.media.heroId, newHero);
    review = await approve(review); assert.equal(review.currentApproval!.snapshot.media.heroId, newHero);
    const original = review.history.find((entry) => entry.approvalId === firstApprovalId)!; assert.notEqual(original.snapshot.media.heroId, newHero);
    assert.deepEqual(immutableHistory(await (await history(firstApprovalId)).json()), firstHistory);
    const response = await historyFile(firstApprovalId, original.snapshot.media.heroId!); assert.equal(response.status, 200); assert.deepEqual(new Uint8Array(await response.arrayBuffer()), firstHeroBytes);
  });

  await t.test("approval belongs to its exact shop and channel and unsupported channels cannot inherit Etsy validation", async () => {
    const approved = review.currentApproval!;
    kingfisher = await library.get(owner, workspace.id, kingfisher.listing.id);
    kingfisher = await library.save(owner, workspace.id, kingfisher.listing.id, listingProfileSaveFields(kingfisher, { shopId: shopB.id }));
    review = await get(); assert.equal(review.currentApproval, null); assert.equal(review.snapshot.destination.shopId, shopB.id); assert.ok(review.validation.blocking.length);
    assert.equal((await signoff(review)).status, 400);
    kingfisher = await library.save(owner, workspace.id, kingfisher.listing.id, listingProfileSaveFields(kingfisher, { shopId: shopA.id, channel: "shopify" }));
    review = await get(); assert.equal(review.currentApproval, null); assert.ok(review.validation.blocking.length); assert.equal((await signoff(review)).status, 400);
    kingfisher = await library.save(owner, workspace.id, kingfisher.listing.id, listingProfileSaveFields(kingfisher, { channel: "etsy" }));
    review = await get(); assert.equal(review.currentApproval?.approvalId, approved.approvalId);
  });

  await t.test("only the owner may confirm; generic PP005 decisions cannot bypass publication validation or mint another approval", async () => {
    const count = review.history.length;
    for (const person of [operator, reviewer, stranger, admin, null]) assert.equal((await signoff(review, person)).status, person ? 403 : 401);
    const requestRow = await database.prisma.approvalRequest.findUniqueOrThrow({ where: { id: firstApprovalId } });
    const response = await decisionRoute.POST(new Request(`${baseURL}/api/workspaces/${workspace.id}/approvals/${firstApprovalId}/decision`, { method: "POST", headers: { cookie: owner.cookie, origin: baseURL, "content-type": "application/json" }, body: JSON.stringify({ titleVersion: requestRow.titleVersion, decision: "approved", reason: "Attempted generic publication bypass." }) }), { params: Promise.resolve({ workspaceId: workspace.id, id: firstApprovalId }) });
    assert.ok([400, 403, 409].includes(response.status)); assert.equal((await get()).history.length, count);
    const original = await database.prisma.listingPublicationSignoff.findUniqueOrThrow({ where: { approvalRequestId: firstApprovalId } });
    await assert.rejects(database.prisma.listingPublicationSignoff.update({ where: { id: original.id }, data: { note: "Rewriting consent is forbidden." } }));
    await assert.rejects(database.prisma.listingPublicationSignoff.delete({ where: { id: original.id } }));
    await assert.rejects(database.prisma.approvalRequest.update({ where: { id: firstApprovalId }, data: { decisionReason: "Rewriting the PP005 consent is forbidden." } }));
    await assert.rejects(database.prisma.approvalRequest.delete({ where: { id: firstApprovalId } }));
    assert.deepEqual(immutableHistory(await (await history(firstApprovalId)).json()), firstHistory);
    await assert.rejects(createApprovalRepository(database.prisma).request(owner, workspace.id, kingfisher.listing.id, { subjectKind: "listing_publication", titleVersion: kingfisher.listing.titleVersion, dueDate: "2026-12-04", changeSummary: "Cannot create a publication approval through the title request path." }));
  });

  await t.test("cross-workspace reads, settings, history and private files are denied and client snapshots cannot replace effective server values", async () => {
    const foreign = await createDraftRepository(database.prisma).create(stranger, foreignWorkspace.id, { title: "Another merchant's private listing" });
    assert.equal((await route.GET(request(owner, "GET", undefined, "", foreign.id), context(foreign.id))).status, 404);
    for (const person of [stranger, admin, reviewer, null]) {
      assert.equal((await route.GET(request(person), context())).status, person ? 403 : 401);
      assert.equal((await history(firstApprovalId, person)).status, person ? 403 : 401);
      assert.equal((await historyFile(firstApprovalId, review.history[0].snapshot.media.heroId!, person)).status, person ? 403 : 401);
    }
    assert.equal((await route.PATCH(request(owner, "PATCH", { expectedVersion: review.settings.version, requestKey: randomUUID(), content: publicationFixtureSettings }, "", foreign.id), context(foreign.id))).status, 404);
    assert.equal((await signoffRoute.POST(request(owner, "POST", confirmation(review), "/signoff", foreign.id), context(foreign.id))).status, 404);
    for (const changes of [{ snapshot: { title: "Injected snapshot" } }, { actorId: operator.id }, { shopId: shopB.id }, { ruleSetVersion: "unverified" }]) assert.equal((await signoff(review, owner, changes)).status, 400);
    assert.equal((await signoffRoute.POST(request(owner, "POST", confirmation(review), "/signoff", kingfisher.listing.id, workspace.id, "https://untrusted.example.test"), context())).status, 403);
  });

  await t.test("revoked members cannot use an already-open settings form or request historical files while their personal workspace remains usable", async () => {
    const opened = await get(operator), read = store.storage.read;
    store.storage.read = async (...args) => { const bytes = await read(...args); await invitations.revoke(owner, workspace.id, operator.id); return bytes; };
    const inFlight = await historyFile(firstApprovalId, review.history.find((entry) => entry.approvalId === firstApprovalId)!.snapshot.media.heroId!, operator);
    store.storage.read = read; assert.equal(inFlight.status, 403);
    assert.equal((await route.PATCH(request(operator, "PATCH", { expectedVersion: opened.settings.version, requestKey: randomUUID(), content: publicationFixtureSettings }), context())).status, 403);
    assert.equal((await route.GET(request(operator), context())).status, 403);
    assert.equal((await history(firstApprovalId, operator)).status, 403);
    assert.equal((await historyFile(firstApprovalId, review.history[0].snapshot.media.heroId!, operator)).status, 403);
    const own = await createDraftRepository(database.prisma).create(operator, personalWorkspace.id, { title: "Operator personal draft after delegated revocation" });
    assert.equal((await database.prisma.listing.findUniqueOrThrow({ where: { id: own.id } })).workspaceId, personalWorkspace.id);
  });

  assert.deepEqual(attempts, [], "Reviewing, revalidating, sign-off and historical file retrieval make zero marketplace/supplier calls.");
  assert.deepEqual((await library.get(owner, workspace.id, retained.sibling.listing.id)).editor, retained.sibling.editor);
  clock = new Date("2026-12-02T17:01:00Z");
});
