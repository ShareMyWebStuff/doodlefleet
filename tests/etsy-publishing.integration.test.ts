import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { getDatabase } from "../lib/db";
import { createEtsyImportService } from "../lib/etsy-imports/service";
import { EtsyPublishError } from "../lib/etsy/publish-provider";
import { createEtsyPublishingService } from "../lib/etsy-publishing/service";
import { createEtsyPublishingWorker, EtsyPublishingWorkerCrash } from "../lib/etsy-publishing/worker";
import type { EtsyPublishingDetail, EtsyPublishingReview } from "../lib/etsy-publishing/policy";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors, type ListingEditorIdentity } from "./helpers/listing-editor-fixtures";
import { listingProfileSaveFields } from "./helpers/listing-profile-fixtures";
import { readyEtsyPublishingDraft, etsyPublishingConnectionFixture } from "./helpers/etsy-publishing-fixtures";
import { setFixtureEtsyPublishingService } from "./helpers/etsy-publishing-runtime";
import { setFixtureListingLibraryService } from "./helpers/listing-editor-runtime";
import { renderFixtureStorage } from "./helpers/render-storage";

register(new URL("./helpers/etsy-publishing-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
const serialized = (value: unknown) => JSON.parse(JSON.stringify(value));

test("PP028 publishes only the exact approved shop revision and recovers durable work without duplicate Etsy listings", async (t) => {
  const database = await createTestDatabase(), keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, personalWorkspace, shopA } = await listingEditorActors(database, baseURL, secret);
  const store = renderFixtureStorage(); let clock = new Date("2026-12-02T22:00:00Z"); const now = () => clock;
  const retained = await readyEtsyPublishingDraft({ database: database.prisma, actor: owner, workspaceId: workspace.id, store, now }, shopA.id);
  const fixture = await etsyPublishingConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopA.id, baseURL, now });
  const { remote } = fixture;
  const service = createEtsyPublishingService({ database: database.prisma, checkConnection: (actor, wid, shopId) => fixture.connection.assertPublishAllowed(actor, wid, shopId), now });
  setFixtureEtsyPublishingService(service); setFixtureListingLibraryService(retained.library);
  const publicationRoute = await import("../app/api/workspaces/[workspaceId]/listing-library/[listingId]/publish/route");
  const jobsRoute = await import("../app/api/workspaces/[workspaceId]/publishing/route");
  const jobRoute = await import("../app/api/workspaces/[workspaceId]/publishing/[jobId]/route");
  const retryRoute = await import("../app/api/workspaces/[workspaceId]/publishing/[jobId]/retry/route");
  function request(person: ListingEditorIdentity | null, pathname: string, method = "GET", body?: unknown, origin = baseURL) { return new Request(baseURL + pathname, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
  const listingPath = (id: string, wid = workspace.id) => `/api/workspaces/${wid}/listing-library/${id}/publish`, jobPath = (id: string, wid = workspace.id) => `/api/workspaces/${wid}/publishing/${id}`;
  const listingContext = (listingId: string, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, listingId }) }), jobContext = (jobId: string, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, jobId }) });
  async function review(listingId: string) { const response = await publicationRoute.GET(request(owner, listingPath(listingId)), listingContext(listingId)); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); return response.json() as Promise<EtsyPublishingReview>; }
  function confirmation(current: EtsyPublishingReview, changes: Record<string, unknown> = {}) { const approval = current.review.currentApproval; assert.ok(approval); return { signoffId: approval.id, fingerprint: approval.fingerprint, requestKey: randomUUID(), confirmed: true, ...changes }; }
  async function enqueue(listingId: string, current?: EtsyPublishingReview) { const checked = current ?? await review(listingId), response = await publicationRoute.POST(request(owner, listingPath(listingId), "POST", confirmation(checked)), listingContext(listingId)); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); return response.json() as Promise<EtsyPublishingDetail>; }
  async function get(jobId: string) { const response = await jobRoute.GET(request(owner, jobPath(jobId)), jobContext(jobId)); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); return response.json() as Promise<EtsyPublishingDetail>; }
  async function retry(jobId: string, changes: Record<string, unknown> = {}) { return retryRoute.POST(request(owner, jobPath(jobId) + "/retry", "POST", { requestKey: randomUUID(), ...changes }), jobContext(jobId)); }
  function worker(hooks?: Parameters<typeof createEtsyPublishingWorker>[0]["hooks"]) { return createEtsyPublishingWorker({ database: database.prisma, storage: store.storage, withSession: fixture.withSession, now, leaseMs: 1000, retryDelayMs: 0, hooks }); }
  async function run(jobId: string) { await worker().runOnce(); return get(jobId); }
  async function one(title: string) { const draft = await retained.another(title); return { ...draft, queued: await enqueue(draft.draft.listing.id) }; }
  const liveAttempts: string[] = []; globalThis.fetch = async (input) => { liveAttempts.push(input instanceof Request ? input.url : String(input)); throw new Error("PP028 verification uses only local provider fixtures, never live credentials or supplier calls."); };
  let main!: EtsyPublishingDetail;

  await t.test("review identifies the exact owner-approved Kingfisher and shop without making a provider write", async () => {
    const checked = await review(retained.draft.listing.id); assert.equal(checked.canPublish, true); assert.deepEqual(checked.blockers, []); assert.equal(checked.review.snapshot.destination.shopId, shopA.id); assert.equal(checked.connection.externalShopName, "CosyHousePrints"); assert.equal(checked.review.currentApproval?.id, retained.approved.currentApproval?.id);
    assert.equal(remote.calls.length, 0); assert.equal(liveAttempts.length, 0); assert.ok(!JSON.stringify(checked).includes("fixture-publishing-access")); assert.ok(!JSON.stringify(checked).includes("encryptedTokens"));
  });

  await t.test("double confirmation queues one durable job promptly and two workers cannot claim it twice", async () => {
    const checked = await review(retained.draft.listing.id), body = confirmation(checked);
    const responses = await Promise.all([publicationRoute.POST(request(owner, listingPath(retained.draft.listing.id), "POST", body), listingContext(retained.draft.listing.id)), publicationRoute.POST(request(owner, listingPath(retained.draft.listing.id), "POST", body), listingContext(retained.draft.listing.id))]);
    for (const response of responses) assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    main = await responses[0].json(); assert.equal((await responses[1].json()).job.id, main.job.id); assert.equal(main.job.status, "queued"); assert.equal(remote.count("createDraft"), 0);
    assert.equal((await enqueue(retained.draft.listing.id, checked)).job.id, main.job.id); assert.equal((await get(main.job.id)).job.status, "queued");
    const first = worker(), second = worker(), claims = await Promise.all([first.claim(), second.claim()]); assert.equal(claims.filter(Boolean).length, 1);
    const claimed = claims.find((claim) => claim !== null); assert.ok(claimed); await first.process(claimed);
  });

  await t.test("a verified complete publication retains the exact SKUs, prices, hero order, alt text and remote listing identity after refresh", async () => {
    main = await get(main.job.id); assert.equal(main.job.status, "published", JSON.stringify(main.job)); assert.ok(main.job.externalListingId); assert.equal(main.job.remoteState, "active"); assert.ok(main.job.verifiedAt);
    assert.equal(remote.count("createDraft"), 1); assert.equal(remote.count("activate"), 1); assert.equal(remote.records.size, 1);
    const actual = remote.records.get(main.job.externalListingId)!; assert.equal(actual.listing.title, retained.approved.snapshot.listing.title); assert.equal(actual.listing.description, retained.approved.snapshot.listing.description);
    assert.deepEqual(actual.inventory.products.map((product) => [product.sku, product.offerings[0].priceMinor]).sort(), retained.approved.snapshot.variants.map((variant) => [variant.sku, variant.netPriceMinor]).sort());
    assert.deepEqual([...actual.images].sort((a, b) => a.rank - b.rank).map((image) => [image.rank, image.altText]), retained.approved.snapshot.media.items.map((image, index) => [index + 1, image.altText]));
    assert.ok(main.job.images.every((image) => image.externalImageId && image.verifiedAt));
    const listing = await retained.library.get(owner, workspace.id, retained.draft.listing.id); assert.equal(listing.listing.id, retained.draft.listing.id); assert.equal(listing.listing.ownerId, owner.id); assert.equal(listing.listing.status, "active"); assert.equal(listing.editor.description, retained.draft.editor.description);
  });

  await t.test("PP027 re-importing the newly published external listing resolves its canonical active local record without duplication", async () => {
    assert.ok(main.job.externalListingId); const external = remote.records.get(main.job.externalListingId)!;
    const imports = createEtsyImportService({ database: database.prisma, checkConnection: (actor, wid, shopId) => fixture.connection.assertReadListingsAllowed(actor, wid, shopId), fetchListings: async () => ({ ...fixture.context, listings: [{ listingId: external.listing.listingId, title: external.listing.title, state: external.listing.state, type: "physical", inventoryAvailable: true, variations: external.inventory.products.map((product) => ({ variationId: product.productId, sku: product.sku, properties: product.properties.flatMap((property) => property.values.map((value) => ({ name: property.propertyName, value }))) })) }] }), now });
    const count = await database.prisma.listing.count(), before = serialized(await retained.library.get(owner, workspace.id, retained.draft.listing.id)), compared = await imports.preview(owner, workspace.id, { shopId: shopA.id, requestKey: randomUUID() }), item = compared.items[0];
    assert.equal(item.outcome, "match"); assert.equal(item.proposedTarget?.listingId, retained.draft.listing.id);
    await imports.confirmItem(owner, workspace.id, compared.batch.id, item.id, { fingerprint: item.fingerprint, requestKey: randomUUID(), action: "match", listingId: item.proposedTarget?.listingId, productId: item.proposedTarget?.productId, variations: item.variations.map((variation) => ({ externalVariationId: variation.externalVariationId, variantId: variation.proposedVariantId })) });
    assert.equal(await database.prisma.listing.count(), count); assert.deepEqual(serialized(await retained.library.get(owner, workspace.id, retained.draft.listing.id)), before); assert.equal(remote.count("createDraft"), 1);
  });

  await t.test("a failed create currency preflight makes zero remote creates and safely retries the first POST once", async () => {
    const testCase = await one("Kingfisher preflight failure before the create POST"), creates = remote.count("createDraft"), originalCreate = remote.session.createDraft; let interrupted = false;
    remote.session.createDraft = async (input) => { if (!interrupted) { interrupted = true; throw new EtsyPublishError("retryable", "get_shop"); } return originalCreate(input); };
    try {
      const queued = await run(testCase.queued.job.id); assert.equal(queued.job.status, "queued"); assert.equal(queued.job.errorKind, "create_rejected"); assert.equal(queued.job.externalListingId, null); assert.equal(remote.count("createDraft"), creates);
      const row = await database.prisma.etsyPublishJob.findUniqueOrThrow({ where: { id: queued.job.id } }); assert.equal(row.createAttemptedAt, null, "A proven read-only preflight failure cannot leave a marker suggesting a POST may have been sent.");
      const resumed = await run(queued.job.id); assert.equal(resumed.job.status, "published", JSON.stringify(resumed.job)); assert.equal(remote.count("createDraft"), creates + 1);
    } finally { remote.session.createDraft = originalCreate; }
  });

  await t.test("a crash after saving the remote ID resumes the same draft when the durable lease expires", async () => {
    const testCase = await one("Kingfisher crash recovery"), before = remote.count("createDraft"), interrupted = worker({ afterDraftSaved: async () => { throw new EtsyPublishingWorkerCrash(); } });
    const claim = await interrupted.claim(); assert.ok(claim); await assert.rejects(interrupted.process(claim), EtsyPublishingWorkerCrash);
    const crashed = await get(testCase.queued.job.id); assert.ok(crashed.job.externalListingId); assert.equal(crashed.job.status, "running"); assert.equal(remote.count("createDraft"), before + 1);
    await database.prisma.etsyShopConnection.update({ where: { shopId: shopA.id }, data: { operationId: randomUUID(), operationExpiresAt: new Date(clock.getTime() + 500) } });
    clock = new Date(clock.getTime() + 2000); const resumed = await run(crashed.job.id); assert.equal(resumed.job.status, "published", JSON.stringify(resumed.job)); assert.equal(resumed.job.externalListingId, crashed.job.externalListingId); assert.equal(remote.count("createDraft"), before + 1);
    const connection = await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: shopA.id } }); assert.equal(connection.status, "connected"); assert.equal(connection.operationId, null, "The fresh guarded worker reclaims an expired provider operation without a separate merchant reconnect.");
  });

  await t.test("a safely retained ID from malformed create success reserves the canonical import identity before content is trusted", async () => {
    const testCase = await one("Kingfisher malformed response with a known identity"), creates = remote.count("createDraft");
    await worker({ afterCreate: async (evidence) => { throw new EtsyPublishError("outcome_unknown", "create_draft", null, null, evidence.listingId); } }).runOnce();
    const held = await get(testCase.queued.job.id); assert.ok(held.job.externalListingId); assert.equal(remote.count("createDraft"), creates + 1);
    const reservation = await database.prisma.etsyExternalListing.findFirstOrThrow({ where: { workspaceId: workspace.id, externalShopId: fixture.context.externalShopId, externalListingId: held.job.externalListingId } });
    assert.equal(reservation.listingId, testCase.draft.listing.id); const payload = reservation.payload as Record<string, unknown>; assert.equal(payload.state, "unknown"); assert.equal(payload.type, null); assert.equal(payload.inventoryAvailable, false);
    const external = remote.records.get(held.job.externalListingId)!;
    const imports = createEtsyImportService({ database: database.prisma, checkConnection: (actor, wid, shopId) => fixture.connection.assertReadListingsAllowed(actor, wid, shopId), fetchListings: async () => ({ ...fixture.context, listings: [{ listingId: external.listing.listingId, title: external.listing.title, state: external.listing.state, type: "physical", inventoryAvailable: false, variations: [] }] }), now });
    const compared = await imports.preview(owner, workspace.id, { shopId: shopA.id, requestKey: randomUUID() }); assert.equal(compared.items[0].outcome, "match"); assert.equal(compared.items[0].proposedTarget?.listingId, testCase.draft.listing.id);
    assert.equal((await retry(held.job.id)).status, 200); const resumed = await run(held.job.id); assert.equal(resumed.job.status, "published", JSON.stringify(resumed.job)); assert.equal(resumed.job.externalListingId, held.job.externalListingId); assert.equal(remote.count("createDraft"), creates + 1);
  });

  await t.test("a lost create response is reconciled and explicitly adopted once, never automatically recreated", async () => {
    const testCase = await one("Kingfisher uniquely recoverable response"), before = remote.count("createDraft"); remote.fail("createDraft", { kind: "outcome_unknown", afterApply: true });
    let held = await run(testCase.queued.job.id); assert.equal(held.job.status, "needs_attention"); assert.equal(held.job.externalListingId, null); assert.equal(remote.count("createDraft"), before + 1);
    if (!held.job.reconciliation) { assert.equal((await retry(held.job.id)).status, 200); held = await run(held.job.id); }
    assert.equal(held.job.status, "needs_attention"); assert.ok(held.job.uniqueExactCandidateId); assert.equal(held.job.externalListingId, null, "Matching content is evidence for the owner, rather than automatic identity proof.");
    const candidate = held.job.uniqueExactCandidateId; assert.equal((await retry(held.job.id, { reconcileListingId: candidate })).status, 200);
    const finished = await run(held.job.id); assert.equal(finished.job.status, "published", JSON.stringify(finished.job)); assert.equal(finished.job.externalListingId, candidate); assert.equal(remote.count("createDraft"), before + 1);
  });

  await t.test("a retryable session failure after an accepted create retains the uncertain marker and reconciles before another operation", async () => {
    const testCase = await one("Kingfisher accepted create with failed local persistence"), creates = remote.count("createDraft");
    await worker({ afterCreate: async () => { throw new EtsyPublishError("retryable", "session"); } }).runOnce();
    const retainedJob = await database.prisma.etsyPublishJob.findUniqueOrThrow({ where: { id: testCase.queued.job.id } }); assert.ok(retainedJob.createAttemptedAt); assert.equal(retainedJob.externalListingId, null); assert.equal(remote.count("createDraft"), creates + 1);
    let held = await get(testCase.queued.job.id); if (held.job.status !== "queued") assert.equal((await retry(held.job.id)).status, 200); held = await run(held.job.id);
    assert.equal(held.job.status, "needs_attention"); assert.ok(held.job.uniqueExactCandidateId); assert.equal(remote.count("createDraft"), creates + 1);
    assert.equal((await retry(held.job.id, { reconcileListingId: held.job.uniqueExactCandidateId })).status, 200); const resumed = await run(held.job.id); assert.equal(resumed.job.status, "published", JSON.stringify(resumed.job)); assert.equal(remote.count("createDraft"), creates + 1);
  });

  await t.test("ambiguous uncertain-create candidates stay on hold and cannot trigger a second create", async () => {
    const testCase = await one("Kingfisher ambiguous external evidence"), before = remote.count("createDraft"), known = new Set(remote.records.keys()); remote.fail("createDraft", { kind: "outcome_unknown", afterApply: true });
    let held = await run(testCase.queued.job.id); const actual = [...remote.records.keys()].find((id) => !known.has(id)); assert.ok(actual); remote.duplicate(actual);
    assert.equal((await retry(held.job.id)).status, 200); held = await run(held.job.id);
    assert.equal(held.job.status, "needs_attention"); assert.equal(held.job.externalListingId, null); assert.equal(held.job.uniqueExactCandidateId, null); assert.equal(held.job.reconciliation?.candidates.filter((candidate) => candidate.exactContent).length, 2);
    const rejected = await retry(held.job.id, { reconcileListingId: actual }); assert.equal(rejected.status, 409); assert.equal(remote.count("createDraft"), before + 1); assert.equal((await get(held.job.id)).job.externalListingId, null);
  });

  await t.test("a partial media failure retains successful image checkpoints and retries only the missing work", async () => {
    const testCase = await one("Kingfisher media recovery"), before = remote.count("createDraft"); remote.fail("uploadImage", { kind: "retryable", after: 2 });
    const partial = await run(testCase.queued.job.id); assert.notEqual(partial.job.status, "published"); assert.ok(partial.job.externalListingId); const retainedImageIds = partial.job.images.filter((image) => image.externalImageId).map((image) => image.externalImageId); assert.ok(retainedImageIds.length);
    if (partial.job.status !== "queued") assert.equal((await retry(partial.job.id)).status, 200); else clock = new Date(clock.getTime() + 2000); const finished = await run(partial.job.id); assert.equal(finished.job.status, "published", JSON.stringify(finished.job)); assert.equal(finished.job.externalListingId, partial.job.externalListingId); assert.equal(remote.count("createDraft"), before + 1);
    for (const id of retainedImageIds) assert.ok(finished.job.images.some((image) => image.externalImageId === id));
    assert.equal(remote.records.get(finished.job.externalListingId!)!.images.length, testCase.approved.snapshot.media.items.length);
  });

  await t.test("an explicitly retried unknown image response overwrites its pinned gallery rank and retains sibling images", async () => {
    const testCase = await one("Kingfisher unknown media response"), creates = remote.count("createDraft"); remote.fail("uploadImage", { kind: "outcome_unknown", afterApply: true, after: 2 });
    const held = await run(testCase.queued.job.id); assert.equal(held.job.status, "needs_attention"); assert.ok(held.job.externalListingId); const siblings = held.job.images.filter((image) => image.externalImageId).map((image) => image.externalImageId); assert.ok(siblings.length);
    assert.equal((await retry(held.job.id)).status, 200); const resumed = await run(held.job.id); assert.equal(resumed.job.status, "published", JSON.stringify(resumed.job)); assert.equal(remote.count("createDraft"), creates + 1);
    const images = remote.records.get(resumed.job.externalListingId!)!.images; assert.equal(images.length, testCase.approved.snapshot.media.items.length); assert.equal(new Set(images.map((image) => image.rank)).size, images.length);
    for (const id of siblings) assert.ok(images.some((image) => image.imageId === id));
  });

  await t.test("a lost activation response verifies the existing active listing and never creates or activates it twice", async () => {
    const testCase = await one("Kingfisher activation recovery"), creates = remote.count("createDraft"), activations = remote.count("activate"); remote.fail("activate", { kind: "outcome_unknown", afterApply: true });
    let result = await run(testCase.queued.job.id);
    if (result.job.status !== "published") { assert.equal((await retry(result.job.id)).status, 200); result = await run(result.job.id); }
    assert.equal(result.job.status, "published", JSON.stringify(result.job)); assert.equal(remote.count("createDraft"), creates + 1); assert.equal(remote.count("activate"), activations + 1);
  });

  await t.test("a stale approved price cannot be confirmed and a material change after enqueue prevents every external write", async () => {
    const beforeConfirm = await retained.another("Kingfisher changed before confirmation"), checked = await review(beforeConfirm.draft.listing.id), creates = remote.count("createDraft");
    await retained.library.save(owner, workspace.id, beforeConfirm.draft.listing.id, listingProfileSaveFields(beforeConfirm.draft, { variants: beforeConfirm.draft.editor.variants.map((variant, index) => ({ ...variant, priceOverrideMinor: index === 0 ? 2400 : variant.priceOverrideMinor })) }));
    const stale = await publicationRoute.POST(request(owner, listingPath(beforeConfirm.draft.listing.id), "POST", confirmation(checked)), listingContext(beforeConfirm.draft.listing.id)); assert.equal(stale.status, 409); assert.equal(remote.count("createDraft"), creates);
    const afterQueue = await one("Kingfisher changed before worker");
    await retained.library.save(owner, workspace.id, afterQueue.draft.listing.id, listingProfileSaveFields(afterQueue.draft, { title: "Kingfisher newer unapproved buyer-facing wording" }));
    const blocked = await run(afterQueue.queued.job.id); assert.notEqual(blocked.job.status, "published"); assert.equal(blocked.job.externalListingId, null); assert.equal(remote.count("createDraft"), creates);
  });

  await t.test("current channel metadata is checked before creation rather than trusting an earlier seller observation", async () => {
    const testCase = await one("Kingfisher changed category requirements"), creates = remote.count("createDraft"); remote.setTaxonomy([{ propertyId: "501", name: "Required fixture attribute", required: true, supportsVariations: false, valueIds: [], values: [], scaleIds: [] }]);
    try { const blocked = await run(testCase.queued.job.id); assert.notEqual(blocked.job.status, "published"); assert.equal(blocked.job.externalListingId, null); assert.equal(remote.count("createDraft"), creates); assert.ok(blocked.job.lastError); }
    finally { remote.setTaxonomy([]); }
  });

  await t.test("an extra unreviewed Etsy category attribute holds the retained draft before activation", async () => {
    const testCase = await one("Kingfisher unreviewed provider attribute"), activations = remote.count("activate"), creates = remote.count("createDraft");
    await worker({ afterDraftSaved: async (job) => { assert.ok(job.externalListingId); remote.records.get(job.externalListingId)!.properties["999"] = { propertyId: "999", values: ["Unreviewed provider value"], valueIds: ["99901"], scaleId: null }; } }).runOnce();
    const held = await get(testCase.queued.job.id); assert.equal(held.job.status, "failed"); assert.equal(held.job.errorKind, "attribute_mismatch"); assert.ok(held.job.externalListingId); assert.equal(remote.count("createDraft"), creates + 1); assert.equal(remote.count("activate"), activations);
    assert.equal(remote.records.get(held.job.externalListingId)!.listing.state, "draft"); assert.equal((await retained.library.get(owner, workspace.id, testCase.draft.listing.id)).listing.status, "draft");
  });

  await t.test("Etsy's property response may include only the exact modeled size and frame unions from the approved inventory", async () => {
    const testCase = await one("Kingfisher modeled variation property unions"), creates = remote.count("createDraft");
    await worker({ afterDraftSaved: async (job) => { assert.ok(job.externalListingId); const properties = remote.records.get(job.externalListingId)!.properties; properties["513"] = { propertyId: "513", values: ["A4", "A3"], valueIds: [], scaleId: null }; properties["514"] = { propertyId: "514", values: ["Unframed / Matt", "Light oak / Matt"], valueIds: [], scaleId: null }; } }).runOnce();
    const published = await get(testCase.queued.job.id); assert.equal(published.job.status, "published", JSON.stringify(published.job)); assert.equal(remote.count("createDraft"), creates + 1); assert.ok(published.job.verifiedAt);
  });

  await t.test("an imported active listing is routed to the later update workflow and receives no publishing writes", async () => {
    const existing = await review(retained.draft.listing.id), creates = remote.count("createDraft"), updates = remote.count("updateDraft");
    assert.equal(existing.canPublish, false); assert.equal(existing.existingRemote?.listingId, main.job.externalListingId); assert.ok(existing.blockers.length);
    const response = await publicationRoute.POST(request(owner, listingPath(retained.draft.listing.id), "POST", { signoffId: retained.approved.currentApproval!.id, fingerprint: retained.approved.currentApproval!.fingerprint, requestKey: randomUUID(), confirmed: true }), listingContext(retained.draft.listing.id)); assert.ok([200, 409].includes(response.status));
    assert.equal(remote.count("createDraft"), creates); assert.equal(remote.count("updateDraft"), updates);
  });

  await t.test("real sessions, owner publication authority, workspace isolation and request origin protect every introduced route", async () => {
    const pending = await retained.another("Kingfisher private permission check"), checked = await review(pending.draft.listing.id);
    for (const person of [null, operator, reviewer, stranger, admin]) {
      const status = person ? 403 : 401;
      assert.equal((await publicationRoute.GET(request(person, listingPath(pending.draft.listing.id)), listingContext(pending.draft.listing.id))).status, status);
      assert.equal((await publicationRoute.POST(request(person, listingPath(pending.draft.listing.id), "POST", confirmation(checked)), listingContext(pending.draft.listing.id))).status, status);
      assert.equal((await jobsRoute.GET(request(person, `/api/workspaces/${workspace.id}/publishing`), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, status);
      assert.equal((await jobRoute.GET(request(person, jobPath(main.job.id)), jobContext(main.job.id))).status, status);
      assert.equal((await retryRoute.POST(request(person, jobPath(main.job.id) + "/retry", "POST", { requestKey: randomUUID() }), jobContext(main.job.id))).status, status);
    }
    assert.equal((await jobRoute.GET(request(owner, jobPath(main.job.id, foreignWorkspace.id)), jobContext(main.job.id, foreignWorkspace.id))).status, 403);
    assert.equal((await publicationRoute.POST(request(owner, listingPath(pending.draft.listing.id), "POST", confirmation(checked), "https://untrusted.example.test"), listingContext(pending.draft.listing.id))).status, 403);
    assert.equal((await publicationRoute.POST(request(owner, listingPath(pending.draft.listing.id), "POST", confirmation(checked, { confirmed: false })), listingContext(pending.draft.listing.id))).status, 400);
    assert.equal((await publicationRoute.POST(request(owner, listingPath(pending.draft.listing.id), "POST", confirmation(checked, { title: "Forged provider copy", externalShopId: "99999" })), listingContext(pending.draft.listing.id))).status, 400);
    const personal = await createDraftRepository(database.prisma).create(operator, personalWorkspace.id, { title: "Operator personal work still available" }); assert.equal(personal.title, "Operator personal work still available"); assert.equal(liveAttempts.length, 0); assert.equal(await database.prisma.order.count(), 0);
  });

  await t.test("losing the queued owner's current verified authority stops the next worker request without losing their draft", async () => {
    const testCase = await one("Kingfisher revoked current owner authority"), creates = remote.count("createDraft");
    await database.prisma.user.update({ where: { id: owner.id }, data: { banned: true } });
    try { await worker().runOnce(); assert.equal(remote.count("createDraft"), creates); }
    finally { await database.prisma.user.update({ where: { id: owner.id }, data: { banned: false } }); }
    const held = await get(testCase.queued.job.id); assert.notEqual(held.job.status, "published"); assert.equal(held.job.externalListingId, null); assert.equal((await retained.library.get(owner, workspace.id, testCase.draft.listing.id)).listing.title, testCase.draft.listing.title);
  });

  await t.test("withdrawn deployment write permission blocks a queued job and a retry after restoration keeps the same job", async () => {
    const testCase = await one("Kingfisher withdrawn Etsy write grant"), creates = remote.count("createDraft"), scopes = fixture.configuration.deployment.approvedScopes; fixture.configuration.deployment.approvedScopes = ["shops_r", "listings_r"];
    try { await worker().runOnce(); assert.equal(remote.count("createDraft"), creates); }
    finally { fixture.configuration.deployment.approvedScopes = scopes; }
    const held = await get(testCase.queued.job.id); assert.notEqual(held.job.status, "published"); assert.equal(held.job.externalListingId, null);
    assert.equal((await retry(held.job.id)).status, 200); const resumed = await run(held.job.id); assert.equal(resumed.job.status, "published", JSON.stringify(resumed.job)); assert.equal(resumed.job.id, held.job.id); assert.equal(remote.count("createDraft"), creates + 1);
    assert.equal(liveAttempts.length, 0); assert.equal(await database.prisma.order.count(), 0);
  });
});
