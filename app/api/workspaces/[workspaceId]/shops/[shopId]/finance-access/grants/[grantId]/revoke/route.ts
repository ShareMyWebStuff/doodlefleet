import { transactionPost } from "@/lib/transactions/http";
import { getTransactionService } from "@/lib/transactions/runtime";
type Context = { params: Promise<{ workspaceId: string; shopId: string; grantId: string }> };
export async function POST(request: Request, context: Context) {
  return transactionPost(request, context, (user, p, input) => getTransactionService().revoke(user, p.workspaceId, p.shopId, { ...Object(input), grantId: p.grantId }));
}
