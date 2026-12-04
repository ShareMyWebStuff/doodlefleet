import "server-only";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, type WorkspaceActor } from "@/lib/workspaces/access";
import { getTransactionService } from "@/lib/transactions/runtime";
export async function performanceWorkspaceChoices(actor: WorkspaceActor) {
  const permitted = await getTransactionService().navigation(actor);
  const workspaces = await listAccessibleWorkspaces(getDatabase(), actor);
  return workspaces.filter((workspace) => permitted.includes(workspace.id));
}
