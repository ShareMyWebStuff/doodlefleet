import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createSeoReviewService } from "../../lib/seo-review/service";
import type { SeoField, SeoListingReview, SeoSuggestionDetail, SeoValues } from "../../lib/seo-review/policy";
import { seoReviewFixtureBase, SEO_FIXTURE_EDITED_TITLE, SEO_FIXTURE_SOURCE } from "./seo-review-fixtures";
import { createSeoFixtureProvider } from "./seo-review-provider";
import { seoReviewHttp } from "./seo-review-http";
import { setFixtureSeoReviewService } from "./seo-review-runtime";

export async function createSeoReviewFixture(baseURL?: string, options: { rich?: boolean } = {}) {
  const fixture = await seoReviewFixtureBase(baseURL, options), provider = createSeoFixtureProvider(), service = createSeoReviewService({ database: fixture.database.prisma, provider: provider.provider, now: fixture.now });
  setFixtureSeoReviewService(service);
  return { ...fixture, provider, service, http: seoReviewHttp(fixture.owner, fixture.workspace.id, fixture.listing.listing.id, fixture.baseURL) };
}
export type SeoReviewFixture = Awaited<ReturnType<typeof createSeoReviewFixture>>;
export const seoParams = (suggestion: SeoSuggestionDetail) => ({ suggestionId: suggestion.suggestion.id });
export async function seoListing(fixture: SeoReviewFixture) { return fixture.http.call<SeoListingReview>(); }
export async function seoSuggestion(fixture: SeoReviewFixture, suggestion: SeoSuggestionDetail) { return fixture.http.call<SeoSuggestionDetail>("suggestions/[suggestionId]", "GET", undefined, fixture.owner, seoParams(suggestion)); }
export async function researchSeo(fixture: SeoReviewFixture, changes: Record<string, unknown> = {}) {
  await fixture.http.call("research", "POST", { phrase: "kingfisher bird print", intent: "Find a calm unframed bird illustration for the buyer's home.", source: SEO_FIXTURE_SOURCE, checkedAt: "2026-12-03", requestKey: randomUUID(), ...changes });
  const current = await seoListing(fixture); return current.research.find((item) => item.phrase === (changes.phrase ?? "kingfisher bird print"))!;
}
export async function generateSeo(fixture: SeoReviewFixture, changes: Record<string, unknown> = {}) { return fixture.http.call<SeoSuggestionDetail>("generate", "POST", { fields: ["title", "tags"], researchIds: [], briefId: fixture.briefId, requestKey: randomUUID(), ...changes }); }
export async function reviewSeo(fixture: SeoReviewFixture, suggestion: SeoSuggestionDetail, proposed: SeoValues, acceptedFields: SeoField[], discardedFields: SeoField[] = []) { return fixture.http.call<SeoSuggestionDetail>("suggestions/[suggestionId]/review", "POST", { proposed, acceptedFields, discardedFields, requestKey: randomUUID() }, fixture.owner, seoParams(suggestion)); }
export async function applySeo(fixture: SeoReviewFixture, suggestion: SeoSuggestionDetail, acceptedFields: SeoField[]) {
  const review = suggestion.suggestion.review; assert.ok(review);
  return fixture.http.call<SeoSuggestionDetail>("suggestions/[suggestionId]/apply", "POST", { reviewId: review.id, fingerprint: review.fingerprint, acceptedFields, requestKey: randomUUID() }, fixture.owner, seoParams(suggestion));
}
export async function discardSeo(fixture: SeoReviewFixture, suggestion: SeoSuggestionDetail, fields: SeoField[]) { return fixture.http.call<SeoSuggestionDetail>("suggestions/[suggestionId]/discard", "POST", { fields, requestKey: randomUUID() }, fixture.owner, seoParams(suggestion)); }

/** The accepted field is deliberately edited; discarded tags never reach the
 * local listing, and no generation/review operation can publish to Etsy. */
export async function executeSeoJourney(fixture: SeoReviewFixture) {
  const before = await fixture.library.get(fixture.owner, fixture.workspace.id, fixture.listing.listing.id);
  const research = await researchSeo(fixture); assert.ok(research); assert.equal(research.searchVolume, null); assert.equal(research.rank, null);
  const generated = await generateSeo(fixture, { researchIds: [research.id] });
  assert.equal(generated.suggestion.status, "completed"); assert.ok(generated.suggestion.proposed?.title); assert.ok(generated.suggestion.proposed?.tags);
  assert.deepEqual(await fixture.library.get(fixture.owner, fixture.workspace.id, fixture.listing.listing.id), before);
  const discarded = await discardSeo(fixture, generated, ["tags"]);
  assert.equal(discarded.suggestion.decisions.tags, "discarded");
  assert.deepEqual((await fixture.library.get(fixture.owner, fixture.workspace.id, fixture.listing.listing.id)).editor.tags, before.editor.tags);
  const reviewed = await reviewSeo(fixture, discarded, { title: SEO_FIXTURE_EDITED_TITLE }, ["title"]);
  assert.ok(reviewed.suggestion.review?.canApply, JSON.stringify(reviewed.suggestion.review?.blocking));
  const applied = await applySeo(fixture, reviewed, ["title"]), refreshed = await seoSuggestion(fixture, applied), after = await fixture.library.get(fixture.owner, fixture.workspace.id, fixture.listing.listing.id);
  assert.equal(after.listing.id, before.listing.id); assert.equal(after.listing.title, SEO_FIXTURE_EDITED_TITLE);
  assert.equal(after.listing.titleVersion, before.listing.titleVersion + 1);
  assert.equal(after.editor.description, before.editor.description); assert.deepEqual(after.editor.tags, before.editor.tags);
  assert.equal(after.editor.productId, before.editor.productId); assert.equal(after.editor.shopId, before.editor.shopId); assert.deepEqual(after.editor.variants, before.editor.variants); assert.equal(after.editor.mediaPackVersionId, before.editor.mediaPackVersionId);
  assert.equal(refreshed.suggestion.decisions.title, "accepted"); assert.equal(refreshed.suggestion.decisions.tags, "discarded");
  assert.equal(fixture.externalRequests(), 0);
  if (fixture.originalApproval) { const current = await fixture.publication.get(fixture.owner, fixture.workspace.id, after.listing.id); assert.equal(current.currentApproval, null); assert.ok(current.history.some((record) => record.id === fixture.originalApproval!.id)); }
  return { generated, reviewed, applied: refreshed, before, after, research, report: { mode: "fixture", editedTitleAccepted: true, tagsDiscarded: true, onlyTitleChanged: true, sourceListingIdPreserved: true, publicationNeedsFreshSignoff: Boolean(fixture.originalApproval), originalResearchSourceRetained: true, fabricatedMetrics: false, externalProviderRequests: 0 } };
}

export async function executeSeoValidationRecovery(fixture: SeoReviewFixture) {
  const before = await fixture.library.get(fixture.owner, fixture.workspace.id, fixture.listing.listing.id);
  fixture.provider.setMode("unsupported"); const unsupported = await generateSeo(fixture);
  const flagged = await reviewSeo(fixture, unsupported, unsupported.suggestion.proposed!, ["title", "tags"]);
  assert.ok(flagged.suggestion.review?.blocking.some((issue) => issue.origin === "claims" && /frame/iu.test(issue.message)));
  assert.ok(flagged.suggestion.review?.blocking.some((issue) => issue.code === "etsy_tag_length"));
  const corrected = await reviewSeo(fixture, flagged, { title: "Kingfisher botanical print supplied unframed", tags: ["kingfisher print", "bird art"] }, ["title", "tags"]);
  assert.equal(corrected.suggestion.review?.blocking.length, 0); await discardSeo(fixture, corrected, ["title", "tags"]);
  fixture.provider.setMode("timeout"); const failed = await generateSeo(fixture, { fields: ["description"] }); assert.equal(failed.suggestion.status, "failed");
  assert.deepEqual(await fixture.library.get(fixture.owner, fixture.workspace.id, fixture.listing.listing.id), before);
  fixture.provider.setMode("valid"); const retried = await fixture.http.call<SeoSuggestionDetail>("suggestions/[suggestionId]/retry", "POST", { requestKey: randomUUID() }, fixture.owner, seoParams(failed)); assert.equal(retried.suggestion.status, "completed");
  await discardSeo(fixture, retried, ["description"]);
  assert.deepEqual(await fixture.library.get(fixture.owner, fixture.workspace.id, fixture.listing.listing.id), before);
  assert.equal(fixture.externalRequests(), 0);
  return { flagged, corrected, failed, retried, report: { unsupportedFrameClaimVisible: true, invalidChannelTagVisible: true, editedProposalRevalidated: true, correctionClearsBlockingCopyIssues: true, timeoutRetrySucceeded: true, generationRetryAndDiscardPreserveDraft: true, marketplaceWrites: 0, externalProviderRequests: 0 } };
}
