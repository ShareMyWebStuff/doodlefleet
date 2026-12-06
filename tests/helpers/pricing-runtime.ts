import type { createPricingService } from "../../lib/pricing/service";

type Service = ReturnType<typeof createPricingService>;
const holder = globalThis as typeof globalThis & { __doodlefleetPricingFixture?: Service };
export function setFixturePricingService(service: Service) { holder.__doodlefleetPricingFixture = service; }
export function getPricingService(): Service {
  if (!holder.__doodlefleetPricingFixture) throw new Error("Install the isolated pricing fixture first.");
  return holder.__doodlefleetPricingFixture;
}
