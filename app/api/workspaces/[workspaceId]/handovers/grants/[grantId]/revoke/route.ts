import { handoverPost } from "@/lib/handover/http";
import { getHandoverService } from "@/lib/handover/runtime";
type Context = { params: Promise<{ workspaceId: string; grantId: string }> };
export async function POST(request: Request, context: Context) { return handoverPost(request, context, (actor, p, input) => getHandoverService().revokeGrant(actor, p.workspaceId, { ...(input && typeof input === "object" ? input : {}), grantId: p.grantId })); }
