import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createContentCalendarFixture } from "./content-calendar-fixtures";
import { createContentCalendarService } from "../../lib/content-calendar/service";
import { createSocialPostService } from "../../lib/social-posts/service";
import { createSocialPublicationWorker } from "../../lib/social-posts/worker";
import { contentCalendarHttp } from "./content-calendar-http";
import { setFixtureContentCalendarService } from "./content-calendar-runtime";
import { approveCalendarEntry, calendarEntryUpdate, executeContentCalendarJourney, readyCalendarEntry } from "./content-calendar-journey";
import { fixtureSocialPostProvider } from "./social-post-provider";
import { socialAccessRoute, socialPostHttp } from "./social-post-http";
import { setFixtureSocialPostService } from "./social-post-runtime";
import type { SocialPublicationDetail } from "../../lib/social-posts/policy";

/** Authenticated normal calendar records, an isolated private file store and a
 * fixture-only provider. Nothing can select this adapter in production. */
export async function createSocialPostFixture(options: { baseURL?: string; migrateThrough?: string; grantOperator?: boolean; nearTerm?: boolean } = {}) {
  const fixture = await createContentCalendarFixture(options);
  try {
    const calendarService = createContentCalendarService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now });
    setFixtureContentCalendarService(calendarService);
    const calendarFixture = { ...fixture, service: calendarService, http: contentCalendarHttp(fixture.baseURL, fixture.workspace.id, fixture.owner) };
    const journey = await executeContentCalendarJourney(calendarFixture);
    if (options.nearTerm !== false) {
      for (const [name, time] of [["pin", "12:00"], ["instagram", "12:15"]] as const) {
        let post = await calendarService.saveEntry(fixture.operator, fixture.workspace.id, journey[name].entry.id, calendarEntryUpdate(journey[name], { localDate: "2026-12-04", localTime: time, timeZone: "Etc/UTC", changeSummary: "Review the exact near-term publication time for the fixture run." }));
        post = await readyCalendarEntry(calendarFixture, await approveCalendarEntry(calendarFixture, post)); journey[name] = post;
      }
      fixture.setTime("2026-12-04T12:20:00.000Z");
    }
    const provider = fixtureSocialPostProvider({ workspaceId: fixture.workspace.id, now: fixture.now });
    const service = createSocialPostService({ database: fixture.database.prisma, storage: fixture.store.storage, now: fixture.now, providers: [provider.provider] });
    setFixtureSocialPostService(service);
    const http = socialPostHttp(fixture.baseURL, fixture.workspace.id, fixture.owner);
    const worker = createSocialPublicationWorker({ database: fixture.database.prisma, storage: fixture.store.storage, providers: [provider.provider], now: fixture.now, retryDelayMs: 0, leaseMs: 10_000 });
    async function grantOperator() {
      for (const entry of [journey.pin, journey.instagram]) await http.json(socialAccessRoute, "POST", { userId: fixture.operator.id, channel: entry.revision.content.channel, account: entry.revision.content.account, expiresAt: "2031-12-31T23:59:59.000Z", requestKey: randomUUID() });
    }
    if (options.grantOperator !== false) await grantOperator();
    assert.ok(journey.pin.revision.creative); assert.ok(journey.instagram.revision.creative);
    return { ...fixture, calendarFixture, calendarService, calendarHttp: calendarFixture.http, journey, pin: journey.pin, instagram: journey.instagram, provider, service, http, worker, grantOperator,
      prepareBody(entry = journey.pin, route: "manual" | "integration" = "manual") { return { revision: entry.revision.number, fingerprint: entry.revision.fingerprint, route, ...(route === "integration" ? { providerKey: provider.provider.key } : {}), requestKey: randomUUID() }; },
      async state(entryId = journey.pin.entry.id): Promise<SocialPublicationDetail> { return service.get(fixture.operator, fixture.workspace.id, entryId); },
    };
  } catch (error) { await fixture.close(); throw error; }
}
export type SocialPostFixture = Awaited<ReturnType<typeof createSocialPostFixture>>;
