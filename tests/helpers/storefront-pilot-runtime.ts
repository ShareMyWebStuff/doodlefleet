import type { createStorefrontPilotService } from "../../lib/storefront-pilot/service";
let service: ReturnType<typeof createStorefrontPilotService> | null = null;
export function installStorefrontPilotFixture(value: ReturnType<typeof createStorefrontPilotService>) { service = value; }
export function getStorefrontPilotService() { if (!service) throw new Error("Install the isolated storefront fixture before calling its entry points."); return service; }
