import { artworkJson } from "@/lib/artwork/http";
import { getMarketingEmailService } from "@/lib/marketing-email/runtime";
import { marketingEmailApiError } from "@/lib/marketing-email/http";
type Context = { params: Promise<{ audienceId: string }> };
export async function GET(_request: Request, context: Context) {
  try { const { audienceId } = await context.params; return artworkJson(await getMarketingEmailService().getPublicAudience(audienceId)); }
  catch (error) { return marketingEmailApiError(error); }
}
