import { handoverGet, handoverPost } from "@/lib/handover/http";
import { getHandoverService } from "@/lib/handover/runtime";
type Context = { params: Promise<{ workspaceId: string; handoverId: string }> };
export async function GET(request: Request, context: Context) { return handoverGet(request, context, (actor, p) => getHandoverService().closurePreview(actor, p.workspaceId, p.handoverId)); }
export async function POST(request: Request, context: Context) { return handoverPost(request, context, (actor, p, input) => getHandoverService().close(actor, p.workspaceId, p.handoverId, input)); }
