import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getMarketingEmailService } from "@/lib/marketing-email/runtime";
import { marketingEmailApiError } from "@/lib/marketing-email/http";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
export async function POST(request: Request) {
  try { requireSameOrigin(request); const body = await readJson(request, 4096);
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => key !== "token") || typeof (body as { token?: unknown }).token !== "string") throw new WorkspaceAccessError(400, "Provide this email link to inspect its permission.");
    return artworkJson(await getMarketingEmailService().viewConfirmation((body as { token: string }).token));
  } catch (error) { return marketingEmailApiError(error); }
}
