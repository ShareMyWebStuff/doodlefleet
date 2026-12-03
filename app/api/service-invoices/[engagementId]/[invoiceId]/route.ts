import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { serviceInvoiceApiError } from "@/lib/service-invoices/http";
import { getServiceInvoiceService } from "@/lib/service-invoices/runtime";

type Context = { params: Promise<{ engagementId: string; invoiceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { engagementId, invoiceId } = await context.params;
    return artworkJson(await getServiceInvoiceService().get(user, engagementId, invoiceId));
  } catch (error) { return serviceInvoiceApiError(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { engagementId, invoiceId } = await context.params;
    return artworkJson(await getServiceInvoiceService().save(user, engagementId, invoiceId, await readJson(request, 131_072)));
  } catch (error) { return serviceInvoiceApiError(error); }
}
