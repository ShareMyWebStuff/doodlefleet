import "server-only";
import type { WorkspaceActor } from "@/lib/workspaces/access";
import { supplierConnectionFields, SupplierConnectionValidationError } from "@/lib/supplier-connections/policy";
import { getSupplierConnectionService } from "@/lib/supplier-connections/runtime";

const fields = {
  connect: ["accountReference", "apiKey", "requestKey"],
  check: [],
  disconnect: [],
  save: ["expectedVersion", "connectionId", "submissionOwner", "paymentOwner", "paymentMode", "fallbackOwnerId", "submissionRoute", "directForwarding"],
  confirm_routing: ["expectedVersion", "reference", "checkedAt"],
  record_funding: ["expectedVersion", "status", "reference", "checkedAt", "expiresAt", "autoPayment"],
} as const;
export async function executeSupplierConnectionCommand(actor: WorkspaceActor, workspaceId: string, shopId: string, value: unknown) {
  const action = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).action : null;
  if (typeof action !== "string" || !Object.hasOwn(fields, action)) throw new SupplierConnectionValidationError("action", "Choose a supported supplier connection action.");
  const command = action as keyof typeof fields;
  const data = supplierConnectionFields(value, ["action", ...fields[command]]);
  const { action: _action, ...input } = data; void _action;
  const service = getSupplierConnectionService();
  switch (command) {
    case "connect": return service.connect(actor, workspaceId, shopId, input);
    case "check": return service.check(actor, workspaceId, shopId);
    case "disconnect": return service.disconnect(actor, workspaceId, shopId);
    case "save": return service.saveShop(actor, workspaceId, shopId, input);
    case "confirm_routing": return service.confirmRouting(actor, workspaceId, shopId, input);
    case "record_funding": return service.recordFunding(actor, workspaceId, shopId, input);
  }
}
