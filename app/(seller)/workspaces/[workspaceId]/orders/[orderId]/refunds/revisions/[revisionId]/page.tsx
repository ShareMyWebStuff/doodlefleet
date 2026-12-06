import { Suspense } from "react";
import { notFound } from "next/navigation";
import { RefundReviewView } from "@/components/order-refunds/presentation";
import { getOrderRefundService } from "@/lib/order-refunds/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Review buyer refund | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; orderId: string; revisionId: string; }>; searchParams: Promise<{ caseId?: string; deskReturnTo?: string | string[] }> };
async function Refunds({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(), p = await params;
  const data = await (async () => { try { return await getOrderRefundService().review(user, p.workspaceId, p.orderId, p.revisionId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <RefundReviewView deskReturnTo={(await searchParams).deskReturnTo} key={p.revisionId} data={data} />;
}
export default function OrderRefundPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening exact refund records...</p>}><Refunds {...props} /></Suspense>; }

