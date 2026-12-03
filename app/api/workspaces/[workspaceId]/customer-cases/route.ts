import { requireSession } from "@/lib/auth/session";
import { artworkJson } from "@/lib/artwork/http";
import { customerCaseApiError } from "@/lib/customer-cases/http";
import { getCustomerCaseService } from "@/lib/customer-cases/runtime";
import { readJson, requireSameOrigin } from "@/lib/data/http";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId } = await context.params;
    const input = Object.fromEntries(new URL(request.url).searchParams);
    return artworkJson(await getCustomerCaseService().list(user, workspaceId, input));
  } catch (error) { return customerCaseApiError(error); }
}

export async function POST(request: Request, context: Context) {
  try {
    const { user } = await requireSession(request.headers);
    requireSameOrigin(request);
    const { workspaceId } = await context.params;
    const input = await readJson(request, 32_768);
    return artworkJson(await getCustomerCaseService().create(user, workspaceId, input), 201);
  } catch (error) { return customerCaseApiError(error); }
}

