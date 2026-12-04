import "server-only";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, type WorkspaceActor } from "@/lib/workspaces/access";
import { getPortfolioService } from "./runtime";
export async function portfolioWorkspaceChoices(actor: WorkspaceActor) {
  const ids = await getPortfolioService().navigation(actor);
  return (await listAccessibleWorkspaces(getDatabase(), actor)).filter((workspace) => ids.includes(workspace.id));
}
