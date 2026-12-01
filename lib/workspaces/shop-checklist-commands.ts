import "server-only";

import { WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { getShopChecklistService } from "@/lib/workspaces/shop-checklist-runtime";

export type ShopChecklistCommand = "save" | "complete" | "reopen" | "decide";
const allowed: Record<ShopChecklistCommand, readonly string[]> = {
  save: ["revision", "details", "externalService", "externalUrl", "reviewerId"],
  complete: ["revision", "disposition", "completionDate", "evidenceReference", "notApplicableReason"],
  reopen: ["revision"],
  decide: ["version", "decision", "comments"],
};
export function shopChecklistCommand(value: unknown): ShopChecklistCommand {
  if (typeof value !== "string" || !Object.hasOwn(allowed, value)) throw new WorkspaceAccessError(400, "Choose a supported shop checklist action.");
  return value as ShopChecklistCommand;
}
export async function executeShopChecklistCommand(actor: WorkspaceActor, workspaceId: string, shopId: string, itemId: string, input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new WorkspaceAccessError(400, "Provide a checklist action.");
  const object = input as Record<string, unknown>;
  const action = shopChecklistCommand(object.action);
  if (Object.keys(object).some((key) => key !== "action" && !allowed[action].includes(key))) throw new WorkspaceAccessError(400, "Provide only the fields for this checklist action.");
  const payload = Object.fromEntries(allowed[action].filter((key) => Object.hasOwn(object, key)).map((key) => [key, object[key]]));
  const service = getShopChecklistService();
  switch (action) {
    case "save": return service.save(actor, workspaceId, shopId, itemId, payload);
    case "complete": return service.complete(actor, workspaceId, shopId, itemId, payload);
    case "reopen": return service.reopen(actor, workspaceId, shopId, itemId, payload);
    case "decide": return service.decide(actor, workspaceId, shopId, itemId, payload);
  }
}
