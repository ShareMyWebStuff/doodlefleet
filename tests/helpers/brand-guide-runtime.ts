import type { createBrandGuideService } from "../../lib/brand-guides/service";
type Service = ReturnType<typeof createBrandGuideService>;
const holder = globalThis as typeof globalThis & { __doodlefleetBrandGuideFixture?: Service };
export function setFixtureBrandGuideService(service: Service) { holder.__doodlefleetBrandGuideFixture = service; }
export function getBrandGuideService(): Service {
  if (!holder.__doodlefleetBrandGuideFixture) throw new Error("Install the isolated brand-guide fixture first.");
  return holder.__doodlefleetBrandGuideFixture;
}
