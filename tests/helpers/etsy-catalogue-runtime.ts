import type { createEtsyCatalogueService } from "../../lib/etsy-imports/catalogue";
type Service = ReturnType<typeof createEtsyCatalogueService>;
const holder = globalThis as typeof globalThis & { __doodlefleetEtsyCatalogueFixture?: Service };
export function setFixtureEtsyCatalogueService(service: Service) { holder.__doodlefleetEtsyCatalogueFixture = service; }
export function getEtsyCatalogueService(): Service {
  if (!holder.__doodlefleetEtsyCatalogueFixture) throw new Error("Install the isolated Etsy catalogue fixture first.");
  return holder.__doodlefleetEtsyCatalogueFixture;
}
