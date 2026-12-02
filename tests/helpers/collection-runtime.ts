import type { createCollectionService } from "../../lib/collections/service";

type Service = ReturnType<typeof createCollectionService>;
const holder = globalThis as typeof globalThis & { __peppypressCollectionFixture?: Service };
export function setFixtureCollectionService(service: Service) { holder.__peppypressCollectionFixture = service; }
export function getCollectionService(): Service {
  if (!holder.__peppypressCollectionFixture) throw new Error("Install the isolated collections fixture first.");
  return holder.__peppypressCollectionFixture;
}
