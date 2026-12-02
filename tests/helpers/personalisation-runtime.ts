import type { createPersonalisationService } from "../../lib/personalisation/service";

type Service = ReturnType<typeof createPersonalisationService>;
const holder = globalThis as typeof globalThis & { __peppypressPersonalisationFixture?: Service };
export function setFixturePersonalisationService(service: Service) { holder.__peppypressPersonalisationFixture = service; }
export function getPersonalisationService(): Service { if (!holder.__peppypressPersonalisationFixture) throw new Error("Install the private personalisation fixture first."); return holder.__peppypressPersonalisationFixture; }
