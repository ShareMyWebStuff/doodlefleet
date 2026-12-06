import { Suspense } from "react";
import { notFound } from "next/navigation";
import { RefundsView } from "@/components/order-refunds/presentation";
import { getOrderRefundService } from "@/lib/order-refunds/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Buyer refunds | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; orderId: string; }>; searchParams: Promise<{ caseId?: string }> };
async function Refunds({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(), p = await params, query = await searchParams;
  const data = await (async () => { try { return await getOrderRefundService().detail(user, p.workspaceId, p.orderId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <RefundsView key={p.orderId} data={data} initialCaseId={query.caseId} />;
}
export default function OrderRefundPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening exact refund records...</p>}><Refunds {...props} /></Suspense>; }

