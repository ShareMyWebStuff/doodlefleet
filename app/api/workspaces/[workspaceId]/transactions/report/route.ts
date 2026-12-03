import { transactionGet } from "@/lib/transactions/http";
import { getTransactionService } from "@/lib/transactions/runtime";
import { transactionReportQuery } from "@/lib/transactions/report-http";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  return transactionGet(request, context, (user, { workspaceId }) =>
    getTransactionService().report(user, workspaceId, transactionReportQuery(request)));
}
