import type { createScheduledListingService } from "../../lib/scheduled-listings/service";

let service: ReturnType<typeof createScheduledListingService> | undefined;
export function setFixtureScheduledListingService(value: ReturnType<typeof createScheduledListingService>) { service = value; }
export function getScheduledListingService() { if (!service) throw new Error("The scheduling fixture service has not been installed."); return service; }
