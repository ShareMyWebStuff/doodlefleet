import type { createProductFeedService } from "../../lib/product-feeds/service";

type Service = ReturnType<typeof createProductFeedService>;
const holder = globalThis as typeof globalThis & { __peppypressProductFeedFixture?: Service };
export function setFixtureProductFeedService(service: Service) { holder.__peppypressProductFeedFixture = service; }
export function getProductFeedService(): Service {
  if (!holder.__peppypressProductFeedFixture) throw new Error("Install the isolated product-feed fixture first.");
  return holder.__peppypressProductFeedFixture;
}
