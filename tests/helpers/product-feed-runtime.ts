import type { createProductFeedService } from "../../lib/product-feeds/service";

type Service = ReturnType<typeof createProductFeedService>;
const holder = globalThis as typeof globalThis & { __doodlefleetProductFeedFixture?: Service };
export function setFixtureProductFeedService(service: Service) { holder.__doodlefleetProductFeedFixture = service; }
export function getProductFeedService(): Service {
  if (!holder.__doodlefleetProductFeedFixture) throw new Error("Install the isolated product-feed fixture first.");
  return holder.__doodlefleetProductFeedFixture;
}
