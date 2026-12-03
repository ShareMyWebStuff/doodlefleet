import { governanceGet } from "@/lib/governance/http";
import { getGovernanceService } from "@/lib/governance/runtime";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  return governanceGet(request, context, (actor, p) => getGovernanceService().list(actor, p.workspaceId, Object.fromEntries(new URL(request.url).searchParams)));
}
