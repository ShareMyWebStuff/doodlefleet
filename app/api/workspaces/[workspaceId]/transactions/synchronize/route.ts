import { transactionPost } from "@/lib/transactions/http";
import { getTransactionService } from "@/lib/transactions/runtime";
type Context = { params: Promise<{ workspaceId: string;  }> };
export async function POST(request: Request, context: Context) { return transactionPost(request, context, (user, p, input) => getTransactionService().synchronize(user, p.workspaceId, input)); }

