import "server-only";
import { requireSession } from "@/lib/auth/session";
import { workspaceApiError } from "@/lib/workspaces/http";
import { getTransactionService } from "./runtime";
import { reportCsv } from "./report-policy";
import { TransactionError } from "./policy";

/** Reject duplicate filter keys rather than interpreting a different selection
 * on the screen and in a direct download request. */
export function transactionReportQuery(request: Request): Record<string, string> {
  const params = new URL(request.url).searchParams;
  const filters: Record<string, string> = {};
  for (const [key, value] of params) {
    if (Object.hasOwn(filters, key)) throw new TransactionError(key, "Choose one value for each report filter.");
    filters[key] = value;
  }
  return filters;
}

export async function transactionExport(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  try {
    const { user } = await requireSession(request.headers);
    const { workspaceId } = await context.params;
    const report = await getTransactionService().report(user, workspaceId, transactionReportQuery(request), { allRows: true });
    const csv = reportCsv(report);
    const filename = `doodlefleet-transactions-${report.range.startDate}-${report.range.endDate}.csv`;
    return new Response(csv, { headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      Vary: "Cookie",
    } });
  } catch (error) { return workspaceApiError(error); }
}
