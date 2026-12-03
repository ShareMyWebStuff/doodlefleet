import { handoverPost } from "@/lib/handover/http";
import { getHandoverService } from "@/lib/handover/runtime";
type Context = { params: Promise<{ workspaceId: string }> };
export async function POST(request: Request, context: Context) { return handoverPost(request, context, (actor, p, input) => getHandoverService().grant(actor, p.workspaceId, input)); }
