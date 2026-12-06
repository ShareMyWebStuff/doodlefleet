import type { createProductService } from "../../lib/products/service";

type Service = ReturnType<typeof createProductService>;
const holder = globalThis as typeof globalThis & { __doodlefleetProductFixture?: Service };
export function setFixtureProductService(service: Service) { holder.__doodlefleetProductFixture = service; }
export function getProductService(): Service { if (!holder.__doodlefleetProductFixture) throw new Error("Install the product catalogue fixture first."); return holder.__doodlefleetProductFixture; }
