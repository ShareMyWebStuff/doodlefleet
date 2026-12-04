import type { createBrandGuideService } from "../../lib/brand-guides/service";
type Service = ReturnType<typeof createBrandGuideService>;
const holder = globalThis as typeof globalThis & { __peppypressBrandGuideFixture?: Service };
export function setFixtureBrandGuideService(service: Service) { holder.__peppypressBrandGuideFixture = service; }
export function getBrandGuideService(): Service {
  if (!holder.__peppypressBrandGuideFixture) throw new Error("Install the isolated brand-guide fixture first.");
  return holder.__peppypressBrandGuideFixture;
}
