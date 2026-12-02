import "server-only";
import { getDatabase } from "@/lib/db";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";
import { createEtsyImportService } from "@/lib/etsy-imports/service";

// Library metadata and stored previews remain usable without Etsy credentials.
// Only an actual provider read/confirmation constructs the credential adapter.
export function getEtsyImportService() {
  return createEtsyImportService({database:getDatabase(),fetchListings:(actor,workspaceId,shopId)=>getEtsyConnectionService().readListings(actor,workspaceId,shopId),checkConnection:(actor,workspaceId,shopId)=>getEtsyConnectionService().assertReadListingsAllowed(actor,workspaceId,shopId)});
}
