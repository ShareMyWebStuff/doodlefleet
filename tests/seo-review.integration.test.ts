import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import type { SeoListingReview, SeoSuggestionDetail } from "../lib/seo-review/policy";
import { applySeo, createSeoReviewFixture, discardSeo, executeSeoJourney, generateSeo, researchSeo, reviewSeo, seoParams, seoSuggestion } from "./helpers/seo-review-journey";

register(new URL("./helpers/seo-review-runtime-loader.mjs", import.meta.url));

test("PP047 SEO research and copy review preserve local drafts until explicitly accepted under current authority", { timeout: 300_000 }, async (t) => {
  const fixture = await createSeoReviewFixture(); t.after(fixture.close);
  const { owner, operator, reviewer, stranger, admin, workspace, listing, http, provider } = fixture;
  await t.test("research retains its source and unknown metrics; the provider receives selected guidance and accepted facts rather than invented demand", async () => {
    const research = await researchSeo(fixture);
    assert.equal(research.searchVolume, null); assert.equal(research.rank, null); assert.equal(research.source, "Etsy autocomplete, checked 3 December 2026");
    const unproven = await http.response("research", "POST", { phrase: "unsupported volume", intent: "An unverified search estimate.", source: "Seller assumption", searchVolume: 1000, rank: 1, requestKey: randomUUID() }); assert.equal(unproven.status, 400);
    const measured = await researchSeo(fixture, { phrase: "sourced bird query", searchVolume: 42, rank: 7, metricSource: "Fixture research report, actual recorded sample; not current Etsy statistics." });
    assert.equal(measured.searchVolume, 42); assert.equal(measured.rank, 7); assert.ok(measured.metricSource);
    const suggestion = await generateSeo(fixture, { researchIds: [research.id], fields: ["title", "tags"] }); assert.equal(suggestion.suggestion.status, "completed");
    const sent = provider.inputs.at(-1)!;
    assert.deepEqual(sent.fields, ["title", "tags"]); assert.equal(sent.destination.shopId, fixture.shopA.id); assert.equal(sent.destination.channel, "etsy");
    assert.equal(sent.brandBrief?.id, fixture.briefId); assert.equal(sent.brandBrief?.version, fixture.acceptedBrief.version);
    assert.ok(sent.facts.product?.name.includes("Kingfisher")); assert.ok(sent.facts.variants.length > 0); assert.ok(sent.facts.variants.every((variant) => variant.frame?.toLowerCase() === "unframed"));
    assert.deepEqual(sent.research.map((item) => item.id), [research.id]); assert.ok(!sent.facts.approvedStatements.some((statement) => statement.includes("autocomplete")));
    await discardSeo(fixture, suggestion, ["title", "tags"]);
  });
  await t.test("generation and discard leave the source unchanged; accepting an edited title changes that field alone after refresh", async () => { await executeSeoJourney(fixture); });
  await t.test("unsupported frame claims and blocking channel tags are visible, rechecked after editing and never become a publication action", async () => {
    const before = await fixture.library.get(owner, workspace.id, listing.listing.id); provider.setMode("unsupported");
    const suggestion = await generateSeo(fixture); assert.equal(suggestion.suggestion.status, "completed");
    const reviewed = await reviewSeo(fixture, suggestion, suggestion.suggestion.proposed!, ["title", "tags"]), comparison = reviewed.suggestion.review!;
    assert.ok(comparison.blocking.some((issue) => issue.origin === "claims" && /frame/iu.test(issue.message)));
    assert.ok(comparison.blocking.some((issue) => issue.code === "etsy_tag_length"));
    assert.ok(comparison.advisories.some((issue) => issue.origin === "seo")); assert.equal(comparison.canApply, false);
    const rejected = await http.response("suggestions/[suggestionId]/apply", "POST", { reviewId: comparison.id, fingerprint: comparison.fingerprint, acceptedFields: ["title", "tags"], requestKey: randomUUID() }, owner, seoParams(reviewed)); assert.equal(rejected.status, 400);
    assert.deepEqual(await fixture.library.get(owner, workspace.id, listing.listing.id), before);
    const corrected = await reviewSeo(fixture, reviewed, { title: "Kingfisher botanical print supplied unframed", tags: ["kingfisher print", "bird art"] }, ["title", "tags"]);
    assert.equal(corrected.suggestion.review?.blocking.length, 0, JSON.stringify(corrected.suggestion.review?.blocking)); assert.equal(corrected.suggestion.review?.canApply, true);
    await discardSeo(fixture, corrected, ["title", "tags"]); provider.setMode("valid");
    assert.deepEqual(await fixture.library.get(owner, workspace.id, listing.listing.id), before);
  });
  await t.test("provider timeout and explicit retry retain the draft, request evidence and original listing identity", async () => {
    const before = await fixture.library.get(owner, workspace.id, listing.listing.id), count = provider.calls(); provider.setMode("timeout");
    const failed = await generateSeo(fixture, { fields: ["description"] });
    assert.equal(failed.suggestion.status, "failed"); assert.match(failed.suggestion.error ?? "", /timed out/iu); assert.equal(provider.calls(), count + 1);
    assert.deepEqual(await fixture.library.get(owner, workspace.id, listing.listing.id), before);
    provider.setMode("valid");
    const retried = await http.call<SeoSuggestionDetail>("suggestions/[suggestionId]/retry", "POST", { requestKey: randomUUID() }, owner, seoParams(failed));
    assert.equal(retried.suggestion.id, failed.suggestion.id); assert.equal(retried.suggestion.status, "completed"); assert.equal(retried.suggestion.attempts, 2); assert.equal(provider.calls(), count + 2);
    assert.deepEqual(await fixture.library.get(owner, workspace.id, listing.listing.id), before);
    await discardSeo(fixture, retried, ["description"]);
  });
  await t.test("an already-open comparison cannot overwrite a newer title and must show the current values before a new explicit application", async () => {
    const generated = await generateSeo(fixture, { fields: ["title"] });
    const reviewed = await reviewSeo(fixture, generated, { title: "Kingfisher bird print for a peaceful botanical home" }, ["title"]), old = reviewed.suggestion.review!;
    const latestTitle = "Merchant's newer Kingfisher title from a second tab"; await fixture.edit({ title: latestTitle });
    const stale = await http.response("suggestions/[suggestionId]/apply", "POST", { reviewId: old.id, fingerprint: old.fingerprint, acceptedFields: ["title"], requestKey: randomUUID() }, owner, seoParams(reviewed)); assert.equal(stale.status, 409);
    assert.equal((await fixture.library.get(owner, workspace.id, listing.listing.id)).listing.title, latestTitle);
    const fresh = await reviewSeo(fixture, await seoSuggestion(fixture, reviewed), { title: "Kingfisher bird print for a peaceful botanical home" }, ["title"]);
    assert.equal(fresh.suggestion.review?.current.title, latestTitle); assert.notEqual(fresh.suggestion.review?.fingerprint, old.fingerprint);
    assert.equal(fresh.suggestion.review?.canApply, true); await applySeo(fixture, fresh, ["title"]);
    assert.equal((await fixture.library.get(owner, workspace.id, listing.listing.id)).listing.title, "Kingfisher bird print for a peaceful botanical home");
  });
  await t.test("foreign, ungranted, reviewer and cross-origin requests cannot read research, generate or apply another workspace's suggestion", async () => {
    const generated = await generateSeo(fixture, { fields: ["title"] }), reviewed = await reviewSeo(fixture, generated, { title: "Kingfisher unframed botanical bird print" }, ["title"]), review = reviewed.suggestion.review!;
    const beforeCalls = provider.calls();
    for (const actor of [stranger, admin, null]) {
      assert.ok([401, 403, 404].includes((await http.response("", "GET", undefined, actor)).status));
      assert.ok([401, 403, 404].includes((await http.response("generate", "POST", { fields: ["title"], researchIds: [], briefId: fixture.briefId, requestKey: randomUUID() }, actor)).status));
      assert.ok([401, 403, 404].includes((await http.response("suggestions/[suggestionId]/apply", "POST", { reviewId: review.id, fingerprint: review.fingerprint, acceptedFields: ["title"], requestKey: randomUUID() }, actor, seoParams(reviewed))).status));
    }
    assert.equal((await http.response("generate", "POST", { fields: ["title"], researchIds: [], briefId: fixture.briefId, requestKey: randomUUID() }, reviewer)).status, 403);
    assert.ok([403, 404].includes((await http.response("", "GET", undefined, owner, { workspaceId: fixture.foreignWorkspace.id, listingId: listing.listing.id })).status));
    assert.ok([403, 404].includes((await http.response("", "GET", undefined, stranger, { workspaceId: fixture.foreignWorkspace.id, listingId: listing.listing.id })).status));
    assert.equal((await http.response("research", "POST", { phrase: "forged", intent: "Not authorised", source: "Fixture", listingId: fixture.foreignListing.listing.id, requestKey: randomUUID() })).status, 400);
    assert.equal((await http.response("generate", "POST", { fields: ["title"], researchIds: [], requestKey: randomUUID() }, owner, {}, "https://untrusted.example.test")).status, 403);
    assert.equal(provider.calls(), beforeCalls); await discardSeo(fixture, reviewed, ["title"]);
  });
  await t.test("revocation during generation and from an already-open suggestion denies the next protected request while personal work remains available", async () => {
    const generated = await generateSeo(fixture, { fields: ["title"] }), reviewed = await reviewSeo(fixture, generated, { title: "Kingfisher unframed print for a quiet room" }, ["title"]), review = reviewed.suggestion.review!;
    const member = await http.response("", "GET", undefined, operator); assert.equal(member.status, 200); assert.equal((await member.json() as SeoListingReview).access.role, "operator");
    const count = provider.calls(), release = provider.defer();
    const pending = http.response("generate", "POST", { fields: ["title"], researchIds: [], briefId: fixture.briefId, requestKey: randomUUID() }, operator);
    try { const deadline = Date.now() + 10000; while (provider.calls() === count && Date.now() < deadline) await new Promise((done) => setTimeout(done, 10)); assert.equal(provider.calls(), count + 1); await fixture.invitations.revoke(owner, workspace.id, operator.id); } finally { release(); }
    assert.equal((await pending).status, 403);
    assert.equal((await http.response("", "GET", undefined, operator)).status, 403);
    assert.equal((await http.response("suggestions/[suggestionId]", "GET", undefined, operator, seoParams(reviewed))).status, 403);
    assert.equal((await http.response("suggestions/[suggestionId]/apply", "POST", { reviewId: review.id, fingerprint: review.fingerprint, acceptedFields: ["title"], requestKey: randomUUID() }, operator, seoParams(reviewed))).status, 403);
    const personal = await fixture.library.create(operator, fixture.personalWorkspace.id, { title: "Operator personal SEO work remains available", requestKey: randomUUID() }); assert.equal(personal.access.role, "owner");
    assert.equal(fixture.externalRequests(), 0);
  });
});
