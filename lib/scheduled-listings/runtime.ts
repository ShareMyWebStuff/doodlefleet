import "server-only";
import { getDatabase } from "@/lib/db";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";
import { createScheduledListingService } from "./service";
export function getScheduledListingService() {
  return createScheduledListingService({ database: getDatabase(), withSession: (actor, workspaceId, shopId, expected, work, guard) => getEtsyConnectionService().withSyncSession(actor, workspaceId, shopId, expected, work, guard), checkConnection: (actor, workspaceId, shopId) => getEtsyConnectionService().assertSyncAllowed(actor, workspaceId, shopId) });
}
