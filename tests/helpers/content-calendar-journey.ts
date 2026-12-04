import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { MediaPackItemRecord } from "../../lib/media-packs/service";
import { createContentCalendarService } from "../../lib/content-calendar/service";
import { createHomeRepository } from "../../lib/workspaces/home";
import type { CalendarCampaignDetail, CalendarEntryDetail } from "../../lib/content-calendar/policy";
import { createContentCalendarFixture, creativeChecksum } from "./content-calendar-fixtures";
import { calendarRoute, campaignRoute, contentCalendarHttp, creativeRoute, entryRoute } from "./content-calendar-http";
import { setFixtureContentCalendarService } from "./content-calendar-runtime";

export async function contentCalendarJourneyFixture(options: { baseURL?: string } = {}) {
  const fixture = await createContentCalendarFixture(options);
  const service = createContentCalendarService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now });
  setFixtureContentCalendarService(service);
  return { ...fixture, service, http: contentCalendarHttp(fixture.baseURL, fixture.workspace.id, fixture.owner) };
}
export type CalendarJourneyFixture = Awaited<ReturnType<typeof contentCalendarJourneyFixture>>;
export function socialCrop(item: MediaPackItemRecord, shape: "pin" | "square") {
  const { width, height } = item.source;
  if (shape === "pin") { const unit = Math.max(1, Math.floor(Math.min(width / 2, height / 3))); return { left: 0, top: 0, width: unit * 2, height: unit * 3 }; }
  const size = Math.min(width, height); return { left: width - size, top: height - size, width: size, height: size };
}
export function calendarEntryMaterial(fixture: CalendarJourneyFixture, changes: Record<string, unknown> = {}) {
  assert.ok(fixture.retained); const pack = fixture.retained.pack.versions[0], item = pack.manifest.items[0];
  return { title: "Kingfisher organic Pinterest Pin", kind: "organic_post", channel: "pinterest", account: "CosyHousePrints Pinterest", accountOwner: "CosyHousePrints merchant", responsibleId: fixture.operator.id,
    localDate: "2030-12-08", localTime: "09:00", timeZone: "Europe/London", shopId: fixture.shopA.id, listingId: fixture.retained.draft.listing.id,
    copy: "Bring a little nature home with this Kingfisher botanical print.", altText: "Kingfisher print in a light-oak frame, shown in a room.",
    creative: { packVersionId: pack.id, itemId: item.id, crop: socialCrop(item, "pin") }, offer: null, changeSummary: "Initial channel-specific creative for merchant review.", requestKey: randomUUID(), ...changes,
  };
}
export function calendarEntryUpdate(detail: CalendarEntryDetail, changes: Record<string, unknown> = {}) {
  const { responsibleName: _responsibleName, brandGuide: _brandGuide, ...content } = detail.revision.content; void _responsibleName; void _brandGuide;
  return { ...content, expectedRevision: detail.entry.currentRevision, changeSummary: "Revise only this calendar entry.", requestKey: randomUUID(), ...changes };
}
export async function requestCalendarApproval(fixture: CalendarJourneyFixture, detail: CalendarEntryDetail) {
  const requested = await fixture.http.json<CalendarEntryDetail>(entryRoute + "/request-approval", "POST", { revision: detail.revision.number, fingerprint: detail.revision.fingerprint, approverId: fixture.owner.id, dueDate: "2030-12-07", changeSummary: "Review this exact crop, copy, account, planned time and confirmed live destination.", requestKey: randomUUID() }, fixture.operator, { entryId: detail.entry.id });
  assert.ok(requested.revision.approval);
  const home = await createHomeRepository(fixture.database.prisma, { now: fixture.now }).get(fixture.owner, fixture.workspace.id);
  assert.equal(home.attention.filter((item) => item.id === requested.revision.approval!.id).length, 1, "Home shows the merchant's current calendar approval once.");
  assert.ok(!home.attention.some((item) => item.kind === "task" && item.id === requested.revision.approval!.taskId), "The linked PP005 task must not duplicate that attention action.");
  return requested;
}
export async function approveCalendarEntry(fixture: CalendarJourneyFixture, detail: CalendarEntryDetail) {
  const requested = await requestCalendarApproval(fixture, detail), approval = requested.revision.approval;
  assert.ok(approval);
  await fixture.http.json("workspaces/[workspaceId]/approvals/[id]/decision", "POST", { titleVersion: requested.revision.number, decision: "approved", reason: "Merchant approves this exact static creative, wording and live listing destination; no publication or advertising spend is authorised." }, fixture.owner, { id: approval.id });
  assert.ok(!(await createHomeRepository(fixture.database.prisma, { now: fixture.now }).get(fixture.owner, fixture.workspace.id)).attention.some((item) => item.id === approval.id), "A decided calendar request leaves Home attention.");
  return fixture.http.json<CalendarEntryDetail>(entryRoute, "GET", undefined, fixture.operator, { entryId: detail.entry.id });
}
export async function readyCalendarEntry(fixture: CalendarJourneyFixture, detail: CalendarEntryDetail) {
  return fixture.http.json<CalendarEntryDetail>(entryRoute + "/ready", "POST", { revision: detail.revision.number, fingerprint: detail.revision.fingerprint, requestKey: randomUUID() }, fixture.operator, { entryId: detail.entry.id });
}

export async function executeContentCalendarJourney(fixture: CalendarJourneyFixture) {
  assert.ok(fixture.retained); assert.ok(fixture.published);
  const originals = new Map([...fixture.store.objects].map(([key, value]) => [key, Buffer.from(value)]));
  const campaign = await fixture.http.json<CalendarCampaignDetail>(calendarRoute, "POST", { title: "Kingfisher winter corners", goal: "Bring interested buyers to the merchant's live Kingfisher print listing.", productIds: [fixture.retained.product.product.id], requestKey: randomUUID() }, fixture.operator, {}, 201);
  const path = campaignRoute + "/entries", campaignId = campaign.campaign.id;
  let pin = await fixture.http.json<CalendarEntryDetail>(path, "POST", calendarEntryMaterial(fixture), fixture.operator, { campaignId }, 201);
  const source = fixture.retained.pack.versions[0].manifest.items[0];
  let instagram = await fixture.http.json<CalendarEntryDetail>(path, "POST", calendarEntryMaterial(fixture, { title: "Kingfisher Instagram room post", channel: "instagram", account: "@cosyhouseprints", localDate: "2030-12-09", localTime: "18:30", copy: "A quiet Kingfisher corner, ready to make a room feel like home.", altText: "Square room photograph showing a framed Kingfisher print.", creative: { packVersionId: fixture.retained.pack.versions[0].id, itemId: source.id, crop: socialCrop(source, "square") } }), fixture.operator, { campaignId }, 201);
  const refreshed = await fixture.http.json<CalendarCampaignDetail>(campaignRoute, "GET", undefined, fixture.operator, { campaignId }); assert.equal(refreshed.entries.length, 2);
  assert.equal(pin.revision.content.channel, "pinterest"); assert.equal(instagram.revision.content.channel, "instagram");
  assert.notEqual(pin.revision.content.copy, instagram.revision.content.copy); assert.notDeepEqual(pin.revision.creative?.crop, instagram.revision.creative?.crop);
  assert.equal(pin.revision.content.account, "CosyHousePrints Pinterest"); assert.equal(instagram.revision.content.account, "@cosyhouseprints"); assert.notEqual(pin.revision.plannedAt, instagram.revision.plannedAt);
  assert.ok(pin.revision.creative); assert.ok(instagram.revision.creative);
  for (const entry of [pin, instagram]) {
    const response = await fixture.http.response(creativeRoute, "GET", undefined, fixture.operator, { entryId: entry.entry.id, revisionNumber: String(entry.revision.number) }); assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/iu); assert.equal(creativeChecksum(new Uint8Array(await response.arrayBuffer())), entry.revision.creative!.sha256);
  }
  pin = await approveCalendarEntry(fixture, pin); pin = await readyCalendarEntry(fixture, pin);
  instagram = await approveCalendarEntry(fixture, instagram); instagram = await readyCalendarEntry(fixture, instagram);
  assert.equal(pin.revision.isReady, true); assert.equal(instagram.revision.isReady, true);
  assert.equal(pin.revision.approval?.status, "approved"); assert.equal(instagram.revision.approval?.status, "approved");
  for (const [key, original] of originals) assert.deepEqual(fixture.store.objects.get(key), original);
  fixture.assertNoMarketingProviderCalls();
  return { campaign, pin, instagram, report: { provider: "fixture", campaignEntries: 2, organicPinterestReady: true, organicInstagramReady: true, differentExactCrops: true, privateCreativeChecksumsVerified: true, originalMediaPreserved: true, confirmedDestination: true, noCalendarProviderCalls: true, liveProviderRequests: 0 } };
}
