import "server-only";
import { getDatabase } from "@/lib/db";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";
import { createEtsyImportService } from "@/lib/etsy-imports/service";
import { createEtsyCatalogueService } from "@/lib/etsy-imports/catalogue";

export function getEtsyCatalogueService() {
  const database = getDatabase();
  return createEtsyCatalogueService({
    database,
    checkRead: (actor, workspaceId, shopId) => getEtsyConnectionService().assertReadListingsAllowed(actor, workspaceId, shopId),
    readAccess: async (actor, workspaceId, shopId) => (await getEtsyConnectionService().get(actor, workspaceId, shopId)).listingAccess,
    preview: (actor, workspaceId, shopId, requestKey, onProgress) => createEtsyImportService({
      database,
      fetchListings: (person, workspace, shop) => getEtsyConnectionService().readListings(person, workspace, shop, { onProgress }),
      checkConnection: (person, workspace, shop) => getEtsyConnectionService().assertReadListingsAllowed(person, workspace, shop),
    }).preview(actor, workspaceId, { shopId, requestKey }),
  });
}
