import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { serviceInvoiceApiError } from "@/lib/service-invoices/http";
import { getServiceInvoiceService } from "@/lib/service-invoices/runtime";

export async function GET(request: Request) {
  try {
    const { user } = await requireSession(request.headers);
    const workspaceId = new URL(request.url).searchParams.get("workspace");
    return artworkJson(await getServiceInvoiceService().list(user, workspaceId ? { workspaceId } : {}));
  } catch (error) { return serviceInvoiceApiError(error); }
}
