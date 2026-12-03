import { handoverGet, handoverPost } from "@/lib/handover/http";
import { getHandoverService } from "@/lib/handover/runtime";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) { return handoverGet(request, context, (actor, p) => getHandoverService().review(actor, p.workspaceId)); }
export async function POST(request: Request, context: Context) { return handoverPost(request, context, (actor, p, input) => getHandoverService().create(actor, p.workspaceId, input)); }
