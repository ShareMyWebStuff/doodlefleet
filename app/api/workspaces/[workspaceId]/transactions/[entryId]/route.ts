import { transactionGet } from "@/lib/transactions/http";
import { getTransactionService } from "@/lib/transactions/runtime";
type Context = { params: Promise<{ workspaceId: string; entryId: string; }> };
export async function GET(request: Request, context: Context) { return transactionGet(request, context, (user, p) => getTransactionService().detail(user, p.workspaceId, p.entryId, { orderReference: new URL(request.url).searchParams.get("orderReference") ?? undefined })); }

