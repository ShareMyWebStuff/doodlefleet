import type { createMarketingEmailService } from "../../lib/marketing-email/service";
type Service = ReturnType<typeof createMarketingEmailService>;
const holder = globalThis as typeof globalThis & { __peppypressMarketingEmailFixture?: Service };
export function setFixtureMarketingEmailService(service: Service) { holder.__peppypressMarketingEmailFixture = service; }
export function getMarketingEmailService(): Service { if (!holder.__peppypressMarketingEmailFixture) throw new Error("Install the isolated marketing-email fixture first."); return holder.__peppypressMarketingEmailFixture; }
