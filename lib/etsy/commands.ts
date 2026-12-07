import "server-only";

import { WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { getEtsyConnectionService } from "@/lib/etsy/runtime";

export type EtsyConnectionCommand = "start" | "start_listing_reads" | "start_listing_writes" | "start_listing_delete" | "start_orders" | "start_dispatch" | "confirm" | "check" | "disconnect";
const allowed: Record<EtsyConnectionCommand, readonly string[]> = { start: [], start_listing_reads: [], start_listing_writes: [], start_listing_delete: [], start_orders: [], start_dispatch: [], confirm: ["attemptId"], check: [], disconnect: [] };
export function etsyConnectionCommand(value: unknown): EtsyConnectionCommand {
  if (typeof value !== "string" || !Object.hasOwn(allowed, value)) throw new WorkspaceAccessError(400, "Choose a supported connection action.");
  return value as EtsyConnectionCommand;
}
export async function executeEtsyConnectionCommand(actor: WorkspaceActor, sessionId: string, workspaceId: string, shopId: string, input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new WorkspaceAccessError(400, "Provide a connection action.");
  const object = input as Record<string, unknown>;
  const action = etsyConnectionCommand(object.action);
  if (Object.keys(object).some((key) => key !== "action" && !allowed[action].includes(key))) throw new WorkspaceAccessError(400, "Provide only the fields for this connection action.");
  const service = getEtsyConnectionService();
  switch (action) {
    case "start": return service.start(actor, workspaceId, shopId, sessionId);
    case "start_listing_reads": return service.startListingReadConsent(actor, workspaceId, shopId, sessionId);
    case "start_listing_writes": return service.startListingWriteConsent(actor, workspaceId, shopId, sessionId);
    case "start_listing_delete": return service.startListingDeleteConsent(actor, workspaceId, shopId, sessionId);
    case "start_orders": return service.startReceiptConsent(actor, workspaceId, shopId, sessionId);
    case "start_dispatch": return service.startDispatchConsent(actor, workspaceId, shopId, sessionId);
    case "confirm": {
      const result = await service.confirm(actor, workspaceId, shopId, sessionId, { attemptId: object.attemptId });
      if (result.connection.status === "connected" && result.listingAccess.canRead) {
        const { getEtsyCatalogueService } = await import("@/lib/etsy-imports/catalogue-runtime");
        await getEtsyCatalogueService().ensure(actor, workspaceId, shopId);
      }
      return result;
    }
    case "check": return service.check(actor, workspaceId, shopId);
    case "disconnect": return service.disconnect(actor, workspaceId, shopId);
  }
}
