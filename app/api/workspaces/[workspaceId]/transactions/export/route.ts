import { transactionExport } from "@/lib/transactions/report-http";

type Context = { params: Promise<{ workspaceId: string }> };
export async function GET(request: Request, context: Context) {
  return transactionExport(request, context);
}
