import "server-only";
import { getDatabase } from "@/lib/db";
import { WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { getOrderCancellationAccess } from "./access";
export async function canManageOrderCancellations(actor: WorkspaceActor, workspaceId: string, orderId: string) {
  try { await getDatabase().$transaction((tx) => getOrderCancellationAccess(tx, actor, workspaceId, orderId)); return true; }
  catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) return false; throw error; }
}
