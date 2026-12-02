import type { createEtsySyncService } from "../../lib/etsy-sync/service";

let service: ReturnType<typeof createEtsySyncService> | undefined;
export function setFixtureEtsySyncService(value: ReturnType<typeof createEtsySyncService>) { service = value; }
export function getEtsySyncService() { if (!service) throw new Error("The private Etsy sync fixture has not been installed."); return service; }
