import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { CalendarEntryDetail } from "../../lib/content-calendar/policy";
import type { SocialPublicationDetail } from "../../lib/social-posts/policy";
import { creativeChecksum } from "./content-calendar-fixtures";
import { calendarEntryMaterial, approveCalendarEntry, readyCalendarEntry } from "./content-calendar-journey";
import { createSocialPostFixture, type SocialPostFixture } from "./social-post-fixtures";
import { publicationRoute } from "./social-post-http";
import { readSocialPostingZip } from "./social-post-archive";

export { createSocialPostFixture };
export async function createReadySocialEntry(fixture: SocialPostFixture, changes: Record<string, unknown> = {}): Promise<CalendarEntryDetail> {
  let entry = await fixture.calendarService.createEntry(fixture.operator, fixture.workspace.id, fixture.journey.campaign.campaign.id, calendarEntryMaterial(fixture.calendarFixture, { localDate: "2026-12-04", localTime: "12:00", timeZone: "Etc/UTC", ...changes }));
  entry = await readyCalendarEntry(fixture.calendarFixture, await approveCalendarEntry(fixture.calendarFixture, entry));
  return entry;
}
export async function prepareSocialPost(fixture: SocialPostFixture, entry = fixture.pin, route: "manual" | "integration" = "manual") {
  return fixture.http.json<SocialPublicationDetail>(publicationRoute + "/prepare", "POST", fixture.prepareBody(entry, route), fixture.operator, { entryId: entry.entry.id });
}
export function manualConfirmation(fixture: SocialPostFixture, entry = fixture.pin, changes: Record<string, unknown> = {}) {
  return { publicPostUrl: entry.revision.content.channel === "pinterest" ? "https://www.pinterest.com/pin/800000001/" : "https://www.instagram.com/p/PP052_manual/", publishedAt: fixture.now().toISOString(), accountConfirmed: true, account: entry.revision.content.account, reference: "PP052-manual-channel-confirmation", requestKey: randomUUID(), ...changes };
}

/** Real authenticated HTTP handlers and the durable worker operate on the exact
 * approved calendar revisions; the publication adapter itself stays in memory. */
export async function executeSocialPostJourney(fixture: SocialPostFixture) {
  const pinParams = { entryId: fixture.pin.entry.id }, instagramParams = { entryId: fixture.instagram.entry.id };
  const prepareBody = fixture.prepareBody(fixture.pin, "manual");
  let pin = await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/prepare", "POST", prepareBody, fixture.operator, pinParams);
  const repeated = await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/prepare", "POST", prepareBody, fixture.operator, pinParams);
  assert.ok(pin.attempt); assert.equal(repeated.attempt?.id, pin.attempt.id); assert.equal(pin.attempt.status, "awaiting_confirmation");
  const download = await fixture.http.response(publicationRoute + "/pack", "GET", undefined, fixture.operator, pinParams);
  assert.equal(download.status, 200); assert.match(download.headers.get("content-type") ?? "", /(?:zip|octet-stream)/iu); assert.match(download.headers.get("cache-control") ?? "", /no-store/iu);
  const zip = Buffer.from(await download.arrayBuffer()), files = readSocialPostingZip(zip);
  assert.deepEqual([...files.keys()].sort(), ["account.txt", "alt-text.txt", "caption.txt", "creative.png", "destination.txt", "manifest.json"]);
  assert.equal(creativeChecksum(files.get("creative.png")!), fixture.pin.revision.creative!.sha256);
  assert.equal(files.get("caption.txt")!.toString("utf8"), fixture.pin.revision.content.copy);
  assert.equal(files.get("alt-text.txt")!.toString("utf8"), fixture.pin.revision.content.altText);
  assert.equal(files.get("destination.txt")!.toString("utf8"), fixture.pin.revision.destination!.url);
  assert.equal(files.get("account.txt")!.toString("utf8"), fixture.pin.revision.content.account);
  const manifestText = files.get("manifest.json")!.toString("utf8");
  assert.ok(manifestText.includes(fixture.pin.revision.fingerprint)); assert.ok(manifestText.includes(fixture.pin.revision.creative!.sha256));
  for (const secret of ["objectKey", "content-calendar-creatives/", "artwork-versions/", "X-Amz-Signature", "fixture-secret-key"]) assert.ok(!manifestText.includes(secret));
  assert.equal((await fixture.state(fixture.pin.entry.id)).attempt?.status, "awaiting_confirmation", "Downloading a pack does not claim publication.");
  const confirmation = manualConfirmation(fixture);
  pin = await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/confirm", "POST", confirmation, fixture.operator, pinParams);
  await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/confirm", "POST", confirmation, fixture.operator, pinParams);
  assert.equal(pin.attempt?.status, "published"); assert.equal(pin.attempt.publicPostUrl, confirmation.publicPostUrl); assert.equal(pin.attempt.publishedAt, confirmation.publishedAt);
  assert.equal(pin.attempt.destination.url, fixture.pin.revision.destination!.url); assert.notEqual(pin.attempt.publicPostUrl, pin.attempt.destination.url);
  assert.equal(pin.attempt.evidenceOrigin, "manual");
  let instagram = await prepareSocialPost(fixture, fixture.instagram, "integration"); assert.ok(instagram.attempt);
  const attemptId = instagram.attempt.id;
  assert.equal(fixture.provider.calls.length, 0, "The publication intent exists before the first provider permission check or write.");
  assert.ok(await fixture.database.prisma.socialPublicationAttempt.findUnique({ where: { id: attemptId } }));
  fixture.provider.failNext("lost_response"); await fixture.worker.runOnce();
  instagram = await fixture.state(fixture.instagram.entry.id);
  assert.ok(["needs_reconciliation", "running", "queued"].includes(instagram.attempt!.status)); assert.equal(fixture.provider.posts.size, 1); assert.equal(fixture.provider.createCalls(), 1);
  await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/reconcile", "POST", { action: "check", requestKey: randomUUID() }, fixture.operator, instagramParams);
  await fixture.worker.runOnce(); instagram = await fixture.state(fixture.instagram.entry.id);
  assert.equal(instagram.attempt?.id, attemptId); assert.equal(instagram.attempt.status, "published"); assert.equal(fixture.provider.createCalls(), 1); assert.ok(fixture.provider.lookupCalls() >= 1);
  const receipt = fixture.provider.posts.get(instagram.attempt.reference); assert.ok(receipt); assert.equal(instagram.attempt.providerPostId, receipt.id); assert.equal(instagram.attempt.publicPostUrl, receipt.url); assert.equal(instagram.attempt.evidenceOrigin, "fixture");
  await fixture.worker.runOnce(); assert.equal(fixture.provider.createCalls(), 1);
  const commentBody = { reference: "manual-pinterest-comment-001", body: "Does this come framed?", commentUrl: pin.attempt.publicPostUrl, observedAt: fixture.now().toISOString(), requestKey: randomUUID() };
  pin = await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/comments", "POST", commentBody, fixture.operator, pinParams);
  assert.equal(pin.comments.length, 1); const comment = pin.comments[0];
  await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/comments", "POST", { ...commentBody, requestKey: randomUUID() }, fixture.operator, pinParams);
  const assignBody = { assigneeId: fixture.operator.id, dueDate: "2026-12-05", nextAction: "Confirm the selected frame option and record a response through the intended account.", requestKey: randomUUID() };
  const taskPath = publicationRoute + "/comments/[commentId]/task", taskParams = { ...pinParams, commentId: comment.id };
  pin = await fixture.http.json<SocialPublicationDetail>(taskPath, "POST", assignBody, fixture.operator, taskParams);
  await fixture.http.json<SocialPublicationDetail>(taskPath, "POST", assignBody, fixture.operator, taskParams);
  await fixture.http.json<SocialPublicationDetail>(taskPath, "POST", { ...assignBody, requestKey: randomUUID() }, fixture.operator, taskParams);
  assert.equal(pin.comments.length, 1); assert.ok(pin.comments[0].task); assert.ok(pin.comments[0].task.assigneeName);
  const responseTask = await fixture.database.prisma.workspaceTask.findUniqueOrThrow({ where: { id: pin.comments[0].task.id } }); assert.equal(responseTask.assigneeId, fixture.operator.id);
  const createdEvent = await fixture.database.prisma.workspaceTaskEvent.findFirstOrThrow({ where: { taskId: responseTask.id, event: "created" } });
  const context = (createdEvent.details as { socialPostContext?: { entryId?: string; commentId?: string; href?: string } }).socialPostContext; assert.equal(context?.entryId, pin.entry.id); assert.equal(context?.commentId, comment.id); assert.ok(context?.href?.includes("#comment-" + comment.id));
  fixture.tick(60_000);
  const zero = { clicks: 0, source: "Pinterest post analytics, fixture observation", reference: "PP052-PIN-CLICKS-001", measuredAt: fixture.now().toISOString(), requestKey: randomUUID() };
  pin = await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/metrics", "POST", zero, fixture.operator, pinParams);
  await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/metrics", "POST", zero, fixture.operator, pinParams);
  instagram = await fixture.http.json<SocialPublicationDetail>(publicationRoute + "/metrics", "POST", { clicks: null, source: "Instagram source supplies no post-attributed click figure, fixture observation", reference: "PP052-INSTAGRAM-NO-CLICKS", measuredAt: fixture.now().toISOString(), requestKey: randomUUID() }, fixture.operator, instagramParams);
  assert.equal(pin.clicks.value, 0); assert.equal(pin.clicks.source, zero.source); assert.equal(pin.clicks.measuredAt, zero.measuredAt); assert.equal(pin.metrics.length, 1);
  assert.equal(instagram.clicks.value, null); assert.ok(instagram.clicks.source); assert.equal(instagram.metrics.length, 1);
  fixture.assertNoMarketingProviderCalls();
  return { pin, instagram, comment: pin.comments[0], responseTask, pack: { bytes: zip, files }, report: { provider: "fixture", manualPackMatchesApprovedCreative: true, manualPackMatchesApprovedCopy: true, packDownloadRemainsAwaitingConfirmation: true, publicPostAndListingUrlsSeparate: true, providerPostCount: fixture.provider.posts.size, providerCreateCalls: fixture.provider.createCalls(), lostResponseRecoveredOriginalPost: true, duplicateCommentTasks: 0, responseTaskAssigned: true, zeroClicks: pin.clicks.value, unavailableClicks: instagram.clicks.value, liveProviderRequests: 0 } };
}
