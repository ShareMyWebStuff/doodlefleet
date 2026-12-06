import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PerformanceReviewDetailView } from "@/components/performance-reviews/presentation";
import { getPerformanceReviewService } from "@/lib/performance-reviews/runtime";
import { performanceWorkspaceChoices } from "@/lib/performance-reviews/pages";
import { PerformanceReviewError } from "@/lib/performance-reviews/workflow-policy";
import { PerformanceMetricsError } from "@/lib/performance-reviews/policy";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
export const metadata = { title: "Monthly performance report | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; reviewId: string; version: string }> };
async function Review({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, reviewId, version } = await params;
  const [data, choices] = await (async () => { try { return await Promise.all([getPerformanceReviewService().version(user, workspaceId, reviewId, Number(version)), performanceWorkspaceChoices(user)]);
  } catch (error) { if (error instanceof WorkspaceAccessError || error instanceof PerformanceReviewError || error instanceof PerformanceMetricsError) { if ([400, 403, 404].includes(error.status)) notFound(); } throw error; } })();
  return <PerformanceReviewDetailView data={data} choices={choices} />;
}
export default function ReviewPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening the saved performance report...</p>}><Review {...props} /></Suspense>; }
