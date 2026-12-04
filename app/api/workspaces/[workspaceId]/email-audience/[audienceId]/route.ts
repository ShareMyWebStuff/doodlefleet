import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { getMarketingEmailService } from "@/lib/marketing-email/runtime";
import { marketingEmailApiError } from "@/lib/marketing-email/http";

type Context = { params: Promise<{ workspaceId: string; audienceId: string }> };
export async function GET(request: Request, context: Context) {
  try { const { user } = await requireSession(request.headers); const { workspaceId, audienceId } = await context.params;
    return artworkJson(await getMarketingEmailService().getAudience(user, workspaceId, audienceId));
  } catch (error) { return marketingEmailApiError(error); }
}
