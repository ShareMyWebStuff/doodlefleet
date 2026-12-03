import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { readJson, requireSameOrigin } from "@/lib/data/http";
import { serviceInvoiceApiError } from "@/lib/service-invoices/http";
import { getServiceInvoiceService } from "@/lib/service-invoices/runtime";

type Context = { params: Promise<{ engagementId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    return artworkJson(await getServiceInvoiceService().engagement(user, (await context.params).engagementId));
  } catch (error) { return serviceInvoiceApiError(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    return artworkJson(await getServiceInvoiceService().create(user, (await context.params).engagementId, await readJson(request, 131_072)));
  } catch (error) { return serviceInvoiceApiError(error); }
}
