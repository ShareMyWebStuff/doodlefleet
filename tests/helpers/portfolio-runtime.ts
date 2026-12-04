import type { createPortfolioService } from "../../lib/portfolio/service";
type Service = ReturnType<typeof createPortfolioService>;
const holder = globalThis as typeof globalThis & { __peppypressPortfolioFixture?: Service };
export function setFixturePortfolioService(service: Service) { holder.__peppypressPortfolioFixture = service; }
export function getPortfolioService(): Service { if (!holder.__peppypressPortfolioFixture) throw new Error("Install the isolated portfolio fixture first."); return holder.__peppypressPortfolioFixture; }
