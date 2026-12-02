import type { createEtsyImportService } from "../../lib/etsy-imports/service";

type Service = ReturnType<typeof createEtsyImportService>;
const holder = globalThis as typeof globalThis & { __peppypressEtsyImportFixture?: Service };
export function setFixtureEtsyImportService(service: Service) { holder.__peppypressEtsyImportFixture = service; }
export function getEtsyImportService(): Service {
  if (!holder.__peppypressEtsyImportFixture) throw new Error("Install the isolated Etsy import fixture first.");
  return holder.__peppypressEtsyImportFixture;
}
