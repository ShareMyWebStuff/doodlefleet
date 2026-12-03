import { transactionGet } from "@/lib/transactions/http";
import { getTransactionService } from "@/lib/transactions/runtime";
type Context = { params: Promise<{ workspaceId: string; shopId: string; }> };
export async function GET(request: Request, context: Context) { return transactionGet(request, context, (user, p) => getTransactionService().grants(user, p.workspaceId, p.shopId)); }

