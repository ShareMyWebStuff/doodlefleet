import type { createCollectionService } from "../../lib/collections/service";

type Service = ReturnType<typeof createCollectionService>;
const holder = globalThis as typeof globalThis & { __doodlefleetCollectionFixture?: Service };
export function setFixtureCollectionService(service: Service) { holder.__doodlefleetCollectionFixture = service; }
export function getCollectionService(): Service {
  if (!holder.__doodlefleetCollectionFixture) throw new Error("Install the isolated collections fixture first.");
  return holder.__doodlefleetCollectionFixture;
}
