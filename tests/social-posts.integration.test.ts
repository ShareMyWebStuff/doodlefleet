import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { createSocialPublicationWorker, SocialPublicationWorkerCrash } from "../lib/social-posts/worker";
import { createTaskRepository } from "../lib/workspaces/tasks";
import { createHomeRepository } from "../lib/workspaces/home";
import { createDraftRepository } from "../lib/workspaces/drafts";
import type { SocialPublicationDetail } from "../lib/social-posts/policy";
import { calendarEntryUpdate } from "./helpers/content-calendar-journey";
import { publicationRoute, socialAccessRoute } from "./helpers/social-post-http";
import { createReadySocialEntry, createSocialPostFixture, executeSocialPostJourney, manualConfirmation, prepareSocialPost } from "./helpers/social-post-journey";

register(new URL("./helpers/social-post-runtime-loader.mjs", import.meta.url));

test("PP052 organic publication preserves exact approved packs, one outbound intent, private response work and post-specific measurements", { timeout: 300_000 }, async (t) => {
  const fixture = await createSocialPostFixture(); t.after(() => fixture.close());
  let journey!: Awaited<ReturnType<typeof executeSocialPostJourney>>;
  await t.test("manual posting and lost-response recovery retain one published post, one assigned comment task and separate zero/unavailable clicks", async () => {
    journey = await executeSocialPostJourney(fixture);
    const pin = await fixture.state(fixture.pin.entry.id), instagram = await fixture.state(fixture.instagram.entry.id);
    assert.equal(pin.attempt?.status, "published"); assert.equal(instagram.attempt?.status, "published");
    assert.equal(pin.clicks.value, 0); assert.equal(instagram.clicks.value, null);
    const records = await fixture.database.prisma.socialPublicationAttempt.findMany({ where: { workspaceId: fixture.workspace.id } });
    assert.equal(records.length, 2); assert.equal(records.filter((record) => record.entryId === fixture.pin.entry.id).length, 1);
    assert.equal(await fixture.database.prisma.socialPostComment.count({ where: { attemptId: pin.attempt!.id, taskId: { not: null } } }), 1);
    const task = await createTaskRepository(fixture.database.prisma, { now: fixture.now }).get(fixture.operator, fixture.workspace.id, journey.responseTask.id);
    assert.equal(task.kind, "social_comment"); assert.equal(task.socialPost?.commentId, journey.comment.id); assert.ok(task.socialPost?.href.endsWith("#comment-" + journey.comment.id));
  });
  if (!journey) return;
  await t.test("ordinary Operator membership cannot publish another account, while paid adverts and product-feed entries remain excluded", async () => {
    for (const kind of ["paid_advert", "shopping_feed"] as const) {
      const entry = await createReadySocialEntry(fixture, { title: "Excluded " + kind, kind });
      const response = await fixture.http.response(publicationRoute + "/prepare", "POST", fixture.prepareBody(entry), fixture.owner, { entryId: entry.entry.id }); assert.ok([400, 409].includes(response.status));
      assert.equal(await fixture.database.prisma.socialPublicationAttempt.count({ where: { entryId: entry.entry.id } }), 0);
    }
    const ungranted = await createReadySocialEntry(fixture, { title: "Another social account needs explicit authority", account: "Another Pinterest account" });
    assert.equal((await fixture.http.response(publicationRoute + "/prepare", "POST", fixture.prepareBody(ungranted), fixture.operator, { entryId: ungranted.entry.id })).status, 403);
  });
  await t.test("manual confirmation binds the intended social account and actual public URL, and a downloaded pack cannot switch to an automatic create", async () => {
    fixture.tick(37_456);
    const entry = await createReadySocialEntry(fixture, { title: "Manual account and route verification" }), params = { entryId: entry.entry.id };
    const prepared = await prepareSocialPost(fixture, entry);
    assert.equal((await fixture.http.response(publicationRoute + "/prepare", "POST", fixture.prepareBody(entry, "integration"), fixture.operator, params)).status, 409);
    assert.equal((await fixture.http.response(publicationRoute + "/confirm", "POST", manualConfirmation(fixture, entry, { account: "Different account" }), fixture.operator, params)).status, 400);
    assert.equal((await fixture.http.response(publicationRoute + "/confirm", "POST", manualConfirmation(fixture, entry, { publicPostUrl: entry.revision.destination!.url }), fixture.operator, params)).status, 400);
    assert.equal((await fixture.http.response(publicationRoute + "/confirm", "POST", manualConfirmation(fixture, entry, { publishedAt: "2030-01-01T00:00:00.000Z" }), fixture.operator, params)).status, 400);
    assert.equal((await fixture.http.response(publicationRoute + "/confirm", "POST", manualConfirmation(fixture, entry, { publishedAt: new Date(fixture.now().getTime() - 120_000).toISOString() }), fixture.operator, params)).status, 400);
    assert.equal((await fixture.state(entry.entry.id)).attempt?.status, "awaiting_confirmation"); assert.equal((await fixture.state(entry.entry.id)).attempt?.id, prepared.attempt?.id);
    const roundedToMinute = new Date(Math.floor(fixture.now().getTime() / 60_000) * 60_000).toISOString(), confirmation = manualConfirmation(fixture, entry, { publishedAt: roundedToMinute });
    assert.ok(new Date(roundedToMinute).getTime() < fixture.now().getTime());
    for (let click = 0; click < 2; click++) {
      const confirmed = await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/confirm", "POST", confirmation, fixture.operator, params);
      assert.equal(confirmed.attempt?.status, "published"); assert.equal(confirmed.attempt.publishedAt, roundedToMinute); assert.equal(confirmed.attempt.id, prepared.attempt?.id);
    }
    assert.equal(await fixture.database.prisma.socialPostEvent.count({ where: { attemptId: prepared.attempt!.id, action: "manual_confirmed", requestKey: confirmation.requestKey } }), 1);
  });
  await t.test("an unknown provider outcome is checked without another create and can be reconciled to the existing post on its intended account", async () => {
    const entry = await createReadySocialEntry(fixture, { title: "Uncertain accepted Pin" }), params = { entryId: entry.entry.id };
    await prepareSocialPost(fixture, entry, "integration"); const before = fixture.provider.createCalls();
    fixture.provider.failNext("lost_response"); await fixture.worker.runOnce(); let state = await fixture.state(entry.entry.id); assert.equal(state.attempt?.status, "needs_reconciliation");
    fixture.provider.setUnknownLookup(true);
    await fixture.http.json(publicationRoute + "/retry", "POST", { requestKey: randomUUID() }, fixture.operator, params); await fixture.worker.runOnce();
    state = await fixture.state(entry.entry.id); assert.equal(state.attempt?.status, "needs_reconciliation"); assert.equal(fixture.provider.createCalls(), before + 1);
    const receipt = fixture.provider.posts.get(state.attempt!.reference); assert.ok(receipt);
    state = await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/reconcile", "POST", { action: "record_existing", publicPostUrl: receipt.url, publishedAt: receipt.publishedAt, providerPostId: receipt.id, accountConfirmed: true, account: entry.revision.content.account, reason: "Operator inspected the intended account and verified this existing post against the saved reference and exact approved creative.", requestKey: randomUUID() }, fixture.operator, params);
    assert.equal(state.attempt?.status, "published"); assert.equal(state.attempt.providerPostId, receipt.id); assert.equal(fixture.provider.createCalls(), before + 1); fixture.provider.setUnknownLookup(false);
  });
  await t.test("a proven provider rejection can retry the same intent while two workers cannot create the post twice", async () => {
    const entry = await createReadySocialEntry(fixture, { title: "Safe rejected post retry" }), params = { entryId: entry.entry.id }, prepared = await prepareSocialPost(fixture, entry, "integration");
    const before = fixture.provider.createCalls(); fixture.provider.failNext("rejected"); await fixture.worker.runOnce(); let state = await fixture.state(entry.entry.id);
    assert.equal(state.attempt?.status, "failed"); assert.equal(state.attempt.failureCode, "provider_rejected"); assert.ok(!fixture.provider.posts.has(state.attempt.reference));
    await fixture.http.json(publicationRoute + "/retry", "POST", { requestKey: randomUUID() }, fixture.operator, params);
    const second = createSocialPublicationWorker({ database: fixture.database.prisma, storage: fixture.store.storage, providers: [fixture.provider.provider], now: fixture.now, leaseMs: 10_000, retryDelayMs: 0 });
    await Promise.all([fixture.worker.runOnce(), second.runOnce()]); state = await fixture.state(entry.entry.id);
    assert.equal(state.attempt?.id, prepared.attempt?.id); assert.equal(state.attempt?.status, "published"); assert.equal(fixture.provider.createCalls(), before + 2); assert.ok(fixture.provider.posts.has(state.attempt!.reference));
  });
  await t.test("a rejected create retains its known-not-created outcome through a failed account check and later retries safely", async () => {
    const entry = await createReadySocialEntry(fixture, { title: "Rejected create then account check failure" }), params = { entryId: entry.entry.id }, prepared = await prepareSocialPost(fixture, entry, "integration"), before = fixture.provider.createCalls();
    fixture.provider.failNext("rejected"); await fixture.worker.runOnce();
    let state = await fixture.state(entry.entry.id); assert.equal(state.attempt?.failureCode, "provider_rejected"); assert.equal(fixture.provider.createCalls(), before + 1);
    await fixture.http.json(publicationRoute + "/retry", "POST", { requestKey: randomUUID() }, fixture.operator, params);
    fixture.provider.setAuthorised(false);
    try { await fixture.worker.runOnce(); } finally { fixture.provider.setAuthorised(true); }
    state = await fixture.state(entry.entry.id);
    assert.equal(state.attempt?.status, "paused"); assert.equal(state.attempt.failureCode, "provider_rejected"); assert.ok(state.attempt.nextAction?.includes("earlier provider request was confirmed not created"));
    assert.equal(fixture.provider.createCalls(), before + 1); assert.ok(!fixture.provider.posts.has(state.attempt.reference));
    await fixture.http.json(publicationRoute + "/retry", "POST", { requestKey: randomUUID() }, fixture.operator, params); await fixture.worker.runOnce();
    state = await fixture.state(entry.entry.id); assert.equal(state.attempt?.id, prepared.attempt?.id); assert.equal(state.attempt?.status, "published"); assert.equal(fixture.provider.createCalls(), before + 2); assert.equal(state.attempt.failureCode, null);
  });
  await t.test("exhausted preflight claims preserve a rejected create's safe retry evidence until a new create begins", async () => {
    const entry = await createReadySocialEntry(fixture, { title: "Rejected create then abandoned preflight" }), params = { entryId: entry.entry.id }, prepared = await prepareSocialPost(fixture, entry, "integration"), before = fixture.provider.createCalls();
    fixture.provider.failNext("rejected"); await fixture.worker.runOnce();
    assert.equal((await fixture.state(entry.entry.id)).attempt?.failureCode, "provider_rejected");
    await fixture.http.json(publicationRoute + "/retry", "POST", { requestKey: randomUUID() }, fixture.operator, params);
    const bounded = createSocialPublicationWorker({ database: fixture.database.prisma, storage: fixture.store.storage, providers: [fixture.provider.provider], now: fixture.now, leaseMs: 10_000, retryDelayMs: 0, maxAttempts: 1 });
    const abandoned = await bounded.claim(); assert.equal(abandoned?.id, prepared.attempt?.id); assert.equal(abandoned?.reconcile, false);
    fixture.tick(10_001); assert.equal(await bounded.claim(), null);
    let state = await fixture.state(entry.entry.id); assert.equal(state.attempt?.status, "failed"); assert.equal(state.attempt.failureCode, "provider_rejected"); assert.equal(state.attempt.attempts, 1); assert.equal(fixture.provider.createCalls(), before + 1); assert.ok(!fixture.provider.posts.has(state.attempt.reference));
    await fixture.http.json(publicationRoute + "/retry", "POST", { requestKey: randomUUID() }, fixture.operator, params); await bounded.runOnce();
    state = await fixture.state(entry.entry.id); assert.equal(state.attempt?.id, prepared.attempt?.id); assert.equal(state.attempt?.status, "published"); assert.equal(fixture.provider.createCalls(), before + 2); assert.equal(state.attempt.failureCode, null);
  });
  await t.test("a worker restart after provider acceptance finds the original reference instead of creating a second post", async () => {
    const entry = await createReadySocialEntry(fixture, { title: "Restart after provider acceptance" }); await prepareSocialPost(fixture, entry, "integration"); const before = fixture.provider.createCalls();
    const crashing = createSocialPublicationWorker({ database: fixture.database.prisma, storage: fixture.store.storage, providers: [fixture.provider.provider], now: fixture.now, leaseMs: 10_000, hooks: { afterProviderAccepted: async () => { throw new SocialPublicationWorkerCrash(); } } });
    await assert.rejects(crashing.runOnce(), SocialPublicationWorkerCrash);
    let state = await fixture.state(entry.entry.id); assert.equal(state.attempt?.status, "running"); assert.ok(fixture.provider.posts.has(state.attempt.reference));
    const early = await fixture.worker.runOnce(); assert.equal(early.claimed, 0);
    fixture.tick(10_001); await fixture.worker.runOnce(); state = await fixture.state(entry.entry.id);
    assert.equal(state.attempt?.status, "published"); assert.equal(fixture.provider.createCalls(), before + 1);
  });
  await t.test("queued posts recheck the exact revision and actual offer validity immediately before creating anything", async () => {
    let changed = await createReadySocialEntry(fixture, { title: "Open form changed after queueing" }); await prepareSocialPost(fixture, changed, "integration"); const before = fixture.provider.createCalls();
    changed = await fixture.calendarService.saveEntry(fixture.operator, fixture.workspace.id, changed.entry.id, calendarEntryUpdate(changed, { copy: "A newer caption requiring a fresh merchant decision." }));
    await fixture.worker.runOnce(); const stale = await fixture.state(changed.entry.id); assert.equal(stale.attempt?.status, "paused"); assert.equal(fixture.provider.createCalls(), before);
    const offer = { title: "Fixture timed offer", reference: "Merchant-approved fixture offer window", validFrom: "2026-12-04T12:00:00.000Z", validUntil: "2026-12-04T12:45:00.000Z" };
    const manual = await createReadySocialEntry(fixture, { title: "Manual late offer", localTime: "12:30", offer }), automatic = await createReadySocialEntry(fixture, { title: "Integrated late offer", localTime: "12:30", offer });
    await prepareSocialPost(fixture, manual); await prepareSocialPost(fixture, automatic, "integration"); fixture.setTime("2026-12-04T12:47:00.000Z");
    assert.ok([400, 409].includes((await fixture.http.response(publicationRoute + "/confirm", "POST", manualConfirmation(fixture, manual), fixture.operator, { entryId: manual.entry.id })).status));
    await fixture.worker.runOnce(); assert.equal((await fixture.state(automatic.entry.id)).attempt?.status, "paused"); assert.equal(fixture.provider.createCalls(), before);
    const late = await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/reconcile", "POST", { action: "record_existing", publicPostUrl: "https://www.pinterest.com/pin/800000099/", publishedAt: fixture.now().toISOString(), accountConfirmed: true, account: manual.revision.content.account, reason: "Operator verified an already-existing manually posted Pin outside the offer window; retain the fact and raise correction work without posting again.", requestKey: randomUUID() }, fixture.operator, { entryId: manual.entry.id });
    assert.equal(late.attempt?.status, "published"); assert.equal(late.attempt.failureCode, "outside_approved_offer"); assert.ok(late.attempt.nextAction); assert.equal(fixture.provider.createCalls(), before);
  });
  await t.test("published evidence survives a later calendar edit without permitting a second publication", async () => {
    await fixture.calendarService.saveEntry(fixture.operator, fixture.workspace.id, fixture.pin.entry.id, calendarEntryUpdate(fixture.pin, { copy: "Revised future Pin wording; the earlier publication remains historical evidence." }));
    const state = await fixture.state(fixture.pin.entry.id); assert.equal(state.attempt?.status, "published"); assert.equal(state.attempt.publicPostUrl, journey.pin.attempt!.publicPostUrl); assert.equal(state.attempt.revision, fixture.pin.revision.number);
    const current = await fixture.calendarService.getEntry(fixture.operator, fixture.workspace.id, fixture.pin.entry.id);
    assert.equal((await fixture.http.response(publicationRoute + "/prepare", "POST", fixture.prepareBody(current), fixture.operator, { entryId: current.entry.id })).status, 409);
    assert.equal((await fixture.http.response(publicationRoute + "/pack", "GET", undefined, fixture.operator, { entryId: current.entry.id })).status, 200);
  });
  await t.test("another workspace, a platform Admin and an unassigned Reviewer cannot publish, download private packs or assign a post comment", async () => {
    const params = { entryId: fixture.pin.entry.id };
    for (const actor of [fixture.stranger, fixture.admin, fixture.reviewer, null]) {
      assert.ok([401, 403, 404].includes((await fixture.http.response(publicationRoute + "/prepare", "POST", fixture.prepareBody(fixture.pin), actor, params)).status));
      assert.ok([401, 403, 404].includes((await fixture.http.response(publicationRoute + "/pack", "GET", undefined, actor, params)).status));
      assert.ok([401, 403, 404].includes((await fixture.http.response(publicationRoute + "/comments/[commentId]/task", "POST", { assigneeId: fixture.operator.id, requestKey: randomUUID() }, actor, { ...params, commentId: journey.comment.id })).status));
    }
    const serialized = JSON.stringify(await fixture.state(fixture.pin.entry.id)); for (const marker of ["objectKey", "content-calendar-creatives/", "X-Amz-Signature", "fixture-secret-key"]) assert.ok(!serialized.includes(marker));
    const eventData = JSON.stringify(await fixture.database.prisma.socialPostEvent.findMany({ where: { workspaceId: fixture.workspace.id } })); assert.ok(!eventData.includes("Does this come framed?")); assert.ok(!eventData.includes(fixture.pin.revision.content.copy));
  });
  await t.test("revoking account authority denies an open response form, pack and queued worker while personal work remains available", async () => {
    const taskRepo = createTaskRepository(fixture.database.prisma, { now: fixture.now }), task = await taskRepo.get(fixture.operator, fixture.workspace.id, journey.responseTask.id);
    assert.ok((await taskRepo.list(fixture.operator, fixture.workspace.id)).tasks.some((item) => item.id === task.id));
    assert.ok((await createHomeRepository(fixture.database.prisma, { now: fixture.now }).get(fixture.operator, fixture.workspace.id)).attention.some((item) => item.kind === "task" && item.id === task.id));
    const queued = await createReadySocialEntry(fixture, { title: "Grant revoked before worker pickup" }); await prepareSocialPost(fixture, queued, "integration"); const before = fixture.provider.createCalls();
    const grants = await fixture.service.access(fixture.owner, fixture.workspace.id), grant = grants.grants.find((item) => item.userId === fixture.operator.id && item.channel === "pinterest" && item.account === fixture.pin.revision.content.account); assert.ok(grant);
    await fixture.http.json(socialAccessRoute + "/revoke", "POST", { grantId: grant.id, requestKey: randomUUID() });
    assert.equal((await fixture.http.response(publicationRoute + "/pack", "GET", undefined, fixture.operator, { entryId: fixture.pin.entry.id })).status, 403);
    assert.equal((await fixture.http.response("workspaces/[workspaceId]/tasks/[id]", "GET", undefined, fixture.operator, { id: task.id })).status, 403);
    assert.equal((await fixture.http.response("workspaces/[workspaceId]/tasks/[id]/complete", "POST", { version: task.version, evidence: "A stale open response form must not save after account authority is revoked." }, fixture.operator, { id: task.id })).status, 403);
    assert.equal((await fixture.database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: task.id } })).status, "open");
    assert.ok(!(await taskRepo.list(fixture.operator, fixture.workspace.id)).tasks.some((item) => item.id === task.id));
    assert.ok(!(await createHomeRepository(fixture.database.prisma, { now: fixture.now }).get(fixture.operator, fixture.workspace.id)).attention.some((item) => item.id === task.id));
    await fixture.worker.runOnce(); assert.equal((await fixture.service.get(fixture.owner, fixture.workspace.id, queued.entry.id)).attempt?.status, "paused"); assert.equal(fixture.provider.createCalls(), before);
    const personal = await createDraftRepository(fixture.database.prisma).create(fixture.operator, fixture.personalWorkspace.id, { title: "My own workspace still works" }); assert.ok(personal.id);
    assert.equal((await fixture.state(fixture.instagram.entry.id)).attempt?.status, "published");
    fixture.assertNoMarketingProviderCalls();
  });
});
