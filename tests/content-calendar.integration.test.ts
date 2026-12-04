import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import type { CalendarCampaignDetail, CalendarEntryDetail } from "../lib/content-calendar/policy";
import { createArtworkService } from "../lib/artwork/service";
import { createBrandGuideService } from "../lib/brand-guides/service";
import { createEtsyImportService } from "../lib/etsy-imports/service";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { calendarRoute, campaignRoute, creativeRoute, entryRoute } from "./helpers/content-calendar-http";
import { approveCalendarEntry, calendarEntryMaterial, calendarEntryUpdate, contentCalendarJourneyFixture, executeContentCalendarJourney, readyCalendarEntry, requestCalendarApproval } from "./helpers/content-calendar-journey";

register(new URL("./helpers/content-calendar-runtime-loader.mjs", import.meta.url));

test("PP051 plans private exact-version creative, approval and readiness without any external publication or advert purchase", { timeout: 300_000 }, async (t) => {
  const fixture = await contentCalendarJourneyFixture(); t.after(() => fixture.close());
  let journey!: Awaited<ReturnType<typeof executeContentCalendarJourney>>;
  await t.test("the normal live-listing journey preserves two independently cropped, dated and approved entries after refresh", async () => {
    journey = await executeContentCalendarJourney(fixture);
    const refreshed = await fixture.http.json<CalendarCampaignDetail>(campaignRoute, "GET", undefined, fixture.operator, { campaignId: journey.campaign.campaign.id });
    assert.equal(refreshed.entries.length, 2); assert.ok(refreshed.entries.every((entry) => entry.revision.isReady));
    assert.ok(refreshed.entries.every((entry) => entry.revision.destination?.url === fixture.published!.job.externalListingUrl));
  });
  if (!journey) return;
  await t.test("a changed confirmed listing state blocks a stale decision or readiness while the original reviewed destination stays visible", async () => {
    let pending = await fixture.http.json<CalendarEntryDetail>(campaignRoute + "/entries", "POST", calendarEntryMaterial(fixture, { title: "Destination identity review" }), fixture.operator, { campaignId: journey.campaign.campaign.id }, 201);
    pending = await requestCalendarApproval(fixture, pending); const approval = pending.revision.approval; assert.ok(approval);
    const provider = fixture.publicationFixture!, external = provider.remote.records.get(fixture.published!.job.externalListingId!)!, url = journey.instagram.revision.destination!.url;
    let observedState = "inactive";
    const imports = createEtsyImportService({ database: fixture.database.prisma, checkConnection: (actor, wid, shopId) => provider.connection.assertReadListingsAllowed(actor, wid, shopId), fetchListings: async () => ({ ...provider.context, listings: [{ listingId: external.listing.listingId, title: external.listing.title, state: observedState, type: "physical", inventoryAvailable: true, variations: external.inventory.products.map((product) => ({ variationId: product.productId, sku: product.sku, properties: product.properties.flatMap((property) => property.values.map((value) => ({ name: property.propertyName, value }))) })) }] }), now: fixture.now });
    async function observe(state: string) { observedState = state; const preview = await imports.preview(fixture.owner, fixture.workspace.id, { shopId: fixture.shopA.id, requestKey: randomUUID() }), item = preview.items[0]; assert.equal(item.outcome, "match"); await imports.confirmItem(fixture.owner, fixture.workspace.id, preview.batch.id, item.id, { fingerprint: item.fingerprint, requestKey: randomUUID(), action: "match", listingId: item.proposedTarget?.listingId, productId: item.proposedTarget?.productId, variations: item.variations.map((variation) => ({ externalVariationId: variation.externalVariationId, variantId: variation.proposedVariantId })) }); }
    let fresh!: CalendarEntryDetail;
    await observe("inactive");
    try {
      const historical = await fixture.http.json<CalendarEntryDetail>(entryRoute, "GET", undefined, fixture.operator, { entryId: journey.instagram.entry.id });
      assert.equal(historical.revision.destination?.url, url); assert.equal(historical.revision.isReady, false);
      assert.ok(historical.blockers.some((issue) => /destination|listing/iu.test(issue.field + " " + issue.message)));
      assert.equal((await fixture.http.response(entryRoute + "/ready", "POST", { revision: journey.instagram.revision.number, fingerprint: journey.instagram.revision.fingerprint, requestKey: randomUUID() }, fixture.operator, { entryId: journey.instagram.entry.id })).status, 409);
      assert.equal((await fixture.http.response("workspaces/[workspaceId]/approvals/[id]/decision", "POST", { titleVersion: pending.revision.number, decision: "approved", reason: "The formerly reviewed destination is no longer confirmed." }, fixture.owner, { id: approval.id })).status, 409);
      fresh = await fixture.http.json<CalendarEntryDetail>(entryRoute, "PATCH", calendarEntryUpdate(pending, { changeSummary: "Save an explicit fresh destination review without altering the wording." }), fixture.operator, { entryId: pending.entry.id });
    } finally { await observe("active"); }
    assert.equal(fresh.revision.number, pending.revision.number + 1); assert.equal(fresh.revision.approval, null);
    assert.equal((await fixture.database.prisma.approvalRequest.findUniqueOrThrow({ where: { id: approval.id } })).status, "superseded");
  });
  await t.test("replacing an approved Pin image makes only that entry need review, keeps historical creative and deduplicates the saved retry", async () => {
    assert.ok(fixture.retained); const alternative = fixture.retained.pack.versions[0].manifest.items[1]; assert.ok(alternative);
    const siblingBefore = await fixture.http.json<CalendarEntryDetail>(entryRoute, "GET", undefined, fixture.operator, { entryId: journey.instagram.entry.id });
    const body = calendarEntryUpdate(journey.pin, { creative: { packVersionId: fixture.retained.pack.versions[0].id, itemId: alternative.id, crop: null }, changeSummary: "Replace the Pin image; retain the sibling Instagram composition." });
    const unavailableKey = alternative.source.kind === "scene" ? (await fixture.database.prisma.sceneRevision.findUniqueOrThrow({ where: { id: alternative.source.sceneRevisionId! }, include: { render: true } })).render.outputKey! : (await fixture.database.prisma.mediaAsset.findUniqueOrThrow({ where: { id: alternative.source.assetId! } })).objectKey;
    fixture.store.failReads.add(unavailableKey);
    try { const failed = await fixture.http.response(entryRoute, "PATCH", body, fixture.operator, { entryId: journey.pin.entry.id }); assert.equal(failed.status, 503); assert.equal((await fixture.http.json<CalendarEntryDetail>(entryRoute, "GET", undefined, fixture.operator, { entryId: journey.pin.entry.id })).entry.currentRevision, journey.pin.revision.number); }
    finally { fixture.store.failReads.delete(unavailableKey); }
    const revised = await fixture.http.json<CalendarEntryDetail>(entryRoute, "PATCH", body, fixture.operator, { entryId: journey.pin.entry.id });
    const replay = await fixture.http.json<CalendarEntryDetail>(entryRoute, "PATCH", body, fixture.operator, { entryId: journey.pin.entry.id });
    assert.equal(replay.revision.id, revised.revision.id); assert.equal(revised.revision.number, journey.pin.revision.number + 1); assert.equal(revised.revision.isReady, false); assert.equal(revised.revision.approval, null);
    assert.deepEqual(await fixture.http.json<CalendarEntryDetail>(entryRoute, "GET", undefined, fixture.operator, { entryId: journey.instagram.entry.id }), siblingBefore);
    const prior = await fixture.database.prisma.approvalRequest.findUniqueOrThrow({ where: { id: journey.pin.revision.approval!.id } }); assert.equal(prior.status, "approved");
    assert.equal((await fixture.http.response(creativeRoute, "GET", undefined, fixture.operator, { entryId: journey.pin.entry.id, revisionNumber: String(journey.pin.revision.number) })).status, 200);
    const stale = await fixture.http.response(entryRoute + "/ready", "POST", { revision: journey.pin.revision.number, fingerprint: journey.pin.revision.fingerprint, requestKey: randomUUID() }, fixture.operator, { entryId: journey.pin.entry.id }); assert.equal(stale.status, 409);
  });
  await t.test("missing live destinations and expired promotional windows identify the blocking field, and correcting them permits readiness", async () => {
    const campaignId = journey.campaign.campaign.id;
    let missing = await fixture.http.json<CalendarEntryDetail>(campaignRoute + "/entries", "POST", calendarEntryMaterial(fixture, { title: "Incomplete destination", listingId: null, creative: null }), fixture.operator, { campaignId }, 201);
    assert.ok(missing.blockers.some((issue) => /listing|destination|url/iu.test(issue.field + " " + issue.message)));
    const missingReady = await fixture.http.response(entryRoute + "/ready", "POST", { revision: missing.revision.number, fingerprint: missing.revision.fingerprint, requestKey: randomUUID() }, fixture.operator, { entryId: missing.entry.id }); assert.ok([400, 409].includes(missingReady.status));
    assert.match(JSON.stringify(await missingReady.json()), /listing|destination|url/iu);
    const initial = calendarEntryMaterial(fixture);
    missing = await fixture.http.json<CalendarEntryDetail>(entryRoute, "PATCH", calendarEntryUpdate(missing, { listingId: initial.listingId, creative: initial.creative }), fixture.operator, { entryId: missing.entry.id });
    missing = await readyCalendarEntry(fixture, await approveCalendarEntry(fixture, missing)); assert.equal(missing.revision.isReady, true);
    let promotion = await fixture.http.json<CalendarEntryDetail>(campaignRoute + "/entries", "POST", calendarEntryMaterial(fixture, { title: "Dated Kingfisher offer", localDate: "2030-12-09", offer: { title: "Recorded winter print offer", reference: "Merchant-approved fixture offer PP051-WINTER", validFrom: "2030-12-01T00:00:00Z", validUntil: "2030-12-08T23:59:59Z" } }), fixture.operator, { campaignId }, 201);
    assert.ok(promotion.blockers.some((issue) => /offer|validity/iu.test(issue.message)));
    const outside = await fixture.http.response(entryRoute + "/ready", "POST", { revision: promotion.revision.number, fingerprint: promotion.revision.fingerprint, requestKey: randomUUID() }, fixture.operator, { entryId: promotion.entry.id }); assert.ok([400, 409].includes(outside.status)); assert.match(JSON.stringify(await outside.json()), /offer|validity/iu);
    promotion = await fixture.http.json<CalendarEntryDetail>(entryRoute, "PATCH", calendarEntryUpdate(promotion, { localDate: "2030-12-08" }), fixture.operator, { entryId: promotion.entry.id });
    promotion = await readyCalendarEntry(fixture, await approveCalendarEntry(fixture, promotion)); assert.equal(promotion.revision.isReady, true);
  });
  await t.test("shopping-feed and paid-advert entries remain explicit planning types and cannot buy or publish anything", async () => {
    for (const kind of ["shopping_feed", "paid_advert"] as const) {
      const entry = await fixture.http.json<CalendarEntryDetail>(campaignRoute + "/entries", "POST", calendarEntryMaterial(fixture, { title: kind + " planning example", kind, channel: "google" }), fixture.operator, { campaignId: journey.campaign.campaign.id }, 201);
      assert.equal(entry.revision.content.kind, kind); assert.equal(entry.revision.isReady, false);
    }
    fixture.assertNoMarketingProviderCalls();
  });
  await t.test("stale entry revisions cannot be approved and ordinary work completion is never an approval", async () => {
    let entry = await fixture.http.json<CalendarEntryDetail>(campaignRoute + "/entries", "POST", calendarEntryMaterial(fixture, { title: "Exact revision review" }), fixture.operator, { campaignId: journey.campaign.campaign.id }, 201);
    entry = await requestCalendarApproval(fixture, entry); const approval = entry.revision.approval; assert.ok(approval);
    const workComplete = await fixture.http.response("workspaces/[workspaceId]/tasks/[id]/complete", "POST", { version: 1, evidence: "Completing work must not approve creative." }, fixture.operator, { id: approval.taskId }); assert.equal(workComplete.status, 403);
    const edited = await fixture.http.json<CalendarEntryDetail>(entryRoute, "PATCH", calendarEntryUpdate(entry, { copy: "The corrected Kingfisher wording is a different review revision." }), fixture.operator, { entryId: entry.entry.id });
    const stale = await fixture.http.response("workspaces/[workspaceId]/approvals/[id]/decision", "POST", { titleVersion: entry.revision.number, decision: "approved", reason: "Attempt from a stale browser review." }, fixture.owner, { id: approval.id }); assert.equal(stale.status, 409);
    assert.equal(edited.revision.approval, null); assert.equal(edited.revision.isReady, false);
  });
  await t.test("concurrent conflicting PP005 decisions produce one terminal outcome and one task completion", async () => {
    let entry = await fixture.http.json<CalendarEntryDetail>(campaignRoute + "/entries", "POST", calendarEntryMaterial(fixture, { title: "Concurrent review" }), fixture.operator, { campaignId: journey.campaign.campaign.id }, 201);
    entry = await requestCalendarApproval(fixture, entry); const approval = entry.revision.approval; assert.ok(approval);
    const responses = await Promise.all(["approved", "changes_requested"].map((decision) => fixture.http.response("workspaces/[workspaceId]/approvals/[id]/decision", "POST", { titleVersion: entry.revision.number, decision, reason: "A controlled concurrent review decision." }, fixture.owner, { id: approval.id })));
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
    const terminal = await fixture.database.prisma.approvalRequest.findUniqueOrThrow({ where: { id: approval.id } }); assert.ok(["approved", "changes_requested"].includes(terminal.status));
    assert.equal(await fixture.database.prisma.workspaceTaskCompletion.count({ where: { taskId: approval.taskId } }), 1);
  });
  await t.test("cross-workspace campaign products, entries and exact private creative are rejected", async () => {
    const params = { campaignId: journey.campaign.campaign.id }, entryParams = { entryId: journey.instagram.entry.id };
    for (const actor of [fixture.stranger, fixture.admin, null]) { assert.ok([401, 403, 404].includes((await fixture.http.response(campaignRoute, "GET", undefined, actor, params)).status)); assert.ok([401, 403, 404].includes((await fixture.http.response(entryRoute, "GET", undefined, actor, entryParams)).status)); }
    assert.ok([403, 404].includes((await fixture.http.response(creativeRoute, "GET", undefined, fixture.stranger, { ...entryParams, revisionNumber: String(journey.instagram.revision.number) })).status));
    const foreignProduct = await fixture.http.response(calendarRoute, "POST", { title: "Forged merchant product", goal: "Attempt to use another merchant's catalogue.", productIds: [fixture.retained!.product.product.id], requestKey: randomUUID() }, fixture.stranger, { workspaceId: fixture.foreignWorkspace.id }); assert.ok([400, 403, 404].includes(foreignProduct.status));
    const foreignEntry = await fixture.http.response(campaignRoute + "/entries", "POST", calendarEntryMaterial(fixture), fixture.stranger, params); assert.ok([403, 404].includes(foreignEntry.status));
    fixture.assertNoMarketingProviderCalls();
  });
  await t.test("an explicitly adopted campaign brand guide is pinned in the creative approval rather than inferred for old entries", async () => {
    const source = await fixture.database.prisma.artworkVersion.findFirstOrThrow({ where: { workspaceId: fixture.workspace.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { rightsRevisions: { orderBy: { revision: "desc" }, take: 1 } } });
    const artwork = createArtworkService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now });
    await artwork.saveRights(fixture.owner, fixture.workspace.id, source.artworkId, source.id, { revision: source.rightsRevisions[0]?.revision ?? 0, review: true, rights: { holder: "CosyHousePrints fixture merchant", basis: "Original merchant artwork used in its own brand direction", permittedUses: "Campaign creative and merchant brand guidance", exclusivity: "Merchant-owned", merchantInvolvement: "Merchant directed the original creative", aiDisclosure: "No AI in this fixture", productionDisclosure: "Private local fixture", reference: "PP051 exact campaign brand asset", referenceUrl: null, briefId: null } });
    const rights = await fixture.database.prisma.artworkRightsRevision.findFirstOrThrow({ where: { versionId: source.id }, orderBy: { revision: "desc" } }), guides = createBrandGuideService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now });
    await guides.clearAsset(fixture.owner, fixture.workspace.id, { assetVersionId: source.id, rightsRevisionId: rights.id, uses: ["campaign"], reference: "Merchant confirms the exact campaign use covered by this reviewed source.", requestKey: randomUUID() });
    let guide = await guides.save(fixture.operator, fixture.workspace.id, { expectedLatestVersion: 0, title: "CosyHousePrints campaign guide", datedOn: "2026-12-04", palette: "Sage, cream and charcoal", voice: "Warm and precise", writingSample: "A little nature for your quiet corner", permittedUses: "Merchant campaign creative", assets: [{ versionId: source.id, uses: ["campaign"] }], briefId: null, briefVersion: null, changeSummary: "Initial exact campaign guide", requestKey: randomUUID() });
    assert.ok(guide.version); guide = await guides.submit(fixture.operator, fixture.workspace.id, guide.version.id, { fingerprint: guide.version.fingerprint, reviewerId: fixture.owner.id, requestKey: randomUUID() }); assert.ok(guide.version);
    guide = await guides.publish(fixture.owner, fixture.workspace.id, guide.version.id, { fingerprint: guide.version.fingerprint, expectedCurrentVersionId: null, requestKey: randomUUID() }); assert.ok(guide.current);
    await guides.adoptWork(fixture.operator, fixture.workspace.id, { subjectKind: "campaign", subjectId: journey.campaign.campaign.id, guideVersionId: guide.current.id, expectedGuideVersionId: null, requestKey: randomUUID() });
    let entry = await fixture.http.json<CalendarEntryDetail>(campaignRoute + "/entries", "POST", calendarEntryMaterial(fixture, { title: "Creative using the adopted campaign guide" }), fixture.operator, { campaignId: journey.campaign.campaign.id }, 201);
    entry = await readyCalendarEntry(fixture, await approveCalendarEntry(fixture, entry));
    const request = await fixture.database.prisma.approvalRequest.findUniqueOrThrow({ where: { id: entry.revision.approval!.id } }), snapshot = request.subjectSnapshot as { content?: { brandGuide?: { id?: string } } };
    assert.equal(snapshot.content?.brandGuide?.id, guide.current.id);
    assert.ok((await fixture.database.prisma.brandGuideUse.findMany({ where: { workspaceId: fixture.workspace.id, subjectKind: "campaign", subjectId: journey.campaign.campaign.id } })).some((use) => use.guideVersionId === guide.current!.id));
    const old = await fixture.database.prisma.approvalRequest.findUniqueOrThrow({ where: { id: journey.instagram.revision.approval!.id } }); assert.ok(!(old.subjectSnapshot as { content?: { brandGuide?: unknown } }).content?.brandGuide);
  });
  await t.test("revocation denies a named reviewer's open decision and private file, then an operator's open edit while personal work survives", async () => {
    let entry = await fixture.http.json<CalendarEntryDetail>(campaignRoute + "/entries", "POST", calendarEntryMaterial(fixture, { title: "Named reviewer access" }), fixture.operator, { campaignId: journey.campaign.campaign.id }, 201);
    entry = await requestCalendarApproval(fixture, entry); const approval = entry.revision.approval; assert.ok(approval);
    assert.ok([403, 404].includes((await fixture.http.response(entryRoute, "GET", undefined, fixture.reviewer, { entryId: entry.entry.id })).status));
    await fixture.http.json("workspaces/[workspaceId]/approvals/[id]/approver", "PATCH", { approverId: fixture.reviewer.id }, fixture.owner, { id: approval.id });
    assert.equal((await fixture.http.response(entryRoute, "GET", undefined, fixture.reviewer, { entryId: entry.entry.id })).status, 200);
    await fixture.invitations.revoke(fixture.owner, fixture.workspace.id, fixture.reviewer.id);
    assert.equal((await fixture.http.response("workspaces/[workspaceId]/approvals/[id]/decision", "POST", { titleVersion: entry.revision.number, decision: "approved", reason: "Previously opened review." }, fixture.reviewer, { id: approval.id })).status, 403);
    assert.equal((await fixture.http.response(creativeRoute, "GET", undefined, fixture.reviewer, { entryId: entry.entry.id, revisionNumber: String(entry.revision.number) })).status, 403);
    await fixture.invitations.revoke(fixture.owner, fixture.workspace.id, fixture.operator.id);
    assert.equal((await fixture.http.response(entryRoute, "PATCH", calendarEntryUpdate(entry, { copy: "An edit from an already-open form." }), fixture.operator, { entryId: entry.entry.id })).status, 403);
    const personal = await createDraftRepository(fixture.database.prisma).create(fixture.operator, fixture.personalWorkspace.id, { title: "My own workspace remains available" }); assert.ok(personal.id);
    fixture.assertNoMarketingProviderCalls();
  });
});
