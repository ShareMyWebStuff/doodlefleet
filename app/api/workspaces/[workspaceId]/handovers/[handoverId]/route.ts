import { handoverGet } from "@/lib/handover/http";
import { getHandoverService } from "@/lib/handover/runtime";
type Context = { params: Promise<{ workspaceId: string; handoverId: string }> };
export async function GET(request: Request, context: Context) { return handoverGet(request, context, (actor, p) => getHandoverService().detail(actor, p.workspaceId, p.handoverId)); }
