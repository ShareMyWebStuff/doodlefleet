import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { approvedScenePrint } from "./helpers/scene-fixtures";
import { brandGuideRoute, brandGuideVersionRoute } from "./helpers/brand-guide-http";
import { brandGuideJourneyFixture, executeBrandGuideJourney, guideMaterial, clearGuideLogo, prepareGuide, submitGuide, type GuideDetail } from "./helpers/brand-guide-journey";

register(new URL("./helpers/brand-guide-runtime-loader.mjs", import.meta.url));

test("PP062 brand guides retain exact approved assets, review rights and selected draft work without rewriting history", { timeout: 300_000 }, async (t) => {
  const fixture = await brandGuideJourneyFixture(); t.after(() => fixture.close());
  let journey: Awaited<ReturnType<typeof executeBrandGuideJourney>>;
  await t.test("an unassigned Reviewer cannot inspect private guide-preparation activity", async () => {
    await clearGuideLogo(fixture);
    const unassigned = await fixture.http.json<GuideDetail>(brandGuideRoute, "GET", undefined, fixture.reviewer);
    assert.equal(unassigned.current, null); assert.deepEqual(unassigned.versions, []); assert.deepEqual(unassigned.events, []);
  });
  await t.test("an operator prepares a dated guide, the merchant publishes it, a listing retains guide 1 after guide 2 and only the selected older draft gets one task", async () => {
    journey = await executeBrandGuideJourney(fixture);
    assert.ok(journey.second.version.review?.decidedAt); assert.equal(journey.second.version.review?.decidedByName, "supplier-connection-owner");
    await assert.rejects(fixture.database.prisma.brandGuideVersion.update({ where: { id: journey.first.version.id }, data: { title: "An attempt to rewrite the earlier guide" } }));
  });
  await t.test("adoption keeps the subject's existing permissions and an ordinary completed review task cannot adopt or approve changed work", async () => {
    const adopt = { subjectKind: "shop", subjectId: fixture.shopA.id, guideVersionId: journey.second.version.id, expectedGuideVersionId: null, requestKey: randomUUID() };
    assert.equal((await fixture.http.response(brandGuideRoute + "/adopt", "POST", adopt, fixture.operator)).status, 403);
    await fixture.http.json(brandGuideRoute + "/adopt", "POST", { ...adopt, requestKey: randomUUID() }, fixture.owner);
    await fixture.http.json(brandGuideRoute + "/adopt", "POST", { ...adopt, subjectKind: "artwork", subjectId: fixture.firstLogo.artworkId, requestKey: randomUUID() }, fixture.operator);
    const listingId = journey.catalogue.draft.listing.id;
    const before = await journey.publication.history(fixture.owner, fixture.workspace.id, listingId, journey.approvedId);
    await fixture.http.json("workspaces/[workspaceId]/tasks/[id]/complete", "POST", { version: journey.selectedTask.version, evidence: "Compared the revised logo and voice; no saved listing wording or approval was changed." }, fixture.operator, { id: journey.selectedTask.id });
    const binding = await fixture.database.prisma.brandGuideWorkBinding.findUniqueOrThrow({ where: { workspaceId_subjectKind_subjectId: { workspaceId: fixture.workspace.id, subjectKind: "listing", subjectId: listingId } } });
    assert.equal(binding.guideVersionId, journey.first.version.id);
    assert.deepEqual((await journey.publication.history(fixture.owner, fixture.workspace.id, listingId, journey.approvedId)).snapshot, before.snapshot);
    assert.equal(await fixture.database.prisma.listingPublicationSignoff.count({ where: { workspaceId: fixture.workspace.id, listingId } }), 1);
  });
  await t.test("an artwork print approval requires confirmation of the explicitly selected guide and records that exact version", async () => {
    const print = await approvedScenePrint(fixture.context, { approve: false, title: "Kingfisher print prepared under the current merchant guide" });
    await fixture.http.json(brandGuideRoute + "/adopt", "POST", { subjectKind: "artwork", subjectId: print.artworkId, guideVersionId: journey.second.version.id, expectedGuideVersionId: null, requestKey: randomUUID() }, fixture.operator);
    const approval = { revision: 1, outputChecksum: print.detail.current.full!.result!.sha256, inspectedOutput: true };
    await assert.rejects(print.prints.approve(fixture.owner, fixture.workspace.id, print.detail.preparation.id, approval), (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === 409));
    const approved = await print.prints.approve(fixture.owner, fixture.workspace.id, print.detail.preparation.id, { ...approval, guideVersionId: journey.second.version.id });
    assert.equal(approved.current.approval?.brandGuide?.id, journey.second.version.id);
    assert.equal(await fixture.database.prisma.brandGuideUse.count({ where: { workspaceId: fixture.workspace.id, subjectKind: "artwork", subjectId: print.artworkId, subjectVersion: `print:${approved.current.approval!.id}`, guideVersionId: journey.second.version.id } }), 1);
  });
  await t.test("shop-only rights identify the logo and campaign use, block publication and leave the current approved guide available", async () => {
    await clearGuideLogo(fixture, fixture.restrictedLogo, ["shop"]);
    let restricted = await prepareGuide(fixture, guideMaterial(fixture.restrictedLogo, 2, { assets: [{ versionId: fixture.restrictedLogo.version.id, uses: ["shop", "campaign"] }] }));
    const reasons = restricted.blockers.join(" "); assert.match(reasons, /campaign/i); assert.match(reasons, /logo|cosyhouse-logo\.png/i);
    const submitted = await fixture.http.response(brandGuideVersionRoute + "/submit", "POST", { fingerprint: restricted.version.fingerprint, reviewerId: fixture.owner.id, requestKey: randomUUID() }, fixture.operator, { versionId: restricted.version.id });
    assert.ok([200, 400, 409].includes(submitted.status)); if (submitted.status === 200) restricted = await submitted.json() as GuideDetail;
    const response = await fixture.http.response(brandGuideVersionRoute + "/publish", "POST", { fingerprint: restricted.version.fingerprint, expectedCurrentVersionId: journey.second.version.id, requestKey: randomUUID() }, fixture.owner, { versionId: restricted.version.id });
    assert.ok([400, 409].includes(response.status));
    const current = await fixture.http.json<GuideDetail>(brandGuideVersionRoute, "GET", undefined, fixture.owner, { versionId: journey.second.version.id }); assert.equal(current.current?.id, journey.second.version.id);
    assert.equal(await fixture.database.prisma.brandGuideReview.count({ where: { versionId: restricted.version.id, status: "published" } }), 0);
  });
  await t.test("an unchanged membership cannot publish; only an owner-authorised named Reviewer decides the exact revision once", async () => {
    let candidate = await prepareGuide(fixture, guideMaterial(fixture.secondLogo, 3, { voice: "Clear, warm guidance for the next reviewed guide.", changeSummary: "Clarify the voice guidance after the rights-blocked proposal." }));
    candidate = await submitGuide(fixture, candidate);
    const params = { versionId: candidate.version.id }, body = { fingerprint: candidate.version.fingerprint, expectedCurrentVersionId: journey.second.version.id, requestKey: randomUUID() };
    assert.equal((await fixture.http.response(brandGuideVersionRoute + "/publish", "POST", body, fixture.operator, params)).status, 403);
    assert.equal((await fixture.http.response(brandGuideVersionRoute + "/publish", "POST", body, fixture.reviewer, params)).status, 403);
    for (const actor of [fixture.stranger, fixture.admin, null]) assert.ok([401, 403].includes((await fixture.http.response(brandGuideVersionRoute, "GET", undefined, actor, params)).status));
    candidate = await fixture.http.json<GuideDetail>(brandGuideVersionRoute + "/authorize", "POST", { reviewerId: fixture.reviewer.id, requestKey: randomUUID() }, fixture.owner, params);
    const before = await fixture.database.prisma.brandGuideEvent.count({ where: { workspaceId: fixture.workspace.id, versionId: candidate.version.id, action: "published" } });
    const outcomes = await Promise.all([
      fixture.http.response(brandGuideVersionRoute + "/publish", "POST", body, fixture.reviewer, params),
      fixture.http.response(brandGuideVersionRoute + "/publish", "POST", body, fixture.reviewer, params),
      fixture.http.response(brandGuideVersionRoute + "/publish", "POST", { ...body, requestKey: randomUUID() }, fixture.owner, params),
    ]);
    assert.deepEqual(outcomes.map((response) => response.status), [200, 200, 403], "Reassigned reviewer authority is rechecked even when the previous reviewer submits concurrently.");
    const published = await fixture.http.json<GuideDetail>(brandGuideVersionRoute, "GET", undefined, fixture.reviewer, params); assert.equal(published.current?.id, candidate.version.id);
    const pointer = await fixture.database.prisma.workspaceBrandGuide.findUniqueOrThrow({ where: { workspaceId: fixture.workspace.id } }); assert.equal(pointer.currentVersionId, candidate.version.id);
    assert.equal(await fixture.database.prisma.brandGuideEvent.count({ where: { workspaceId: fixture.workspace.id, versionId: candidate.version.id, action: "published" } }), before + 1);
  });
  await t.test("stale guide previews cannot overwrite a newer current revision", async () => {
    const list = await fixture.service.list(fixture.owner, fixture.workspace.id);
    const latest = list.latest!;
    let candidate = await prepareGuide(fixture, guideMaterial(fixture.secondLogo, latest.number, { voice: "Another exact revision to demonstrate stale current-guide protection." })); candidate = await submitGuide(fixture, candidate);
    const response = await fixture.http.response(brandGuideVersionRoute + "/publish", "POST", { fingerprint: candidate.version.fingerprint, expectedCurrentVersionId: journey.second.version.id, requestKey: randomUUID() }, fixture.owner, { versionId: candidate.version.id });
    assert.equal(response.status, 409);
    const fresh = await fixture.service.get(fixture.owner, fixture.workspace.id, candidate.version.id); assert.notEqual(fresh.current?.id, candidate.version.id);
  });
  await t.test("cross-workspace asset links and selected drafts are rejected without changing the saved guide or existing tasks", async () => {
    const current = await fixture.service.list(fixture.owner, fixture.workspace.id), before = await fixture.database.prisma.brandGuideVersion.count({ where: { workspaceId: fixture.workspace.id } });
    const forged = await fixture.http.response(brandGuideRoute, "POST", guideMaterial(fixture.firstLogo, 0), fixture.stranger, { workspaceId: fixture.foreignWorkspace.id }); assert.ok([400, 403, 404].includes(forged.status));
    const foreignDraft = await createDraftRepository(fixture.database.prisma).create(fixture.stranger, fixture.foreignWorkspace.id, { title: "Another merchant's Kingfisher draft" });
    const selection = await fixture.http.response(brandGuideVersionRoute + "/review-drafts", "POST", { listingIds: [foreignDraft.id], assigneeId: fixture.operator.id, requestKey: randomUUID() }, fixture.operator, { versionId: current.current!.id }); assert.ok([400, 403, 404, 409].includes(selection.status));
    assert.equal(await fixture.database.prisma.brandGuideVersion.count({ where: { workspaceId: fixture.workspace.id } }), before);
    assert.equal(await fixture.database.prisma.brandGuideDraftReview.count({ where: { workspaceId: fixture.workspace.id, listingId: foreignDraft.id } }), 0);
  });
  await t.test("revoking a named reviewer denies the already-open decision and guide history on the next request", async () => {
    const list = await fixture.service.list(fixture.owner, fixture.workspace.id);
    let candidate = await prepareGuide(fixture, guideMaterial(fixture.secondLogo, list.latest!.number, { voice: "Named review authority is checked again when this open form is submitted." })); candidate = await submitGuide(fixture, candidate);
    candidate = await fixture.http.json<GuideDetail>(brandGuideVersionRoute + "/authorize", "POST", { reviewerId: fixture.reviewer.id, requestKey: randomUUID() }, fixture.owner, { versionId: candidate.version.id });
    const filePath = brandGuideVersionRoute + "/assets/[assetVersionId]/file", fileParams = { versionId: candidate.version.id, assetVersionId: fixture.secondLogo.version.id };
    assert.equal((await fixture.http.response(filePath, "GET", undefined, fixture.reviewer, fileParams)).status, 200);
    await fixture.invitations.revoke(fixture.owner, fixture.workspace.id, fixture.reviewer.id);
    const params = { versionId: candidate.version.id };
    assert.equal((await fixture.http.response(brandGuideVersionRoute, "GET", undefined, fixture.reviewer, params)).status, 403);
    assert.equal((await fixture.http.response(filePath, "GET", undefined, fixture.reviewer, fileParams)).status, 403);
    assert.equal((await fixture.http.response(brandGuideVersionRoute + "/publish", "POST", { fingerprint: candidate.version.fingerprint, expectedCurrentVersionId: candidate.current?.id ?? null, requestKey: randomUUID() }, fixture.reviewer, params)).status, 403);
    await fixture.invitations.revoke(fixture.owner, fixture.workspace.id, fixture.operator.id);
    assert.equal((await fixture.http.response(brandGuideRoute, "POST", guideMaterial(fixture.secondLogo, list.latest!.number + 1), fixture.operator)).status, 403);
    const personal = await createDraftRepository(fixture.database.prisma).create(fixture.operator, fixture.personalWorkspace.id, { title: "My personal brand work still works" }); assert.ok(personal.id);
    assert.equal(fixture.networkRequests(), 0);
  });
});
