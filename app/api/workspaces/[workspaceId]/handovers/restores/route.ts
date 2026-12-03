import { handoverGet } from "@/lib/handover/http";
import { getRestoreService } from "@/lib/restore/runtime";
type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) { return handoverGet(request, context, (actor, p) => getRestoreService().history(actor, p.workspaceId)); }
