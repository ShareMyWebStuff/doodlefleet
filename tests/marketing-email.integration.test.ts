import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import type { EmailAudienceDetail, EmailCampaignDetail } from "../lib/marketing-email/policy";
import { createMarketingEmailWorker, MarketingEmailWorkerCrash } from "../lib/marketing-email/worker";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createInvitationService } from "../lib/workspaces/invitations";
import { createGovernanceRetention } from "../lib/governance/retention";
import { createMarketingEmailFixture, drainMarketingEmailWorker, executeMarketingEmailJourney, queueMarketingEmail, replayMarketingFixtureReceipt } from "./helpers/marketing-email-journey";
import { marketingEmailAddresses } from "./helpers/marketing-email-fixtures";
import { emailAudienceDetailRoute, emailAudienceRoute, emailCampaignDetailRoute, emailCampaignRoute, publicEmailAudienceRoute } from "./helpers/marketing-email-http";

register(new URL("./helpers/marketing-email-runtime-loader.mjs", import.meta.url));
test("PP054 consented merchant audiences retain exact approvals, current suppression, private delivery evidence and transactional independence", { timeout: 360_000 }, async (t) => {
  const fixture = await createMarketingEmailFixture(); t.after(() => fixture.close());
  let journey!: Awaited<ReturnType<typeof executeMarketingEmailJourney>>;
  await t.test("three fixture people yield one eligible reader, withdrawal before worker sends nothing and a later explicit approved send remains unique", async () => { journey = await executeMarketingEmailJourney(fixture); });
  if (!journey) return;
  await t.test("public signup and token inspection require explicit current wording and an actual confirmation action", async () => {
    const params = { audienceId: fixture.audience!.audience.id }, before = fixture.confirmations.length;
    for (const changes of [{ confirmed: false }, { purposes: [] }, { wordingVersion: fixture.audience!.audience.wordingVersion + 1 }]) assert.ok([400, 409].includes((await fixture.http.response(publicEmailAudienceRoute + "/subscribe", "POST", { email: "unconfirmed-reader@example.test", purposes: ["collection_news"], wordingVersion: fixture.audience!.audience.wordingVersion, confirmed: true, ...changes }, null, params)).status));
    assert.equal(fixture.confirmations.length, before);
    assert.equal((await fixture.http.response("email/confirm", "POST", { token: journey.renewed.confirmation, confirmed: false }, null)).status, 400);
    assert.equal((await fixture.http.response("email/unsubscribe", "POST", { token: journey.renewed.unsubscribe[0], confirmed: false }, null)).status, 400);
    const publicData = await fixture.http.json(publicEmailAudienceRoute, "GET", undefined, null, params); assert.ok(!JSON.stringify(publicData).includes(marketingEmailAddresses.reader));
  });
  await t.test("an Operator cannot decide a campaign and a stale owner review cannot approve revised copy", async () => {
    const draft = await fixture.createCampaign({ title: "Exact copy and audience decision authority" }), params = { campaignId: draft.campaign.id };
    const requested = await fixture.http.json<EmailCampaignDetail>(emailCampaignDetailRoute + "/request-approval", "POST", { revision: draft.revision.number, fingerprint: draft.revision.fingerprint, approverId: fixture.owner.id, dueDate: "2026-12-10", changeSummary: "Review this exact consented audience and copy.", requestKey: randomUUID() }, fixture.operator, params), approval = requested.revision.approval; assert.ok(approval);
    const decision = { titleVersion: approval.titleVersion, decision: "approved", reason: "Only the authorised merchant reviewer may approve this exact version." };
    assert.equal((await fixture.http.response("workspaces/[workspaceId]/approvals/[id]/decision", "POST", decision, fixture.operator, { id: approval.id })).status, 403);
    await fixture.http.json<EmailCampaignDetail>(emailCampaignDetailRoute, "PUT", { expectedRevision: requested.revision.number, title: requested.campaign.title, audienceId: requested.revision.content.audienceId, purpose: "feedback_request", subject: requested.revision.content.subject, body: "Revised feedback-request wording needs its own purpose-specific review.", requestKey: randomUUID() }, fixture.operator, params);
    assert.equal((await fixture.http.response("workspaces/[workspaceId]/approvals/[id]/decision", "POST", decision, fixture.owner, { id: approval.id })).status, 409);
  });
  await t.test("withdrawal after intent persistence is rechecked immediately before handoff", async () => {
    const approved = await fixture.approve(await fixture.createCampaign({ title: "Withdrawal at the final handoff fence" })), queued = await queueMarketingEmail(fixture, approved), before = fixture.provider.sendCalls();
    const worker = createMarketingEmailWorker({ database: fixture.database.prisma, crypto: fixture.crypto, baseURL: fixture.baseURL, providers: [fixture.provider.provider], now: fixture.now, leaseMs: 10_000, retryDelayMs: 0, hooks: { beforeHandoff: async () => { await fixture.withdraw(journey.renewed.unsubscribe[0]); } } });
    await worker.runOnce(); const state = await fixture.campaign(approved.campaign.id), job = state.jobs.find((item) => item.id === queued.job.id)!; assert.equal(job.skipped, 1); assert.equal(fixture.provider.sendCalls(), before);
    fixture.tick(3_600_001); const renewed = await fixture.subscribe(marketingEmailAddresses.reader); await fixture.confirm(renewed.confirmation); journey.renewed = renewed;
  });
  await t.test("a provider-confirmed rejection retries the same recipient intent and never duplicates an accepted message", async () => {
    const approved = await fixture.approve(await fixture.createCampaign({ title: "Retry a known rejected announcement" })), queued = await queueMarketingEmail(fixture, approved), before = fixture.provider.sendCalls();
    fixture.provider.failNext("rejected"); await drainMarketingEmailWorker(fixture); let state = await fixture.campaign(approved.campaign.id), job = state.jobs.find((item) => item.id === queued.job.id)!; assert.equal(job.failed, 1); assert.equal(job.sent, 0);
    await fixture.http.json<EmailCampaignDetail>(emailCampaignDetailRoute + "/retry", "POST", { jobId: job.id, requestKey: randomUUID() }, fixture.owner, { campaignId: approved.campaign.id }); await drainMarketingEmailWorker(fixture);
    state = await fixture.campaign(approved.campaign.id); job = state.jobs.find((item) => item.id === queued.job.id)!; assert.equal(job.sent, 1); assert.equal(fixture.provider.sendCalls(), before + 2);
  });
  await t.test("an accepted message with a lost response is recovered by its stable reference without another send", async () => {
    const approved = await fixture.approve(await fixture.createCampaign({ title: "Recover a lost provider response" })), queued = await queueMarketingEmail(fixture, approved), before = fixture.provider.sendCalls();
    fixture.provider.failNext("lost_response"); await fixture.worker.runOnce(); let state = await fixture.campaign(approved.campaign.id), job = state.jobs.find((item) => item.id === queued.job.id)!; assert.ok(["queued", "needs_reconciliation"].includes(job.deliveries[0].status));
    await drainMarketingEmailWorker(fixture);
    state = await fixture.campaign(approved.campaign.id); job = state.jobs.find((item) => item.id === queued.job.id)!; assert.equal(job.sent, 1); assert.equal(fixture.provider.sendCalls(), before + 1); assert.ok(fixture.provider.lookupCalls());
  });
  await t.test("a worker restart after provider acceptance recovers the same recipient message rather than creating a second one", async () => {
    const approved = await fixture.approve(await fixture.createCampaign({ title: "Restart after the provider accepted the exact message" })), queued = await queueMarketingEmail(fixture, approved), before = fixture.provider.sendCalls();
    const crashing = createMarketingEmailWorker({ database: fixture.database.prisma, crypto: fixture.crypto, baseURL: fixture.baseURL, providers: [fixture.provider.provider], now: fixture.now, leaseMs: 10_000, retryDelayMs: 0, providerTimeoutMs: 1000, hooks: { afterProviderAccepted: async () => { throw new MarketingEmailWorkerCrash(); } } });
    await assert.rejects(crashing.runOnce(), MarketingEmailWorkerCrash); assert.equal((await fixture.campaign(approved.campaign.id)).jobs.find((item) => item.id === queued.job.id)!.deliveries[0].status, "running"); assert.equal((await fixture.worker.runOnce()).claimed, 0);
    fixture.tick(10_001); await drainMarketingEmailWorker(fixture); assert.equal((await fixture.campaign(approved.campaign.id)).jobs.find((item) => item.id === queued.job.id)!.sent, 1); assert.equal(fixture.provider.sendCalls(), before + 1);
  });
  await t.test("withdrawal during an unknown outcome permits only reconciliation, never a new recipient handoff", async () => {
    const approved = await fixture.approve(await fixture.createCampaign({ title: "Unknown outcome followed by withdrawal" })), queued = await queueMarketingEmail(fixture, approved), before = fixture.provider.sendCalls();
    fixture.provider.failNext("lost_response"); await fixture.worker.runOnce(); await fixture.withdraw(journey.renewed.unsubscribe[0]); fixture.provider.setUnknownLookup(true);
    try { await fixture.http.json<EmailCampaignDetail>(emailCampaignDetailRoute + "/retry", "POST", { jobId: queued.job.id, requestKey: randomUUID() }, fixture.owner, { campaignId: approved.campaign.id }); await drainMarketingEmailWorker(fixture); } finally { fixture.provider.setUnknownLookup(false); }
    let state = await fixture.campaign(approved.campaign.id); assert.equal(state.jobs.find((item) => item.id === queued.job.id)!.deliveries[0].status, "needs_reconciliation"); assert.equal(fixture.provider.sendCalls(), before + 1);
    await fixture.http.json<EmailCampaignDetail>(emailCampaignDetailRoute + "/retry", "POST", { jobId: queued.job.id, requestKey: randomUUID() }, fixture.owner, { campaignId: approved.campaign.id }); await drainMarketingEmailWorker(fixture);
    state = await fixture.campaign(approved.campaign.id); assert.equal(state.jobs.find((item) => item.id === queued.job.id)!.deliveries[0].status, "needs_reconciliation"); assert.equal(fixture.provider.sendCalls(), before + 1);
    fixture.tick(3_600_001); const renewed = await fixture.subscribe(marketingEmailAddresses.reader); await fixture.confirm(renewed.confirmation); journey.renewed = renewed;
  });
  await t.test("feedback permission remains independent and an expired pending request cannot subscribe its address", async () => {
    const feedback = await fixture.subscribe(marketingEmailAddresses.reader, ["feedback_request"]); await fixture.confirm(feedback.confirmation);
    let state = await fixture.state(); assert.equal(state.counts.collectionNews, 1); assert.equal(state.counts.feedbackRequests, 1);
    await fixture.withdraw(feedback.unsubscribe[0]); state = await fixture.state(); assert.equal(state.counts.collectionNews, 1); assert.equal(state.counts.feedbackRequests, 0);
    const expired = await fixture.subscribe("expired-pending-reader@example.test"); fixture.tick(24 * 3_600_000 + 1);
    assert.equal((await fixture.http.response("email/confirm", "POST", { token: expired.confirmation, confirmed: true }, null)).status, 409); assert.equal((await fixture.state()).counts.collectionNews, 1);
    assert.equal((await fixture.purchased.proofService.publicGet(fixture.sharedProof.token, fixture.purchased.lineId, fixture.proofVersion.id)).status, "awaiting_buyer");
  });
  await t.test("a purpose-specific send grant is required for an Operator and revocation blocks its queued send", async () => {
    const approved = await fixture.approve(await fixture.createCampaign({ title: "Current operator grant before send" })), params = { campaignId: approved.campaign.id }, body = fixture.queueBody(approved), before = fixture.provider.sendCalls();
    assert.equal((await fixture.http.response(emailCampaignDetailRoute + "/queue", "POST", body, fixture.operator, params)).status, 403);
    await fixture.http.json<EmailAudienceDetail>(emailAudienceDetailRoute + "/grants", "POST", { userId: fixture.operator.id, purpose: "collection_news", expiresAt: "2031-01-01T00:00:00.000Z", requestKey: randomUUID() }, fixture.owner, { audienceId: fixture.audience!.audience.id });
    const queued = await fixture.http.json<EmailCampaignDetail>(emailCampaignDetailRoute + "/queue", "POST", body, fixture.operator, params), job = queued.jobs.find((item) => item.revision === approved.revision.number)!;
    const grant = (await fixture.state()).grants.find((item) => item.userId === fixture.operator.id && item.purpose === "collection_news" && !item.revokedAt); assert.ok(grant);
    await fixture.http.json<EmailAudienceDetail>(emailAudienceDetailRoute + "/grants/revoke", "POST", { grantId: grant.id, requestKey: randomUUID() }, fixture.owner, { audienceId: fixture.audience!.audience.id }); await drainMarketingEmailWorker(fixture);
    const state = await fixture.campaign(approved.campaign.id); assert.equal(state.jobs.find((item) => item.id === job.id)!.sent, 0); assert.equal(fixture.provider.sendCalls(), before);
    assert.equal((await fixture.http.response(emailCampaignDetailRoute + "/retry", "POST", { jobId: job.id, requestKey: randomUUID() }, fixture.operator, params)).status, 403);
    await fixture.http.json<EmailAudienceDetail>(emailAudienceDetailRoute + "/grants", "POST", { userId: fixture.operator.id, purpose: "collection_news", expiresAt: new Date(fixture.now().getTime() + 60_000).toISOString(), requestKey: randomUUID() }, fixture.owner, { audienceId: fixture.audience!.audience.id });
    const expiring = await fixture.approve(await fixture.createCampaign({ title: "Expired grant before the queued handoff" })), expiringParams = { campaignId: expiring.campaign.id }, expiringQueued = await fixture.http.json<EmailCampaignDetail>(emailCampaignDetailRoute + "/queue", "POST", fixture.queueBody(expiring), fixture.operator, expiringParams);
    fixture.tick(60_001); await drainMarketingEmailWorker(fixture); assert.equal((await fixture.campaign(expiring.campaign.id)).jobs.find((item) => item.id === expiringQueued.jobs[0].id)!.sent, 0); assert.equal(fixture.provider.sendCalls(), before);
  });
  await t.test("a different workspace and platform Admin cannot read the private audience or use its segment in a direct request", async () => {
    const audienceParams = { audienceId: fixture.audience!.audience.id }, campaignParams = { campaignId: journey.sent.campaign.id };
    for (const actor of [fixture.stranger, fixture.admin, fixture.intake, null]) {
      assert.ok([401, 403, 404].includes((await fixture.http.response(emailAudienceDetailRoute, "GET", undefined, actor, audienceParams)).status));
      assert.ok([401, 403, 404].includes((await fixture.http.response(emailCampaignDetailRoute, "GET", undefined, actor, campaignParams)).status));
      assert.ok([401, 403, 404].includes((await fixture.http.response(emailCampaignDetailRoute + "/queue", "POST", fixture.queueBody(journey.changed), actor, campaignParams)).status));
    }
    assert.ok([403, 404].includes((await fixture.http.response(emailAudienceDetailRoute, "GET", undefined, fixture.stranger, { ...audienceParams, workspaceId: fixture.foreign.workspaceId })).status));
    assert.equal((await fixture.http.response(emailAudienceRoute, "POST", { name: "An operator cannot invent audience authority", merchantName: "CosyHousePrints", senderName: "CosyHousePrints", requestKey: randomUUID() }, fixture.operator)).status, 403);
    assert.ok([403, 404].includes((await fixture.http.response(emailCampaignRoute, "POST", { audienceId: fixture.audience!.audience.id, title: "Cross-workspace segment", purpose: "collection_news", subject: "Denied", body: "Denied", requestKey: randomUUID() }, fixture.stranger, { workspaceId: fixture.foreign.workspaceId })).status));
  });
  await t.test("provider failures and audit entries omit addresses, private buyer text, tokens and credentials", async () => {
    const approved = await fixture.approve(await fixture.createCampaign({ title: "Safe failure evidence" })); await queueMarketingEmail(fixture, approved); const captured: string[] = [], originals = { log: console.log, info: console.info, warn: console.warn, error: console.error };
    for (const key of Object.keys(originals) as (keyof typeof originals)[]) console[key] = (...values: unknown[]) => { captured.push(values.map((value) => String(value)).join(" ")); };
    try { fixture.provider.failNext("unknown_exception"); await drainMarketingEmailWorker(fixture); } finally { for (const key of Object.keys(originals) as (keyof typeof originals)[]) console[key] = originals[key]; }
    const audit = JSON.stringify(await fixture.database.prisma.marketingEmailEvent.findMany({ where: { workspaceId: fixture.workspaceId } }));
    for (const marker of [marketingEmailAddresses.reader, marketingEmailAddresses.withdrawn, marketingEmailAddresses.buyer, "Fixture Buyer", "1 Example Street", "Elodie", "fixture-private-recipient-and-provider-credential-body", fixture.encryptionKey, fixture.suppressionKey, journey.renewed.confirmation]) { assert.ok(!captured.join("\n").includes(marker)); assert.ok(!audit.includes(marker)); }
  });
  await t.test("retention rechecks a late hold, redacts ended private evidence once and preserves minimum withdrawal suppression", async () => {
    const before = await fixture.state(), withdrawn = before.contacts.find((contact) => contact.email === marketingEmailAddresses.withdrawn), expired = before.contacts.find((contact) => contact.email === "expired-pending-reader@example.test"); assert.ok(withdrawn); assert.ok(expired);
    const retention = createGovernanceRetention({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now }); fixture.tick(3 * 24 * 3_600_000);
    for (const dataClass of ["marketing_consent", "marketing_deliveries"] as const) await retention.savePolicy(fixture.owner, fixture.workspaceId, { dataClass, days: 1, requestKey: randomUUID() });
    const consentPreview = await retention.preview(fixture.owner, fixture.workspaceId, { dataClass: "marketing_consent", requestKey: randomUUID() }); assert.ok(consentPreview.candidates.some((item) => item.subjectId === withdrawn.id && item.eligible)); assert.ok(consentPreview.candidates.some((item) => item.subjectId === expired.id && item.eligible));
    await retention.hold(fixture.owner, fixture.workspaceId, { dataClass: "marketing_consent", subjectId: expired.id, reason: "Fixture documented consent investigation hold added after preview.", requestKey: randomUUID() });
    const request = { previewId: consentPreview.id, confirmed: true, requestKey: randomUUID() }, deleted = await retention.delete(fixture.owner, fixture.workspaceId, request), repeated = await retention.delete(fixture.owner, fixture.workspaceId, request);
    assert.equal(repeated.id, deleted.id); assert.equal(deleted.items.find((item) => item.subjectId === withdrawn.id)?.status, "deleted"); assert.equal(deleted.items.find((item) => item.subjectId === expired.id)?.status, "held");
    const contact = await fixture.database.prisma.marketingEmailContact.findUniqueOrThrow({ where: { id: withdrawn.id } }); assert.equal(contact.emailCiphertext, null); assert.ok(contact.erasedAt); assert.ok((await fixture.database.prisma.marketingEmailConsentEvent.findMany({ where: { contactId: withdrawn.id } })).every((event) => event.erasedAt && event.privacyPayload === null));
    assert.ok(await fixture.database.prisma.marketingEmailSuppression.findFirst({ where: { workspaceId: fixture.workspaceId, addressKey: fixture.crypto.addressKey(fixture.workspaceId, marketingEmailAddresses.withdrawn), purpose: "collection_news" } }));
    await replayMarketingFixtureReceipt(fixture, marketingEmailAddresses.withdrawn); await fixture.http.response("email/confirm", "POST", { token: journey.withdrawn.confirmation, confirmed: true }, null); assert.equal((await fixture.database.prisma.marketingEmailContact.findUniqueOrThrow({ where: { id: withdrawn.id } })).emailCiphertext, null);
    const deliveryPreview = await retention.preview(fixture.owner, fixture.workspaceId, { dataClass: "marketing_deliveries", requestKey: randomUUID() }), sentId = journey.sent.jobs.find((job) => job.sent === 1)!.deliveries[0].id, skippedId = journey.skipped.jobs.find((job) => job.skipped === 1)!.deliveries[0].id;
    assert.ok(deliveryPreview.candidates.some((item) => item.subjectId === sentId && item.eligible)); assert.ok(deliveryPreview.candidates.some((item) => !item.eligible && /uncertain|unresolved/iu.test(item.reason)));
    await retention.hold(fixture.owner, fixture.workspaceId, { dataClass: "marketing_deliveries", subjectId: skippedId, reason: "Fixture hold preserves this skipped recipient outcome for review.", requestKey: randomUUID() });
    const deliveryDelete = await retention.delete(fixture.owner, fixture.workspaceId, { previewId: deliveryPreview.id, confirmed: true, requestKey: randomUUID() }); assert.equal(deliveryDelete.items.find((item) => item.subjectId === sentId)?.status, "deleted"); assert.equal(deliveryDelete.items.find((item) => item.subjectId === skippedId)?.status, "held");
    const sent = await fixture.database.prisma.marketingEmailDelivery.findUniqueOrThrow({ where: { id: sentId } }); assert.equal(sent.privatePayload, null); assert.ok(sent.erasedAt); assert.equal(sent.status, "sent"); assert.ok(sent.sentAt);
    await assert.rejects(retention.preview(fixture.stranger, fixture.workspaceId, { dataClass: "marketing_consent", requestKey: randomUUID() }));
  });
  await t.test("revoking a workspace reader denies open history and forms while their personal workspace still works", async () => {
    const params = { audienceId: fixture.audience!.audience.id }; assert.equal((await fixture.http.response(emailAudienceDetailRoute, "GET", undefined, fixture.operator, params)).status, 200);
    await createInvitationService({ database: fixture.database.prisma, baseURL: fixture.baseURL, sendEmail: async () => undefined }).revoke(fixture.owner, fixture.workspaceId, fixture.operator.id);
    assert.equal((await fixture.http.response(emailAudienceDetailRoute, "GET", undefined, fixture.operator, params)).status, 403);
    assert.equal((await fixture.http.response(emailCampaignDetailRoute, "PUT", { expectedRevision: journey.changed.revision.number, title: journey.changed.campaign.title, audienceId: fixture.audience!.audience.id, purpose: "collection_news", subject: "A stale open form", body: "Must not save", requestKey: randomUUID() }, fixture.operator, { campaignId: journey.changed.campaign.id })).status, 403);
    const personalWorkspace = await resolvePersonalWorkspace(fixture.database.prisma, fixture.operator), personal = await createDraftRepository(fixture.database.prisma).create(fixture.operator, personalWorkspace.id, { title: "Personal work remains authorised" }); assert.ok(personal.id); fixture.assertNoEmailExternalRequests();
  });
});
