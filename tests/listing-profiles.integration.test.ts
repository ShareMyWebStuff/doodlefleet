import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { getDatabase } from "../lib/db";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createListingProfileService } from "../lib/listing-profiles/service";
import type { ListingProfileApplyResult, ListingProfileDetail, ListingProfilePreview } from "../lib/listing-profiles/policy";
import { ListingProfileValidationError, profileFields, profileSelection } from "../lib/listing-profiles/policy";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors, type ListingEditorIdentity } from "./helpers/listing-editor-fixtures";
import { listingProfileSaveFields, readyListingProfileDraft } from "./helpers/listing-profile-fixtures";
import { setFixtureListingProfileService } from "./helpers/listing-profile-runtime";
import { setFixtureListingLibraryService } from "./helpers/listing-editor-runtime";
import { renderFixtureStorage } from "./helpers/render-storage";

register(new URL("./helpers/listing-profile-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
const serial = (value: unknown) => JSON.parse(JSON.stringify(value));
function applicationFields(preview: ListingProfilePreview, fields: string[], changes: Record<string, unknown> = {}) {
  return { versionId: preview.version.id, expectedEditorVersion: preview.editorVersion, expectedTitleVersion: preview.listing.titleVersion, previewFingerprint: preview.fingerprint, fields, requestKey: randomUUID(), ...changes };
}

test("PP025 reusable fields distinguish omission from included blanks and reject protected fields and unsupported selections", () => {
  const fields = profileFields({ description: "  ", tags: [], channel: "", market: "gb" });
  assert.deepEqual(fields, { description: "", tags: [], channel: "", market: "GB" });
  assert.equal(Object.hasOwn(fields, "currency"), false);
  for (const protectedField of ["title", "shopId", "ownerId", "productId", "sku", "variants", "prices", "priceOverrideMinor", "mediaPackVersionId", "images", "status"]) {
    assert.throws(() => profileFields({ [protectedField]: "protected" }), ListingProfileValidationError, protectedField);
    assert.throws(() => profileSelection([protectedField]), ListingProfileValidationError, protectedField);
  }
  assert.throws(() => profileSelection([]), ListingProfileValidationError);
  assert.throws(() => profileSelection(["description", "description"]), ListingProfileValidationError);
  assert.throws(() => profileFields({ tags: ["botanical", "BOTANICAL"] }), (error: unknown) => error instanceof ListingProfileValidationError && error.field === "tags");
  assert.throws(() => profileFields({ market: "United Kingdom" }), (error: unknown) => error instanceof ListingProfileValidationError && error.field === "market");
});

test("PP025 profile comparisons apply exact selected local fields and retain immutable version/application history under real sessions", async (t) => {
  const database = await createTestDatabase();
  const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const actors = await listingEditorActors(database, baseURL, secret);
  const { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, personalWorkspace, shopA, invitations } = actors;
  const store = renderFixtureStorage(), now = () => new Date("2026-12-02T16:00:00Z");
  const retained = await readyListingProfileDraft({ database: database.prisma, actor: owner, workspaceId: workspace.id, store, now }, shopA.id);
  const { library } = retained;
  let kingfisher = retained.draft;
  const service = createListingProfileService({ database: database.prisma, now });
  setFixtureListingProfileService(service); setFixtureListingLibraryService(library);
  const profilesRoute = await import("../app/api/workspaces/[workspaceId]/listing-profiles/route");
  const profileRoute = await import("../app/api/workspaces/[workspaceId]/listing-profiles/[profileId]/route");
  const listingRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/profiles/route");
  const previewRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/profiles/[profileId]/preview/route");
  const applyRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/profiles/[profileId]/apply/route");
  const rootContext = (wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid }) });
  const profileContext = (profileId: string, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, profileId }) });
  const listingContext = (listingId: string, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, listingId }) });
  const context = (profileId: string, listingId: string, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, profileId, listingId }) });
  function request(person: ListingEditorIdentity | null, pathname: string, method = "GET", body?: unknown, origin = baseURL) {
    return new Request(baseURL + pathname, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  }
  const profilePath = (id = "", wid = workspace.id) => `/api/workspaces/${wid}/listing-profiles${id ? `/${id}` : ""}`;
  const draftPath = (listingId: string, profileId: string, action: string, wid = workspace.id) => `/api/workspaces/${wid}/listing-library/${listingId}/profiles/${profileId}/${action}`;
  async function preview(profileId: string, listingId = kingfisher.listing.id, person = operator) {
    const response = await previewRoute.POST(request(person, draftPath(listingId, profileId, "preview"), "POST", {}), context(profileId, listingId));
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    return response.json() as Promise<ListingProfilePreview>;
  }
  async function apply(comparison: ListingProfilePreview, fields: string[], person = operator, changes: Record<string, unknown> = {}) {
    return applyRoute.POST(request(person, draftPath(comparison.listing.id, comparison.profile.id, "apply"), "POST", applicationFields(comparison, fields, changes)), context(comparison.profile.id, comparison.listing.id));
  }
  const attempts: string[] = [];
  globalThis.fetch = async (input) => { attempts.push(input instanceof Request ? input.url : String(input)); throw new Error("PP025 local profile application must not call a marketplace or supplier."); };
  let botanical!: ListingProfileDetail;
  let untouchedPreview!: ListingProfilePreview;
  let newProfileDraftId = "";

  await t.test("named profiles explicitly retain only chosen fields; concurrent create retries produce one immutable version", async () => {
    const body = { name: "Botanical wall prints", fields: { description: "A botanical wall print for a warm, nature-inspired home.", tags: ["botanical wall art", "nature print"] }, requestKey: randomUUID() };
    const response = await profilesRoute.POST(request(owner, profilePath(), "POST", body), rootContext());
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); botanical = await response.json();
    const repeats = await Promise.all([service.create(owner, workspace.id, body), service.create(owner, workspace.id, body)]);
    assert.equal(repeats[0].profile.id, botanical.profile.id); assert.equal(repeats[1].profile.id, botanical.profile.id);
    assert.equal(botanical.current.number, 1); assert.deepEqual(Object.keys(botanical.current.fields).sort(), ["description", "tags"]);
    assert.equal(await database.prisma.listingProfile.count({ where: { workspaceId: workspace.id } }), 1);
    assert.equal(await database.prisma.listingProfileVersion.count({ where: { profileId: botanical.profile.id } }), 1);
  });

  await t.test("opening and cancelling comparisons does not write draft state, create applications or silently change offered prices", async () => {
    const before = await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: kingfisher.listing.id } });
    const listingBefore = await database.prisma.listing.findUniqueOrThrow({ where: { id: kingfisher.listing.id } });
    untouchedPreview = await preview(botanical.profile.id);
    assert.equal(untouchedPreview.listing.id, kingfisher.listing.id);
    const description = untouchedPreview.candidates.find((item) => item.field === "description")!;
    assert.equal(description.current, kingfisher.editor.description); assert.equal(description.proposed, botanical.current.fields.description); assert.equal(description.applicable, true);
    const tags = untouchedPreview.candidates.find((item) => item.field === "tags")!;
    assert.deepEqual(tags.current, kingfisher.editor.tags); assert.deepEqual(tags.proposed, botanical.current.fields.tags);
    assert.equal(untouchedPreview.candidates.find((item) => item.field === "currency")?.included, false);
    assert.deepEqual(await preview(botanical.profile.id), untouchedPreview);
    assert.deepEqual(await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: kingfisher.listing.id } }), before);
    assert.deepEqual(await database.prisma.listing.findUniqueOrThrow({ where: { id: kingfisher.listing.id } }), listingBefore);
    assert.equal(await database.prisma.listingProfileApplication.count(), 0);
  });

  await t.test("description-only confirmation preserves original tags, SKU, price, media, title, owner and draft ID after refresh", async () => {
    const before = await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: kingfisher.listing.id } });
    const sibling = serial(await library.get(owner, workspace.id, retained.sibling.listing.id));
    const product = await database.prisma.product.findUniqueOrThrow({ where: { id: retained.product.product.id } });
    const variants = await database.prisma.productVariant.findMany({ where: { productId: product.id }, orderBy: { id: "asc" } });
    const prices = await database.prisma.pricingVersion.findMany({ where: { workspaceId: workspace.id }, orderBy: { id: "asc" } });
    const image = kingfisher.assessment.media.items[0];
    const fileBefore = await library.downloadMedia(owner, workspace.id, kingfisher.listing.id, image.id, { versionId: retained.pack.versions[0].id, checksum: image.checksum });
    const response = await apply(untouchedPreview, ["description"]); assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    const result: ListingProfileApplyResult = await response.json();
    assert.deepEqual(result.application.fields, ["description"]); assert.deepEqual(result.application.before, { description: before.description }); assert.deepEqual(result.application.after, { description: botanical.current.fields.description });
    assert.equal(result.application.actorId, operator.id); assert.equal(result.application.versionId, botanical.current.id); assert.equal(result.application.createdAt, now().toISOString());
    kingfisher = await library.get(owner, workspace.id, kingfisher.listing.id);
    const after = await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: kingfisher.listing.id } });
    assert.equal(kingfisher.editor.description, botanical.current.fields.description); assert.deepEqual(after.tags, before.tags); assert.deepEqual(after.variants, before.variants);
    assert.equal(after.mediaPackVersionId, before.mediaPackVersionId); assert.equal(after.productId, before.productId); assert.equal(after.shopId, before.shopId);
    assert.equal(kingfisher.listing.id, retained.draft.listing.id); assert.equal(kingfisher.listing.title, retained.draft.listing.title); assert.equal(kingfisher.listing.titleVersion, retained.draft.listing.titleVersion); assert.equal(kingfisher.listing.ownerId, owner.id);
    assert.deepEqual(await database.prisma.product.findUniqueOrThrow({ where: { id: product.id } }), product);
    assert.deepEqual(await database.prisma.productVariant.findMany({ where: { productId: product.id }, orderBy: { id: "asc" } }), variants);
    assert.deepEqual(await database.prisma.pricingVersion.findMany({ where: { workspaceId: workspace.id }, orderBy: { id: "asc" } }), prices);
    assert.deepEqual(await library.downloadMedia(owner, workspace.id, kingfisher.listing.id, image.id, { versionId: retained.pack.versions[0].id, checksum: image.checksum }), fileBefore);
    assert.deepEqual(serial(await library.get(owner, workspace.id, retained.sibling.listing.id)), sibling);
  });

  await t.test("a new legacy title-only draft uses the same record and receives the exact replacement tag list only on confirmation", async () => {
    const fresh = await createDraftRepository(database.prisma).create(owner, workspace.id, { title: "New botanical title-only draft" });
    newProfileDraftId = fresh.id;
    assert.equal(await database.prisma.listingEditorState.count({ where: { listingId: fresh.id } }), 0);
    const comparison = await preview(botanical.profile.id, fresh.id);
    assert.equal(await database.prisma.listingEditorState.count({ where: { listingId: fresh.id } }), 0);
    const response = await apply(comparison, ["description", "tags"], owner); assert.equal(response.status, 200);
    const reopened = await library.get(owner, workspace.id, fresh.id);
    assert.equal(reopened.listing.id, fresh.id); assert.equal(reopened.listing.title, fresh.title); assert.equal(reopened.listing.ownerId, owner.id);
    assert.deepEqual(reopened.editor.tags, botanical.current.fields.tags); assert.equal(reopened.editor.description, botanical.current.fields.description);
    assert.equal(reopened.editor.productId, null); assert.deepEqual(reopened.editor.variants, []); assert.equal(reopened.editor.mediaPackVersionId, null);
  });

  await t.test("an older catalogue link added after a sparse editor save stays virtual and profile application does not pin newly available prices", async () => {
    const fresh = await createDraftRepository(database.prisma).create(owner, workspace.id, { title: "Legacy catalogue-linked Kingfisher" });
    const opened = await library.get(owner, workspace.id, fresh.id);
    await library.save(owner, workspace.id, fresh.id, listingProfileSaveFields(opened, { description: "Original sparse draft wording." }));
    await retained.products.linkListing(owner, workspace.id, retained.product.product.id, { listingId: fresh.id, shopId: shopA.id, variantId: retained.product.variants[0].id, channel: "etsy" });
    const before = await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: fresh.id } });
    assert.equal(before.productId, null); assert.deepEqual(before.variants, []);
    const comparison = await preview(botanical.profile.id, fresh.id);
    assert.deepEqual(await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: fresh.id } }), before);
    assert.equal((await apply(comparison, ["description"])).status, 200);
    const after = await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: fresh.id } });
    assert.equal(after.productId, before.productId); assert.equal(after.shopId, before.shopId); assert.equal(after.channel, before.channel);
    assert.deepEqual(after.variants, before.variants); assert.equal(after.mediaPackVersionId, before.mediaPackVersionId);
    const reopened = await library.get(owner, workspace.id, fresh.id);
    assert.equal(reopened.editor.description, botanical.current.fields.description); assert.equal(reopened.editor.productId, retained.product.product.id);
    assert.deepEqual(reopened.editor.variants.map((variant) => variant.pricingVersionId), [null]);
    assert.equal(reopened.listing.id, fresh.id); assert.equal(reopened.listing.title, fresh.title);
  });

  await t.test("a selected supported setting changes independently without repricing or replacing protected destination records", async () => {
    const settings = await service.create(owner, workspace.id, { name: "Local listing defaults", fields: { market: "us", currency: "USD", channel: "shopify" }, requestKey: randomUUID() });
    const comparison = await preview(settings.profile.id), before = await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: kingfisher.listing.id } });
    assert.equal(comparison.candidates.find((item) => item.field === "market")?.current, "GB");
    assert.equal(comparison.candidates.find((item) => item.field === "market")?.proposed, "US");
    assert.equal((await apply(comparison, ["market"])).status, 200);
    const after = await database.prisma.listingEditorState.findUniqueOrThrow({ where: { listingId: kingfisher.listing.id } });
    assert.equal(after.market, "US"); assert.equal(after.currency, before.currency); assert.equal(after.channel, before.channel); assert.equal(after.shopId, before.shopId);
    assert.deepEqual(after.variants, before.variants); assert.equal(after.mediaPackVersionId, before.mediaPackVersionId);
    kingfisher = await library.get(owner, workspace.id, kingfisher.listing.id);
    assert.ok(kingfisher.assessment.missing.some((item) => item.tab === "variants"));
    kingfisher = await library.save(owner, workspace.id, kingfisher.listing.id, listingProfileSaveFields(kingfisher, { market: "GB" }));
  });

  await t.test("included blank values are visible and skipped while omitted fields remain distinct and cannot clear existing content", async () => {
    const blank = await service.create(owner, workspace.id, { name: "Blank values are safe", fields: { description: "  ", tags: ["replacement botanical tag"], channel: "" }, requestKey: randomUUID() });
    assert.equal(blank.current.fields.description, ""); assert.equal(blank.current.fields.channel, ""); assert.equal(Object.hasOwn(blank.current.fields, "market"), false);
    const comparison = await preview(blank.profile.id);
    assert.equal(comparison.candidates.find((item) => item.field === "description")?.blank, true);
    assert.equal(comparison.candidates.find((item) => item.field === "description")?.applicable, false);
    assert.equal(comparison.candidates.find((item) => item.field === "market")?.included, false);
    const before = await library.get(owner, workspace.id, kingfisher.listing.id);
    for (const field of ["description", "channel", "market"]) { const rejected = await apply(comparison, [field]); assert.equal(rejected.status, 400); }
    assert.equal((await apply(comparison, ["tags"])).status, 200);
    kingfisher = await library.get(owner, workspace.id, kingfisher.listing.id);
    assert.equal(kingfisher.editor.description, before.editor.description); assert.equal(kingfisher.editor.channel, before.editor.channel); assert.equal(kingfisher.editor.market, before.editor.market);
    assert.deepEqual(kingfisher.editor.tags, ["replacement botanical tag"]);
    assert.deepEqual(kingfisher.editor.variants, before.editor.variants); assert.equal(kingfisher.editor.mediaPackVersionId, before.editor.mediaPackVersionId);
  });

  await t.test("profile revisions identify earlier users and compare the draft's latest local wording without changing it or siblings", async () => {
    kingfisher = await library.save(owner, workspace.id, kingfisher.listing.id, listingProfileSaveFields(kingfisher, { description: "Merchant's locally revised Kingfisher wording." }));
    const before = serial(kingfisher), sibling = serial(await library.get(owner, workspace.id, retained.sibling.listing.id));
    const originalVersion = botanical.current;
    const stale = await preview(botanical.profile.id);
    const body = { expectedVersion: botanical.profile.currentVersion, requestKey: randomUUID(), name: "Botanical wall prints", fields: { description: "Revised profile wording with warmer botanical detail.", tags: ["botanical wall art", "nature print", "warm palette"] } };
    const response = await profileRoute.PATCH(request(owner, profilePath(botanical.profile.id), "PATCH", body), profileContext(botanical.profile.id)); assert.equal(response.status, 200); botanical = await response.json();
    const duplicate = await service.revise(owner, workspace.id, botanical.profile.id, body); assert.equal(duplicate.current.id, botanical.current.id);
    assert.equal(botanical.current.number, 2); assert.deepEqual(botanical.versions.find((version) => version.id === originalVersion.id), originalVersion);
    const affected = botanical.affectedDrafts.find((draft) => draft.listingId === kingfisher.listing.id)!;
    assert.ok(affected); assert.equal(affected.earlierVersion, true); assert.equal(affected.version, 1); assert.deepEqual(affected.fields, ["description"]);
    assert.deepEqual(serial(await library.get(owner, workspace.id, kingfisher.listing.id)), before);
    const comparison = await preview(botanical.profile.id);
    assert.equal(comparison.candidates.find((item) => item.field === "description")?.current, "Merchant's locally revised Kingfisher wording.");
    assert.equal(comparison.candidates.find((item) => item.field === "description")?.proposed, botanical.current.fields.description);
    assert.equal((await apply(stale, ["description"])).status, 409);
    assert.deepEqual(serial(await library.get(owner, workspace.id, kingfisher.listing.id)), before);
    assert.deepEqual(serial(await library.get(owner, workspace.id, retained.sibling.listing.id)), sibling);
  });

  await t.test("explicit reapplication replaces only selected fields and identical concurrent retries retain one original application", async () => {
    const comparison = await preview(botanical.profile.id), body = applicationFields(comparison, ["description"]);
    const oldTags = kingfisher.editor.tags, count = await database.prisma.listingProfileApplication.count();
    const responses = await Promise.all([applyRoute.POST(request(operator, draftPath(kingfisher.listing.id, botanical.profile.id, "apply"), "POST", body), context(botanical.profile.id, kingfisher.listing.id)), applyRoute.POST(request(operator, draftPath(kingfisher.listing.id, botanical.profile.id, "apply"), "POST", body), context(botanical.profile.id, kingfisher.listing.id))]);
    assert.deepEqual(responses.map((response) => response.status), [200, 200]);
    const values: ListingProfileApplyResult[] = await Promise.all(responses.map((response) => response.json()));
    assert.equal(values[0].application.id, values[1].application.id); assert.equal(values[0].application.createdAt, values[1].application.createdAt);
    assert.equal(await database.prisma.listingProfileApplication.count(), count + 1);
    kingfisher = await library.get(owner, workspace.id, kingfisher.listing.id);
    assert.equal(kingfisher.editor.description, botanical.current.fields.description); assert.deepEqual(kingfisher.editor.tags, oldTags);
    const detail = await service.get(owner, workspace.id, botanical.profile.id);
    const current = detail.affectedDrafts.find((draft) => draft.listingId === kingfisher.listing.id)!; assert.equal(current.earlierVersion, false); assert.equal(current.version, 2);
    const historyResponse = await listingRoute.GET(request(owner, `/api/workspaces/${workspace.id}/listing-library/${kingfisher.listing.id}/profiles`), listingContext(kingfisher.listing.id)); assert.equal(historyResponse.status, 200);
    const history = await historyResponse.json(); assert.ok(history.applications.some((item: { version: number }) => item.version === 1)); assert.ok(history.applications.some((item: { version: number }) => item.version === 2));
  });

  await t.test("reapplying only tags from version two retains description provenance from version one in affected drafts", async () => {
    const before = await library.get(owner, workspace.id, newProfileDraftId);
    const comparison = await preview(botanical.profile.id, newProfileDraftId);
    assert.equal((await apply(comparison, ["tags"])).status, 200);
    const after = await library.get(owner, workspace.id, newProfileDraftId);
    assert.equal(after.editor.description, before.editor.description); assert.deepEqual(after.editor.tags, botanical.current.fields.tags);
    const affected = (await service.get(owner, workspace.id, botanical.profile.id)).affectedDrafts.find((draft) => draft.listingId === newProfileDraftId)!;
    assert.equal(affected.earlierVersion, true); assert.deepEqual(affected.earlierFields, ["description"]);
    assert.equal(affected.fieldVersions.find((item) => item.field === "description")?.version, 1);
    assert.equal(affected.fieldVersions.find((item) => item.field === "tags")?.version, 2);
  });

  await t.test("stale draft comparisons and conflicting confirmations cannot overwrite a newer local save", async () => {
    const stale = await preview(botanical.profile.id);
    kingfisher = await library.save(owner, workspace.id, kingfisher.listing.id, listingProfileSaveFields(kingfisher, { description: "Local draft changed after the comparison opened." }));
    assert.equal((await apply(stale, ["tags"])).status, 409);
    const current = await preview(botanical.profile.id), count = await database.prisma.listingProfileApplication.count();
    const outcomes = await Promise.all([apply(current, ["description"]), apply(current, ["tags"])]);
    assert.deepEqual(outcomes.map((response) => response.status).sort(), [200, 409]);
    assert.equal(await database.prisma.listingProfileApplication.count(), count + 1);
    kingfisher = await library.get(owner, workspace.id, kingfisher.listing.id);
  });

  await t.test("direct requests reject protected or fabricated values, duplicate selections and previews carrying client fields without writing", async () => {
    const comparison = await preview(botanical.profile.id), before = serial(await library.get(owner, workspace.id, kingfisher.listing.id)), count = await database.prisma.listingProfileApplication.count();
    for (const changes of [{ fields: ["sku"] }, { fields: ["priceOverrideMinor"] }, { fields: ["mediaPackVersionId"] }, { fields: ["description", "description"] }, { description: "Injected value not offered by the profile" }, { values: { description: "Injected value" } }, { title: "Injected title" }]) {
      assert.equal((await apply(comparison, ["description"], operator, changes)).status, 400);
    }
    const invalidPreview = await previewRoute.POST(request(operator, draftPath(kingfisher.listing.id, botanical.profile.id, "preview"), "POST", { fields: ["description"] }), context(botanical.profile.id, kingfisher.listing.id)); assert.equal(invalidPreview.status, 400);
    const invalidProfile = await profilesRoute.POST(request(owner, profilePath(), "POST", { name: "Protected fields", fields: { sku: "REPLACEMENT-SKU" }, requestKey: randomUUID() }), rootContext()); assert.equal(invalidProfile.status, 400);
    assert.deepEqual(serial(await library.get(owner, workspace.id, kingfisher.listing.id)), before); assert.equal(await database.prisma.listingProfileApplication.count(), count);
  });

  await t.test("workspace isolation, verified sessions and same-origin rules apply to list, direct reads, comparisons and confirmations", async () => {
    const foreignProfile = await service.create(stranger, foreignWorkspace.id, { name: "Other merchant profile", fields: { description: "Private other-merchant wording." }, requestKey: randomUUID() });
    const foreignDraft = await createDraftRepository(database.prisma).create(stranger, foreignWorkspace.id, { title: "Foreign private draft" });
    const comparison = await preview(botanical.profile.id);
    for (const person of [reviewer, stranger, admin, null]) {
      const expected = person ? 403 : 401;
      assert.equal((await profilesRoute.GET(request(person, profilePath()), rootContext())).status, expected);
      assert.equal((await profileRoute.GET(request(person, profilePath(botanical.profile.id)), profileContext(botanical.profile.id))).status, expected);
      assert.equal((await previewRoute.POST(request(person, draftPath(kingfisher.listing.id, botanical.profile.id, "preview"), "POST", {}), context(botanical.profile.id, kingfisher.listing.id))).status, expected);
      assert.equal((await apply(comparison, ["description"], person as ListingEditorIdentity)).status, expected);
    }
    assert.equal((await previewRoute.POST(request(owner, draftPath(kingfisher.listing.id, foreignProfile.profile.id, "preview"), "POST", {}), context(foreignProfile.profile.id, kingfisher.listing.id))).status, 404);
    assert.equal((await previewRoute.POST(request(owner, draftPath(foreignDraft.id, botanical.profile.id, "preview"), "POST", {}), context(botanical.profile.id, foreignDraft.id))).status, 404);
    const wrongProfile = await applyRoute.POST(request(owner, draftPath(kingfisher.listing.id, foreignProfile.profile.id, "apply"), "POST", applicationFields(comparison, ["description"], { versionId: foreignProfile.current.id })), context(foreignProfile.profile.id, kingfisher.listing.id)); assert.equal(wrongProfile.status, 404);
    const wrongDraft = await applyRoute.POST(request(owner, draftPath(foreignDraft.id, botanical.profile.id, "apply"), "POST", applicationFields(comparison, ["description"])), context(botanical.profile.id, foreignDraft.id)); assert.equal(wrongDraft.status, 404);
    const crossOrigin = await applyRoute.POST(request(owner, draftPath(kingfisher.listing.id, botanical.profile.id, "apply"), "POST", applicationFields(comparison, ["description"]), "https://untrusted.example.test"), context(botanical.profile.id, kingfisher.listing.id)); assert.equal(crossOrigin.status, 403);
    const outsiderList = await service.list(stranger, foreignWorkspace.id); assert.deepEqual(outsiderList.profiles.map((item) => item.id), [foreignProfile.profile.id]);
    assert.equal(JSON.stringify(outsiderList).includes(botanical.profile.id), false);
    assert.equal(attempts.length, 0);
  });

  await t.test("profile versions and application evidence cannot be rewritten or deleted through direct database requests", async () => {
    const version = await database.prisma.listingProfileVersion.findFirstOrThrow({ where: { profileId: botanical.profile.id } });
    const application = await database.prisma.listingProfileApplication.findFirstOrThrow({ where: { profileId: botanical.profile.id } });
    await assert.rejects(database.prisma.listingProfileVersion.update({ where: { id: version.id }, data: { name: "Rewritten historical name" } }));
    await assert.rejects(database.prisma.listingProfileVersion.delete({ where: { id: version.id } }));
    await assert.rejects(database.prisma.listingProfileApplication.update({ where: { id: application.id }, data: { actorName: "Rewritten actor" } }));
    await assert.rejects(database.prisma.listingProfileApplication.delete({ where: { id: application.id } }));
  });

  await t.test("revoking an Operator rejects an already-open profile comparison while their own workspace still accepts drafts", async () => {
    const comparison = await preview(botanical.profile.id), before = serial(await library.get(owner, workspace.id, kingfisher.listing.id));
    await invitations.revoke(owner, workspace.id, operator.id);
    assert.equal((await apply(comparison, ["description"])).status, 403);
    assert.equal((await previewRoute.POST(request(operator, draftPath(kingfisher.listing.id, botanical.profile.id, "preview"), "POST", {}), context(botanical.profile.id, kingfisher.listing.id))).status, 403);
    assert.deepEqual(serial(await library.get(owner, workspace.id, kingfisher.listing.id)), before);
    const personal = await createDraftRepository(database.prisma).create(operator, personalWorkspace.id, { title: "Operator's own workspace remains available" }); assert.equal((await database.prisma.listing.findUniqueOrThrow({ where: { id: personal.id } })).ownerId, operator.id);
    assert.equal(attempts.length, 0);
  });
});
