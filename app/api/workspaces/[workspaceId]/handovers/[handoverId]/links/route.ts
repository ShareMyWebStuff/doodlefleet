import { handoverPost } from "@/lib/handover/http";
import { getHandoverService } from "@/lib/handover/runtime";
type Context = { params: Promise<{ workspaceId: string; handoverId: string }> };
export async function POST(request: Request, context: Context) { return handoverPost(request, context, (actor, p, input) => getHandoverService().issueLink(actor, p.workspaceId, p.handoverId, input)); }
