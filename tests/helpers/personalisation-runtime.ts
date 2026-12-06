import type { createPersonalisationService } from "../../lib/personalisation/service";

type Service = ReturnType<typeof createPersonalisationService>;
const holder = globalThis as typeof globalThis & { __doodlefleetPersonalisationFixture?: Service };
export function setFixturePersonalisationService(service: Service) { holder.__doodlefleetPersonalisationFixture = service; }
export function getPersonalisationService(): Service { if (!holder.__doodlefleetPersonalisationFixture) throw new Error("Install the private personalisation fixture first."); return holder.__doodlefleetPersonalisationFixture; }
