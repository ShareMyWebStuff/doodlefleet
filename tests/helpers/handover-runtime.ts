import type { createHandoverService } from "../../lib/handover/service";
type Service = ReturnType<typeof createHandoverService>;
const holder = globalThis as typeof globalThis & { __doodlefleetHandoverFixture?: Service };
export function setFixtureHandoverService(service: Service) { holder.__doodlefleetHandoverFixture = service; }
export function getHandoverService(): Service { if (!holder.__doodlefleetHandoverFixture) throw new Error("Install the isolated handover fixture service."); return holder.__doodlefleetHandoverFixture; }
