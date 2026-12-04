import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { EmailCampaignDetail } from "../../lib/marketing-email/policy";
import { createMarketingEmailWorker } from "../../lib/marketing-email/worker";
import { marketingEmailAddresses, type MarketingEmailFixture } from "./marketing-email-fixtures";
import { emailCampaignDetailRoute } from "./marketing-email-http";

export { createMarketingEmailFixture } from "./marketing-email-fixtures";
export async function queueMarketingEmail(fixture: MarketingEmailFixture, detail: EmailCampaignDetail) {
  const before = new Set(detail.jobs.map((job) => job.id)), body = fixture.queueBody(detail);
  const queued = await fixture.http.json<EmailCampaignDetail>(emailCampaignDetailRoute + "/queue", "POST", body, fixture.owner, { campaignId: detail.campaign.id });
  const job = queued.jobs.find((item) => !before.has(item.id)) ?? queued.jobs.find((item) => item.revision === detail.revision.number); assert.ok(job); return { detail: queued, job, body };
}
export async function drainMarketingEmailWorker(fixture: MarketingEmailFixture) {
  for (let item = 0; item < 30; item++) if (!(await fixture.worker.runOnce()).claimed) return;
  throw new Error("The bounded marketing-email fixture queue did not settle.");
}
export async function replayMarketingFixtureReceipt(fixture: MarketingEmailFixture, email: string) {
  const rows = fixture.purchased.connection.rows(); rows[0].buyer_email = email; fixture.purchased.connection.setRows(rows); const before = await fixture.state();
  await fixture.purchased.ingest(); assert.deepEqual((await fixture.state()).counts, before.counts);
}
export async function executeMarketingEmailJourney(fixture: MarketingEmailFixture) {
  assert.ok(fixture.audience); const reader = await fixture.subscribe(marketingEmailAddresses.reader), audienceId = fixture.audience.audience.id;
  assert.equal(reader.publicAudience.merchantName, "CosyHousePrints"); assert.ok(reader.publicAudience.purposes.every((purpose) => purpose.wording.includes("CosyHousePrints")));
  assert.equal((await fixture.state()).counts.collectionNews, 0, "An unconfirmed signup is not consent to a campaign.");
  await fixture.http.json("email/confirm/view", "POST", { token: reader.confirmation }, null); await fixture.http.json("email/confirm/view", "POST", { token: reader.confirmation }, null); assert.equal((await fixture.state()).counts.collectionNews, 0);
  await fixture.confirm(reader.confirmation);
  const withdrawn = await fixture.subscribe(marketingEmailAddresses.withdrawn); await fixture.confirm(withdrawn.confirmation); await fixture.withdraw(withdrawn.unsubscribe[0]);
  await replayMarketingFixtureReceipt(fixture, marketingEmailAddresses.buyer);
  let audience = await fixture.state(); assert.equal(audience.counts.contacts, 2); assert.equal(audience.counts.collectionNews, 1); assert.ok(audience.counts.withdrawn >= 1); assert.ok(!audience.contacts.some((contact) => contact.email === marketingEmailAddresses.buyer));
  const prepared = await fixture.approve(await fixture.createCampaign()), queued = await queueMarketingEmail(fixture, prepared); assert.equal(queued.detail.preview.eligibleCount, 1);
  await fixture.http.json("email/unsubscribe/view", "POST", { token: reader.unsubscribe[0] }, null); assert.equal((await fixture.state()).counts.collectionNews, 1, "Inspection must not withdraw consent.");
  await fixture.withdraw(reader.unsubscribe[0]); await replayMarketingFixtureReceipt(fixture, marketingEmailAddresses.reader);
  const olderConfirmation = await fixture.http.json<{ status: string; confirmedAt: string | null }>("email/confirm", "POST", { token: reader.confirmation, confirmed: true }, null); assert.equal(olderConfirmation.status, "withdrawn"); assert.ok(olderConfirmation.confirmedAt); assert.equal((await fixture.state()).counts.collectionNews, 0, "An old confirmation cannot undo a withdrawal.");
  await drainMarketingEmailWorker(fixture); let skipped = await fixture.campaign(prepared.campaign.id), skippedJob = skipped.jobs.find((job) => job.id === queued.job.id)!;
  assert.equal(skippedJob.skipped, 1); assert.equal(skippedJob.sent, 0); assert.equal(fixture.provider.sendCalls(), 0);
  const proof = await fixture.purchased.proofService.publicGet(fixture.sharedProof.token, fixture.purchased.lineId, fixture.proofVersion.id); assert.equal(proof.status, "awaiting_buyer"); assert.equal(proof.versionId, fixture.proofVersion.id);
  const renewed = await fixture.subscribe(marketingEmailAddresses.reader); await fixture.confirm(renewed.confirmation); assert.equal((await fixture.state()).counts.collectionNews, 1);
  const approved = await fixture.approve(await fixture.createCampaign({ title: "Merchant-approved Kingfisher launch news", subject: "Kingfisher collection news, confirmed by you" })), sending = await queueMarketingEmail(fixture, approved), params = { campaignId: approved.campaign.id };
  const duplicate = await Promise.all([fixture.http.json<EmailCampaignDetail>(emailCampaignDetailRoute + "/queue", "POST", sending.body, fixture.owner, params), fixture.http.json<EmailCampaignDetail>(emailCampaignDetailRoute + "/queue", "POST", { ...sending.body, requestKey: randomUUID() }, fixture.owner, params)]);
  for (const result of duplicate) assert.equal(result.jobs.filter((job) => job.revision === approved.revision.number).length, 1);
  const second = createMarketingEmailWorker({ database: fixture.database.prisma, crypto: fixture.crypto, baseURL: fixture.baseURL, providers: [fixture.provider.provider], now: fixture.now, leaseMs: 10_000, retryDelayMs: 0 });
  await Promise.all([fixture.worker.runOnce(), second.runOnce()]); await drainMarketingEmailWorker(fixture);
  const sent = await fixture.campaign(approved.campaign.id), sentJob = sent.jobs.find((job) => job.id === sending.job.id)!; assert.equal(sentJob.sent, 1); assert.equal(sentJob.skipped, 0); assert.equal(fixture.provider.deliveries.size, 1); assert.equal(fixture.provider.sendCalls(), 1);
  const message = fixture.provider.inputs.get(sentJob.deliveries[0].reference); assert.ok(message); assert.equal(message.payload.to, marketingEmailAddresses.reader); assert.equal(message.payload.subject, approved.revision.content.subject); assert.ok(message.payload.text.startsWith(approved.revision.content.body)); assert.ok(message.payload.text.includes("/email/unsubscribe#token=")); assert.ok(message.payload.from.includes("CosyHousePrints")); assert.ok(message.payload.from.includes(approved.revision.content.fromAddress));
  await fixture.http.json<EmailCampaignDetail>(emailCampaignDetailRoute + "/queue", "POST", sending.body, fixture.owner, params); await drainMarketingEmailWorker(fixture); assert.equal(fixture.provider.sendCalls(), 1);
  const changed = await fixture.http.json<EmailCampaignDetail>(emailCampaignDetailRoute, "PUT", { expectedRevision: sent.revision.number, title: sent.campaign.title, ...Object.fromEntries(["audienceId", "purpose", "subject", "body"].map((key) => [key, sent.revision.content[key as keyof typeof sent.revision.content]])), subject: "Revised subject needs a fresh merchant decision", requestKey: randomUUID() }, fixture.operator, params);
  assert.ok(changed.revision.number > approved.revision.number); assert.ok(changed.revision.approval?.status !== "approved"); assert.equal((await fixture.http.response(emailCampaignDetailRoute + "/queue", "POST", fixture.queueBody(changed), fixture.owner, params)).status, 409); assert.equal(fixture.provider.sendCalls(), 1);
  assert.ok(changed.history.some((revision) => revision.number === approved.revision.number && revision.subject === approved.revision.content.subject && revision.status === "approved"));
  skipped = await fixture.campaign(prepared.campaign.id); skippedJob = skipped.jobs.find((job) => job.id === queued.job.id)!; assert.equal(skippedJob.skipped, 1); audience = await fixture.state(); fixture.assertNoEmailExternalRequests();
  return { reader, withdrawn, renewed, skipped, sent, changed, audienceId, report: { provider: "fixture", fixturePeople: 3, eligibleReaders: 1, etsyBuyerNotEnrolled: true, withdrawalBeforeWorkerSkipsWithoutSending: true, orderReplayCannotRestoreConsent: true, oldConfirmationCannotRestoreConsent: true, confirmedFreshConsentRequired: true, approvedMessageCount: 1, repeatedQueueDoesNotResend: true, changedSubjectNeedsReview: true, openBuyerProofPreserved: true, liveProviderRequests: 0 } };
}
