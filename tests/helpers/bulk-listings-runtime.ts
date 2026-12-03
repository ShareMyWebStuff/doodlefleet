import type { createBulkListingService } from "../../lib/bulk-listings/service";

let service: ReturnType<typeof createBulkListingService> | undefined;
export function setFixtureBulkListingService(value: ReturnType<typeof createBulkListingService>) { service = value; }
export function getBulkListingService() { if (!service) throw new Error("Install the isolated bulk listing fixture first."); return service; }
