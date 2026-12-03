import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { serviceInvoiceApiError } from "@/lib/service-invoices/http";
import { getServiceInvoiceService } from "@/lib/service-invoices/runtime";

type Context = { params: Promise<{ engagementId: string }> };
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    return artworkJson(await getServiceInvoiceService().recordWork(user, (await context.params).engagementId, await readJson(request, 16_384)));
  } catch (error) { return serviceInvoiceApiError(error); }
}
