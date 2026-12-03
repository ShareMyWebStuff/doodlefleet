import { governanceGet } from "@/lib/governance/http";
import { getGovernanceService } from "@/lib/governance/runtime";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  return governanceGet(request, context, (actor, p) => getGovernanceService().retention(actor, p.workspaceId));
}
