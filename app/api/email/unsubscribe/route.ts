import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { getMarketingEmailService } from "@/lib/marketing-email/runtime";
import { marketingEmailApiError } from "@/lib/marketing-email/http";
export async function POST(request: Request) {
  try { requireSameOrigin(request); const body = await readJson(request, 4096);
    return artworkJson(await getMarketingEmailService().unsubscribe(body));
  } catch (error) { return marketingEmailApiError(error); }
}
