import type { createEtsyPublishingService } from "../../lib/etsy-publishing/service";

let service: ReturnType<typeof createEtsyPublishingService> | undefined;
export function setFixtureEtsyPublishingService(value: ReturnType<typeof createEtsyPublishingService>) { service = value; }
export function getEtsyPublishingService() { if (!service) throw new Error("The private Etsy publishing fixture has not been installed."); return service; }
