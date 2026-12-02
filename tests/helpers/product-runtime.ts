import type { createProductService } from "../../lib/products/service";

type Service = ReturnType<typeof createProductService>;
const holder = globalThis as typeof globalThis & { __peppypressProductFixture?: Service };
export function setFixtureProductService(service: Service) { holder.__peppypressProductFixture = service; }
export function getProductService(): Service { if (!holder.__peppypressProductFixture) throw new Error("Install the product catalogue fixture first."); return holder.__peppypressProductFixture; }
