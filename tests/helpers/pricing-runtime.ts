import type { createPricingService } from "../../lib/pricing/service";

type Service = ReturnType<typeof createPricingService>;
const holder = globalThis as typeof globalThis & { __peppypressPricingFixture?: Service };
export function setFixturePricingService(service: Service) { holder.__peppypressPricingFixture = service; }
export function getPricingService(): Service {
  if (!holder.__peppypressPricingFixture) throw new Error("Install the isolated pricing fixture first.");
  return holder.__peppypressPricingFixture;
}
