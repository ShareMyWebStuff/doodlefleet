import type { createContentCalendarService } from "../../lib/content-calendar/service";

type Service = ReturnType<typeof createContentCalendarService>;
const holder = globalThis as typeof globalThis & { __peppypressContentCalendarFixture?: Service };
export function setFixtureContentCalendarService(service: Service) { holder.__peppypressContentCalendarFixture = service; }
export function getContentCalendarService(): Service {
  if (!holder.__peppypressContentCalendarFixture) throw new Error("Install the isolated content-calendar fixture first.");
  return holder.__peppypressContentCalendarFixture;
}
