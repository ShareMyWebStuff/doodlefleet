import type { createPortfolioService } from "../../lib/portfolio/service";
type Service = ReturnType<typeof createPortfolioService>;
const holder = globalThis as typeof globalThis & { __doodlefleetPortfolioFixture?: Service };
export function setFixturePortfolioService(service: Service) { holder.__doodlefleetPortfolioFixture = service; }
export function getPortfolioService(): Service { if (!holder.__doodlefleetPortfolioFixture) throw new Error("Install the isolated portfolio fixture first."); return holder.__doodlefleetPortfolioFixture; }
