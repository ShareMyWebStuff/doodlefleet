import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PerformanceReviewListView } from "@/components/performance-reviews/presentation";
import { getPerformanceReviewService } from "@/lib/performance-reviews/runtime";
import { performanceWorkspaceChoices } from "@/lib/performance-reviews/pages";
import { PerformanceReviewError } from "@/lib/performance-reviews/workflow-policy";
import { PerformanceMetricsError } from "@/lib/performance-reviews/policy";
import { transactionReportDate } from "@/lib/transactions/report-policy";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
export const metadata = { title: "Performance review | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Reviews({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId } = await params, query = await searchParams;
  if (Array.isArray(query.shopId) || Array.isArray(query.month)) notFound();
  const filters = { ...(query.shopId ? { shopId: query.shopId } : {}), ...(query.month ? { month: query.month } : {}) };
  const [data, options, choices] = await (async () => { try { return await Promise.all([getPerformanceReviewService().list(user, workspaceId, filters), getPerformanceReviewService().options(user, workspaceId), performanceWorkspaceChoices(user)]);
  } catch (error) { if (error instanceof WorkspaceAccessError || error instanceof PerformanceReviewError || error instanceof PerformanceMetricsError) { if ([400, 403, 404].includes(error.status)) notFound(); } throw error; } })();
  return <PerformanceReviewListView data={data} options={options} choices={choices} filters={filters} defaultMonth={filters.month ?? transactionReportDate(new Date()).slice(0, 7)} />;
}
export default function PerformanceReviewsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening monthly performance reviews...</p>}><Reviews {...props} /></Suspense>; }
