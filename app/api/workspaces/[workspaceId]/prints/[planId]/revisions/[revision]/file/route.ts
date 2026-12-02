import { requireSession } from "@/lib/auth/session";
import { artworkApiError, artworkFileResponse } from "@/lib/artwork/http";
import { getPrintService } from "@/lib/prints/runtime";
type Context = { params: Promise<{ workspaceId: string; planId: string; revision: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, planId, revision } = await context.params; const query = new URL(request.url).searchParams; const file = await getPrintService().download(user, workspaceId, planId, { revision: Number(revision), purpose: query.get("purpose") ?? "full" }); return artworkFileResponse(file, query.get("download") === "1"); }
  catch (error) { return artworkApiError(error); }
}
