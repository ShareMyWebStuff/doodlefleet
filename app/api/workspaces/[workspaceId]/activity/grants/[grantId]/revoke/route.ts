import { governancePost } from "@/lib/governance/http";
import { getGovernanceService } from "@/lib/governance/runtime";
type Context = { params: Promise<{ workspaceId: string; grantId: string }> };
export async function POST(request: Request, context: Context) {
  return governancePost(request, context, (actor, p, input) => getGovernanceService().revoke(actor, p.workspaceId, { ...(input && typeof input === "object" ? input : {}), grantId: p.grantId }));
}
