import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ReplacementReviewView } from "@/components/customer-cases/presentation";
import { getCustomerCaseService } from "@/lib/customer-cases/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Review replacement proposal | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; caseId: string; revisionId: string }>; searchParams: Promise<{ deskReturnTo?: string | string[] }> };
async function Review({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, caseId, revisionId } = await params;
  const data = await (async () => { try { const service = getCustomerCaseService(), review = await service.replacementReview(user, workspaceId, caseId, revisionId); return { review, approvers: review.canAuthorize ? (await service.options(user, workspaceId, { shopId: review.snapshot.source.shopId })).approvers : [] }; } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <ReplacementReviewView deskReturnTo={(await searchParams).deskReturnTo} review={data.review} workspaceId={workspaceId} approvers={data.approvers} />;
}
export default function CustomerReplacementReviewPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening the exact replacement proposal...</p>}><Review {...props} /></Suspense>; }
