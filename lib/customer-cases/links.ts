import "server-only";
import { getDatabase } from "@/lib/db";
import { WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { getCustomerCaseAccess } from "./access";
export async function canOpenShopCustomerCase(actor: WorkspaceActor, workspaceId: string, shopId: string) {
  try { await getDatabase().$transaction((tx) => getCustomerCaseAccess(tx, actor, workspaceId, shopId)); return true; }
  catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) return false; throw error; }
}
export function customerCaseCreateHref(workspaceId: string, source: { shopId: string; orderId?: string; lineId?: string; parcelId?: string }) {
  const query = new URLSearchParams(Object.entries(source).filter((entry): entry is [string, string] => Boolean(entry[1])));
  return `/workspaces/${workspaceId}/customer-cases/new?${query}`;
}
