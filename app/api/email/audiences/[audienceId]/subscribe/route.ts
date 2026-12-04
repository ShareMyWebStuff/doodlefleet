import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getMarketingEmailService } from "@/lib/marketing-email/runtime";
import { marketingEmailApiError } from "@/lib/marketing-email/http";
type Context = { params: Promise<{ audienceId: string }> };
export async function POST(request: Request, context: Context) {
  try { requireSameOrigin(request); const { audienceId } = await context.params; return artworkJson(await getMarketingEmailService().subscribe(audienceId, await readJson(request, 16_384), request.headers)); }
  catch (error) { return marketingEmailApiError(error); }
}
