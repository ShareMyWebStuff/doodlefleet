import type { createMarketingEmailService } from "../../lib/marketing-email/service";
type Service = ReturnType<typeof createMarketingEmailService>;
const holder = globalThis as typeof globalThis & { __doodlefleetMarketingEmailFixture?: Service };
export function setFixtureMarketingEmailService(service: Service) { holder.__doodlefleetMarketingEmailFixture = service; }
export function getMarketingEmailService(): Service { if (!holder.__doodlefleetMarketingEmailFixture) throw new Error("Install the isolated marketing-email fixture first."); return holder.__doodlefleetMarketingEmailFixture; }
