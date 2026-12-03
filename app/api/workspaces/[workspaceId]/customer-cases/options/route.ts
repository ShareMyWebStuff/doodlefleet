import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { customerCaseApiError } from "@/lib/customer-cases/http";
import { getCustomerCaseService } from "@/lib/customer-cases/runtime";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId } = await context.params;
    const input = Object.fromEntries(new URL(request.url).searchParams);
    return artworkJson(await getCustomerCaseService().options(user, workspaceId, input));
  } catch (error) { return customerCaseApiError(error); }
}

