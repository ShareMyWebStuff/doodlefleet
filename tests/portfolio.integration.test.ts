import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
register(new URL("./helpers/portfolio-runtime-loader.mjs", import.meta.url));
import { createPortfolioService } from "../lib/portfolio/service";
import { setFixturePortfolioService } from "./helpers/portfolio-runtime";
import { createArtworkService } from "../lib/artwork/service";
import type { PortfolioDetail, PortfolioOptions } from "../lib/portfolio/workflow-policy";
import { portfolioRoute } from "./helpers/portfolio-http";
import { portfolioJourneyFixture, executePortfolioJourney, portfolioContent, portfolioDetailRoute, grantPortfolioOperator, portfolioConsent, approvePortfolio, publishPortfolio, publicPortfolioImage, executePortfolioChannelJourney } from "./helpers/portfolio-journey";

test("PP061 reviewed portfolio versions keep public consent, exact rights, channel evidence and private history separate", { timeout: 300_000 }, async (t) => {
  const fixture = await portfolioJourneyFixture(); t.after(() => fixture.close());
  await t.test("ordinary memberships and platform Admin do not grant portfolio preparation, merchant approval or publication", async () => {
    const create = { ...portfolioContent(fixture), requestKey: randomUUID() };
    for (const actor of [fixture.operator, fixture.reviewer, fixture.stranger, fixture.admin, null]) assert.ok([401, 403].includes((await fixture.http.response(portfolioRoute, "POST", create, actor)).status));
    assert.ok([401, 403].includes((await fixture.http.response(portfolioRoute + "/access", "GET", undefined, fixture.operator)).status));
  });
  let journey: Awaited<ReturnType<typeof executePortfolioJourney>>;
  await t.test("an exact approved Kingfisher display publishes once, draft edits retain public wording, and withdrawal denies copied GET/HEAD URLs while enquiries keep working", async () => { journey = await executePortfolioJourney(fixture); });
  await t.test("private history stays available and reconsent creates a new publication rather than reviving an old public image URL", async () => {
    const scope = { exampleId: journey.revised.example.id };
    const original = await fixture.service.get(fixture.owner, fixture.workspace.id, scope.exampleId, { version: 1 });
    await assert.rejects(fixture.database.prisma.portfolioVersion.update({ where: { id: original.version.id }, data: { caption: "Cannot rewrite the already-reviewed caption." } }));
    await assert.rejects(fixture.database.prisma.portfolioDecision.update({ where: { id: original.decisions.find((row) => row.version === 1)!.id }, data: { reason: "Cannot rewrite the original approval evidence." } }));
    let current = await fixture.http.json<PortfolioDetail>(portfolioDetailRoute, "GET", undefined, fixture.owner, scope); assert.equal(current.version.caption, journey.revised.version.caption); assert.ok(current.decisions.some((decision) => decision.version === 1));
    assert.equal((await fixture.http.response(portfolioDetailRoute + "/approval", "POST", { version: current.version.number, fingerprint: current.version.fingerprint, decision: "approved", reason: "An unrelated seller cannot approve merchant marketing.", requestKey: randomUUID() }, fixture.stranger, scope)).status, 403);
    current = await portfolioConsent(fixture, current); current = await approvePortfolio(fixture, current); current = await publishPortfolio(fixture, current); assert.ok(current.published);
    assert.notEqual(current.published.imageUrl, journey.publicExample.imageUrl); assert.equal((await publicPortfolioImage(fixture, journey.publicExample)).status, 404); assert.equal((await publicPortfolioImage(fixture, current.published)).status, 200);
  });
  await t.test("incomplete rights cannot be converted into public consent by an operator or a merchant checkbox", async () => {
    const artwork = createArtworkService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now });
    const bytes = fixture.print.bytes, upload = await artwork.beginUpload(fixture.owner, fixture.workspace.id, { requestKey: randomUUID(), title: "Rights still unconfirmed", filename: "unconfirmed-private-master.png", contentType: "image/png", byteSize: bytes.length }); fixture.store.upload(upload.upload.url, bytes);
    const version = await artwork.completeUpload(fixture.owner, fixture.workspace.id, upload.artworkId, { uploadId: upload.uploadId });
    const response = await fixture.http.response(portfolioRoute, "POST", { ...portfolioContent(fixture), source: { kind: "artwork", id: version.id }, requestKey: randomUUID() });
    assert.equal(response.status, 200); const draft = await response.json() as PortfolioDetail; assert.equal(draft.checks.sourceRightsCurrent, false);
    const consent = await fixture.http.response(portfolioDetailRoute + "/consent", "POST", { version: draft.version.number, fingerprint: draft.version.fingerprint, publicUseConfirmed: true, rightsReference: "An unsupported public-use assertion", consentScope: "Attempting public display before the source rights have been reviewed.", requestKey: randomUUID() }, fixture.owner, { exampleId: draft.example.id }); assert.ok([400, 409].includes(consent.status));
    assert.equal((await fixture.http.response(portfolioDetailRoute + "/publish", "POST", { version: draft.version.number, fingerprint: draft.version.fingerprint, confirmed: true, requestKey: randomUUID() }, fixture.operator, { exampleId: draft.example.id })).status, 409);
  });
  await t.test("a trusted saved Etsy live pilot supports only its service/channel while another channel remains a clearly labelled rehearsal", async () => {
    await executePortfolioChannelJourney(fixture);
  });
  await t.test("an already-open consent form cannot approve a superseding image/copy revision", async () => {
    const created = await fixture.http.json<PortfolioDetail>(portfolioRoute, "POST", { ...portfolioContent(fixture), publicTitle: "Stale review fixture", requestKey: randomUUID() });
    const next = await fixture.http.json<PortfolioDetail>(portfolioDetailRoute, "PATCH", { ...portfolioContent(fixture, "The changed caption needs a fresh exact review."), expectedVersion: created.version.number, requestKey: randomUUID() }, fixture.operator, { exampleId: created.example.id }); assert.equal(next.version.number, 2);
    const old = await fixture.http.response(portfolioDetailRoute + "/consent", "POST", { version: created.version.number, fingerprint: created.version.fingerprint, publicUseConfirmed: true, rightsReference: "Stale fixture consent", consentScope: "The old image and wording were displayed in an already-open form.", requestKey: randomUUID() }, fixture.owner, { exampleId: created.example.id }); assert.equal(old.status, 409);
  });
  await t.test("retry references cannot be borrowed to save or withdraw a different example", async () => {
    const create = () => fixture.http.json<PortfolioDetail>(portfolioRoute, "POST", { ...portfolioContent(fixture), publicTitle: "Exact retry target", requestKey: randomUUID() });
    const first = await create(), second = await create(), saveKey = randomUUID();
    const saveBody = { ...portfolioContent(fixture, "A changed caption for only the first retry target."), expectedVersion: 1, requestKey: saveKey };
    const saved = await fixture.http.json<PortfolioDetail>(portfolioDetailRoute, "PATCH", saveBody, fixture.operator, { exampleId: first.example.id }); assert.equal(saved.version.number, 2);
    assert.equal((await fixture.http.response(portfolioDetailRoute, "PATCH", saveBody, fixture.operator, { exampleId: second.example.id })).status, 409);
    const untouched = await fixture.service.get(fixture.owner, fixture.workspace.id, second.example.id); assert.equal(untouched.version.number, 1); assert.equal(untouched.version.caption, portfolioContent(fixture).caption);
    const withdraw = { reason: "Withdraw only the explicitly named retry target.", requestKey: randomUUID() };
    await fixture.http.json(portfolioDetailRoute + "/withdraw", "POST", withdraw, fixture.owner, { exampleId: first.example.id });
    assert.equal((await fixture.http.response(portfolioDetailRoute + "/withdraw", "POST", withdraw, fixture.owner, { exampleId: second.example.id })).status, 409);
    assert.equal((await fixture.database.prisma.portfolioExample.findUniqueOrThrow({ where: { id: second.example.id } })).withdrawnAt, null);
  });
  await t.test("withdrawal commits even when a private source recheck fails after revocation", async () => {
    let example = await fixture.http.json<PortfolioDetail>(portfolioRoute, "POST", { ...portfolioContent(fixture), publicTitle: "Private recheck outage fixture", requestKey: randomUUID() });
    example = await portfolioConsent(fixture, example); example = await approvePortfolio(fixture, example); example = await publishPortfolio(fixture, example); assert.ok(example.published);
    let failingReads = 0;
    const unavailable = fixture.database.prisma.$extends({ query: { sceneRevision: { async findFirst() { failingReads++; throw new Error("A fixture source recheck is unavailable; no private details are logged."); } } } }) as unknown as typeof fixture.database.prisma;
    setFixturePortfolioService(createPortfolioService({ database: unavailable, storage: fixture.store.storage, now: fixture.now }));
    try { const response = await fixture.http.response(portfolioDetailRoute + "/withdraw", "POST", { reason: "Revoke public consent despite an unavailable private preview check.", requestKey: randomUUID() }, fixture.owner, { exampleId: example.example.id }); assert.equal(response.status, 200); }
    finally { setFixturePortfolioService(fixture.service); }
    assert.ok(failingReads > 0); const record = await fixture.database.prisma.portfolioExample.findUniqueOrThrow({ where: { id: example.example.id } }); assert.equal(record.activePublicationId, null); assert.ok(record.withdrawnAt);
    assert.equal(await fixture.database.prisma.portfolioConsent.count({ where: { exampleId: example.example.id, withdrawnAt: null } }), 0); assert.equal((await publicPortfolioImage(fixture, example.published)).status, 404);
  });
  await t.test("revoked portfolio or workspace authority is checked on a saved private preview and every direct mutation", async () => {
    const grants = await fixture.http.json<Pick<PortfolioOptions, "grants">>(portfolioRoute + "/access", "GET", undefined, fixture.owner), grant = grants.grants.find((item) => item.userId === fixture.operator.id && !item.revokedAt); assert.ok(grant);
    const exampleId = journey.revised.example.id;
    await fixture.http.json(portfolioRoute + "/access/revoke", "POST", { grantId: grant.id, requestKey: randomUUID() }, fixture.owner);
    assert.equal((await fixture.http.response(portfolioDetailRoute, "GET", undefined, fixture.operator, { exampleId })).status, 403);
    assert.equal((await fixture.http.response(portfolioDetailRoute + "/versions/[version]/image", "GET", undefined, fixture.operator, { exampleId, version: "1" })).status, 403);
    assert.equal((await fixture.http.response(portfolioDetailRoute, "PATCH", { ...portfolioContent(fixture), expectedVersion: 2, requestKey: randomUUID() }, fixture.operator, { exampleId })).status, 403);
    await grantPortfolioOperator(fixture); await fixture.invitations.revoke(fixture.owner, fixture.workspace.id, fixture.operator.id);
    assert.equal((await fixture.http.response(portfolioDetailRoute, "GET", undefined, fixture.operator, { exampleId })).status, 403);
    assert.equal((await fixture.http.response(portfolioDetailRoute + "/approval", "POST", { version: 2, fingerprint: journey.revised.version.fingerprint, decision: "approved", reason: "A revoked actor cannot decide.", requestKey: randomUUID() }, fixture.operator, { exampleId })).status, 403);
    assert.equal((await fixture.database.prisma.workspace.findUniqueOrThrow({ where: { id: fixture.personalWorkspace.id } })).ownerId, fixture.operator.id); assert.equal(fixture.networkRequests(), 0);
  });
});
