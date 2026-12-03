import { governanceGet } from "@/lib/governance/http";
import { getGovernanceService } from "@/lib/governance/runtime";
type Context = { params: Promise<{ workspaceId: string; eventKey: string }> };
export async function GET(request: Request, context: Context) {
  return governanceGet(request, context, (actor, p) => getGovernanceService().detail(actor, p.workspaceId, p.eventKey));
}
