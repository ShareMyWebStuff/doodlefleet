import type { createHandoverService } from "../../lib/handover/service";
type Service = ReturnType<typeof createHandoverService>;
const holder = globalThis as typeof globalThis & { __peppypressHandoverFixture?: Service };
export function setFixtureHandoverService(service: Service) { holder.__peppypressHandoverFixture = service; }
export function getHandoverService(): Service { if (!holder.__peppypressHandoverFixture) throw new Error("Install the isolated handover fixture service."); return holder.__peppypressHandoverFixture; }
