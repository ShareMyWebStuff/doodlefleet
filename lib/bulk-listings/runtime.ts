import "server-only";
import { getDatabase } from "@/lib/db";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";
import type { EtsySyncWithSession } from "@/lib/etsy-sync/policy";
import { createBulkListingService } from "./service";
import { createBulkRemoteAdapter } from "./remote";

const withSession: EtsySyncWithSession = (actor, workspaceId, shopId, expected, work, guard) => getEtsyConnectionService().withSyncSession(actor, workspaceId, shopId, expected, work, guard);

export function getBulkListingService() {
  const database = getDatabase();
  return createBulkListingService({ database, remote: createBulkRemoteAdapter({ database, withSession, checkConnection: (actor, workspaceId, shopId) => getEtsyConnectionService().assertSyncAllowed(actor, workspaceId, shopId) }) });
}
