import "server-only";

import { WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { getShopSetupService } from "@/lib/workspaces/shop-setup-runtime";

export type ShopSetupCommand = "save" | "confirm" | "review";
const allowed: Record<ShopSetupCommand, readonly string[]> = {
  save: ["revision", "channel", "content"],
  confirm: ["requestKey", "group", "fingerprint", "confirmationDate", "reference"],
  review: ["requestKey", "fingerprint", "device", "shopUrl", "reviewDate", "outcome", "issues", "nextAction", "followUpToId"],
};
export function shopSetupCommand(value: unknown): ShopSetupCommand {
  if (typeof value !== "string" || !Object.hasOwn(allowed, value)) throw new WorkspaceAccessError(400, "Choose a supported shop setup action.");
  return value as ShopSetupCommand;
}
export async function executeShopSetupCommand(actor: WorkspaceActor, workspaceId: string, shopId: string, input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new WorkspaceAccessError(400, "Provide a shop setup action.");
  const object = input as Record<string, unknown>;
  const action = shopSetupCommand(object.action);
  if (Object.keys(object).some((key) => key !== "action" && !allowed[action].includes(key))) throw new WorkspaceAccessError(400, "Provide only the fields for this shop setup action.");
  const payload = Object.fromEntries(allowed[action].filter((key) => Object.hasOwn(object, key)).map((key) => [key, object[key]]));
  const service = getShopSetupService();
  switch (action) {
    case "save": return service.save(actor, workspaceId, shopId, payload);
    case "confirm": return service.confirm(actor, workspaceId, shopId, payload);
    case "review": return service.review(actor, workspaceId, shopId, payload);
  }
}
