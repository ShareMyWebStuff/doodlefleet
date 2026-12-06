import type { createEtsyImportService } from "../../lib/etsy-imports/service";

type Service = ReturnType<typeof createEtsyImportService>;
const holder = globalThis as typeof globalThis & { __doodlefleetEtsyImportFixture?: Service };
export function setFixtureEtsyImportService(service: Service) { holder.__doodlefleetEtsyImportFixture = service; }
export function getEtsyImportService(): Service {
  if (!holder.__doodlefleetEtsyImportFixture) throw new Error("Install the isolated Etsy import fixture first.");
  return holder.__doodlefleetEtsyImportFixture;
}
