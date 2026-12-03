import { transactionGet, transactionPost } from "@/lib/transactions/http";
import { getTransactionService } from "@/lib/transactions/runtime";
type Context = { params: Promise<{ workspaceId: string;  }> };
export async function GET(request: Request, context: Context) { return transactionGet(request, context, (user, p) => getTransactionService().list(user, p.workspaceId, Object.fromEntries(new URL(request.url).searchParams))); }
export async function POST(request: Request, context: Context) { return transactionPost(request, context, (user, p, input) => getTransactionService().record(user, p.workspaceId, input)); }

