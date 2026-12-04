import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createBrandGuideService } from "../../lib/brand-guides/service";
import type { BrandGuideUseKind, GuideVersion } from "../../lib/brand-guides/policy";
import { createListingPublicationService } from "../../lib/listing-publication/service";
import { createShopSetupService } from "../../lib/workspaces/shop-setup";
import { createBriefService } from "../../lib/workspaces/briefs";
import { createDraftRepository } from "../../lib/workspaces/drafts";
import { readBrandGuideContextInTransaction } from "../../lib/brand-guides/work";
import { publicationFixtureSettings } from "./listing-publication-fixtures";
import { brandGuideHttp, brandGuideRoute, brandGuideVersionRoute } from "./brand-guide-http";
import { brandGuideChecksum, createBrandGuideFixture, type BrandGuideFixture } from "./brand-guide-fixtures";
import { setFixtureBrandGuideService } from "./brand-guide-runtime";

export type GuideDetail = Omit<Awaited<ReturnType<ReturnType<typeof createBrandGuideService>["get"]>>, "version"> & { version: GuideVersion };
export async function brandGuideJourneyFixture() {
  const fixture = await createBrandGuideFixture();
  const service = createBrandGuideService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now });
  setFixtureBrandGuideService(service);
  return { ...fixture, service, http: brandGuideHttp(fixture.baseURL, fixture.workspace.id, fixture.owner) };
}
export type GuideJourneyFixture = Awaited<ReturnType<typeof brandGuideJourneyFixture>>;
export function guideMaterial(logo: BrandGuideFixture["firstLogo"], latest = 0, changes: Record<string, unknown> = {}) {
  return {
    expectedLatestVersion: latest, title: "CosyHousePrints merchant brand guide", datedOn: "2026-12-04",
    palette: "Sage #377C78, warm cream #F8F1E5 and charcoal #303638.",
    voice: "Warm, practical and reassuring; describe print options precisely without unsupported claims.",
    writingSample: "Make a quiet corner feel like home with a Kingfisher botanical print.",
    permittedUses: "Use the cleared logo and warm visual direction in shop pages, listing content and campaign drafts.",
    assets: [{ versionId: logo.version.id, uses: ["shop", "listing", "artwork", "campaign"] }],
    changeSummary: latest ? "Revised logo and a warmer, more welcoming voice." : "Initial reviewed merchant brand guide.",
    requestKey: randomUUID(), ...changes,
  };
}
export async function clearGuideLogo(fixture: GuideJourneyFixture, logo = fixture.firstLogo, uses: BrandGuideUseKind[] = ["shop", "listing", "artwork", "campaign"]) {
  const rights = await fixture.database.prisma.artworkRightsRevision.findFirstOrThrow({ where: { versionId: logo.version.id, workspaceId: fixture.workspace.id }, orderBy: { revision: "desc" } });
  return fixture.http.json(brandGuideRoute + "/clearances", "POST", { assetVersionId: logo.version.id, rightsRevisionId: rights.id, uses, reference: logo === fixture.restrictedLogo ? "Owner confirms the shop-only licence; no campaign clearance." : "Owner confirms the recorded rights cover the named uses for this exact logo version.", requestKey: randomUUID() });
}
export async function prepareGuide(fixture: GuideJourneyFixture, body = guideMaterial(fixture.firstLogo)) {
  return fixture.http.json<GuideDetail>(brandGuideRoute, "POST", body, fixture.operator, {}, 201);
}
export async function submitGuide(fixture: GuideJourneyFixture, detail: GuideDetail) {
  return fixture.http.json<GuideDetail>(brandGuideVersionRoute + "/submit", "POST", { fingerprint: detail.version.fingerprint, reviewerId: fixture.owner.id, requestKey: randomUUID() }, fixture.operator, { versionId: detail.version.id });
}
export async function publishGuide(fixture: GuideJourneyFixture, detail: GuideDetail) {
  return fixture.http.json<GuideDetail>(brandGuideVersionRoute + "/publish", "POST", { fingerprint: detail.version.fingerprint, expectedCurrentVersionId: detail.current?.id ?? null, requestKey: randomUUID() }, fixture.owner, { versionId: detail.version.id });
}
export async function adoptGuide(fixture: GuideJourneyFixture, listingId: string, guide: GuideVersion, expectedGuideVersionId: string | null = null) {
  return fixture.http.json(brandGuideRoute + "/adopt", "POST", { subjectKind: "listing", subjectId: listingId, guideVersionId: guide.id, expectedGuideVersionId, requestKey: randomUUID() }, fixture.operator);
}

/** Normal routes for guide preparation/review plus the normal PP026 service for
 * the listing sign-off. All source files, renders, prices and media are real
 * earlier workflow records in the same isolated fixture workspace. */
export async function executeBrandGuideJourney(fixture: GuideJourneyFixture) {
  await clearGuideLogo(fixture); await clearGuideLogo(fixture, fixture.secondLogo);
  const briefs = createBriefService({ database: fixture.database.prisma, now: fixture.now });
  let brief = await briefs.create(fixture.operator, fixture.workspace.id, { title: "CosyHousePrints agreed brand and range" });
  brief = await briefs.saveDraft(fixture.operator, fixture.workspace.id, brief.id, { editRevision: brief.editRevision, title: brief.title, content: { proposedName: "CosyHousePrints", voice: "Warm, practical and reassuring", palette: "Sage, warm cream and charcoal", positioningReason: "A quiet coordinated botanical print range for UK homes." } });
  const submittedBrief = await briefs.submit(fixture.operator, fixture.workspace.id, brief.id, { editRevision: brief.editRevision, reviewerId: fixture.owner.id, scope: "Approve the brand direction for the initial botanical range.", changeSummary: "Initial merchant brief for the dated guide." });
  await briefs.decide(fixture.owner, fixture.workspace.id, brief.id, { version: submittedBrief.version, decision: "accepted", comments: "Merchant accepts this brand and range direction." });
  const briefReference = { briefId: brief.id, briefVersion: submittedBrief.version };
  let first = await prepareGuide(fixture, guideMaterial(fixture.firstLogo, 0, briefReference)); assert.equal(first.current, null);
  first = await submitGuide(fixture, first); first = await publishGuide(fixture, first);
  assert.equal(first.current?.id, first.version.id); assert.equal(first.version.content.assets[0].versionId, fixture.firstLogo.version.id);
  const catalogue = await fixture.listings(), listingId = catalogue.draft.listing.id, siblingId = catalogue.sibling.listing.id;
  const unrecorded = await fixture.database.prisma.$transaction((tx) => readBrandGuideContextInTransaction(tx, fixture.workspace.id, { subjectKind: "listing", subjectId: listingId, subjectVersion: "legacy-unrecorded-approval" }));
  assert.equal(unrecorded.label, "Version not recorded"); assert.equal(unrecorded.recorded, null); assert.equal(unrecorded.adopted, null);
  await adoptGuide(fixture, listingId, first.version); await adoptGuide(fixture, siblingId, first.version);
  const setup = createShopSetupService({ database: fixture.database.prisma });
  const shop = await setup.get(fixture.owner, fixture.workspace.id, fixture.shopA.id);
  await setup.save(fixture.owner, fixture.workspace.id, fixture.shopA.id, { revision: shop.configuration?.revision ?? 0, channel: "etsy", content: { ...shop.configuration!.content, delivery: { destinations: "GB - United Kingdom", processingEstimate: "Made to order; dispatch in 1 to 3 business days." } } });
  const publication = createListingPublicationService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now });
  let review = await publication.get(fixture.owner, fixture.workspace.id, listingId);
  review = await publication.saveSettings(fixture.owner, fixture.workspace.id, listingId, { expectedVersion: review.settings.version, requestKey: randomUUID(), content: { ...review.settings.content, ...publicationFixtureSettings } });
  assert.deepEqual(review.validation.blocking, []);
  review = await publication.signoff(fixture.owner, fixture.workspace.id, listingId, { fingerprint: review.fingerprint, requestKey: randomUUID(), reviewedSnapshot: review.snapshot, note: "Merchant approves the exact Kingfisher listing prepared with brand guide version 1." });
  assert.ok(review.currentApproval);
  const uses = await fixture.database.prisma.brandGuideUse.findMany({ where: { workspaceId: fixture.workspace.id, subjectId: listingId } });
  assert.ok(uses.length > 0, "A listing approval records its explicitly adopted brand guide."); assert.ok(uses.every((use) => use.guideVersionId === first.version.id));
  const approvedId = review.currentApproval.approvalId, historicalBefore = await publication.history(fixture.owner, fixture.workspace.id, listingId, approvedId);
  assert.equal(historicalBefore.snapshot.brandGuide?.id, first.version.id); assert.equal(historicalBefore.snapshot.brandGuide?.number, 1);
  const savedBefore = await fixture.database.prisma.listing.findUniqueOrThrow({ where: { id: listingId } });
  fixture.tick();
  let second = await prepareGuide(fixture, guideMaterial(fixture.secondLogo, 1, { ...briefReference, voice: "Warmer and more welcoming, with straightforward print and frame descriptions.", writingSample: "Welcome a little nature home with a warm Kingfisher corner." }));
  assert.ok(second.version.changes.some((change) => /voice|asset|file/i.test(change.field)));
  second = await submitGuide(fixture, second); second = await publishGuide(fixture, second);
  assert.equal(second.current?.id, second.version.id); assert.equal(second.current?.number, 2);
  const newerDraft = await createDraftRepository(fixture.database.prisma).create(fixture.operator, fixture.workspace.id, { title: "New Kingfisher draft using the revised guide" });
  await adoptGuide(fixture, newerDraft.id, second.version);
  assert.equal((await fixture.database.prisma.brandGuideWorkBinding.findUniqueOrThrow({ where: { workspaceId_subjectKind_subjectId: { workspaceId: fixture.workspace.id, subjectKind: "listing", subjectId: newerDraft.id } } })).guideVersionId, second.version.id);
  const historicalAfter = await publication.history(fixture.owner, fixture.workspace.id, listingId, approvedId);
  assert.deepEqual(historicalAfter.snapshot, historicalBefore.snapshot);
  assert.deepEqual(await fixture.database.prisma.listing.findUniqueOrThrow({ where: { id: listingId } }), savedBefore);
  const retained = await fixture.http.json<GuideDetail>(brandGuideVersionRoute, "GET", undefined, fixture.owner, { versionId: first.version.id });
  assert.equal(retained.version.content.assets[0].versionId, fixture.firstLogo.version.id);
  assert.equal(retained.version.content.assets[0].sha256, fixture.firstLogo.sha256);
  const filePath = brandGuideVersionRoute + "/assets/[assetVersionId]/file", fileParams = { versionId: first.version.id, assetVersionId: fixture.firstLogo.version.id };
  const originalFile = await fixture.http.response(filePath, "GET", undefined, fixture.owner, fileParams); assert.equal(originalFile.status, 200);
  assert.match(originalFile.headers.get("cache-control") ?? "", /no-store/iu);
  assert.equal(brandGuideChecksum(new Uint8Array(await originalFile.arrayBuffer())), fixture.firstLogo.sha256);
  assert.equal((await fixture.http.response(filePath, "GET", undefined, fixture.stranger, fileParams)).status, 403);
  assert.ok([403, 404].includes((await fixture.http.response(filePath, "GET", undefined, fixture.owner, { versionId: first.version.id, assetVersionId: fixture.secondLogo.version.id })).status));
  const tasksBefore = await fixture.database.prisma.workspaceTask.findMany({ where: { workspaceId: fixture.workspace.id, listingId: { in: [listingId, siblingId] } }, select: { id: true }, orderBy: { id: "asc" } });
  const selection = { listingIds: [listingId], assigneeId: fixture.operator.id, dueDate: "2026-12-08", requestKey: randomUUID() };
  await fixture.http.json(brandGuideVersionRoute + "/review-drafts", "POST", selection, fixture.operator, { versionId: second.version.id });
  await fixture.http.json(brandGuideVersionRoute + "/review-drafts", "POST", selection, fixture.operator, { versionId: second.version.id });
  await fixture.http.json(brandGuideVersionRoute + "/review-drafts", "POST", { ...selection, requestKey: randomUUID() }, fixture.operator, { versionId: second.version.id });
  const selectedReviews = await fixture.database.prisma.brandGuideDraftReview.findMany({ where: { workspaceId: fixture.workspace.id, guideVersionId: second.version.id } });
  assert.equal(selectedReviews.length, 1); assert.equal(selectedReviews[0].listingId, listingId);
  const selectedTask = await fixture.database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: selectedReviews[0].taskId } });
  assert.equal(selectedTask.assigneeId, fixture.operator.id); assert.equal(selectedTask.listingId, listingId); assert.ok(selectedTask.nextAction?.includes(second.version.id));
  assert.equal(await fixture.database.prisma.brandGuideDraftReview.count({ where: { workspaceId: fixture.workspace.id, listingId: siblingId } }), 0);
  assert.equal(await fixture.database.prisma.workspaceTask.count({ where: { workspaceId: fixture.workspace.id, listingId: { in: [listingId, siblingId] } } }), tasksBefore.length + 1);
  assert.equal(fixture.networkRequests(), 0);
  return { first, second, brief, newerDraft, catalogue, publication, approvedId, selectedTask, report: {
    provider: "fixture", currentGuideVersion: 2, listingApprovedWithGuideVersion: 1,
    originalLogoChecksum: fixture.firstLogo.sha256, replacementLogoChecksum: fixture.secondLogo.sha256,
    historicalGuideAssetVersionPreserved: true, approvedListingContentPreserved: true, acceptedBriefVersionReferenced: true,
    selectedDraftReviewTasks: 1, unselectedDraftReviewTasks: 0, duplicateReviewTaskPrevented: true, newDraftUsesCurrentGuide: true,
    liveProviderRequests: 0,
  } };
}
