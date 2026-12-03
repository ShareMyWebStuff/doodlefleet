import { governancePost } from "@/lib/governance/http";
import { getGovernanceService } from "@/lib/governance/runtime";
type Context = { params: Promise<{ workspaceId: string }> };
export async function POST(request: Request, context: Context) {
  return governancePost(request, context, (actor, p, input) => getGovernanceService().savePolicy(actor, p.workspaceId, input));
}
