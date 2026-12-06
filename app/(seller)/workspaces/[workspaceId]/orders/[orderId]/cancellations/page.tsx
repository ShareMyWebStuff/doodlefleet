import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CancellationView } from "@/components/order-cancellations/presentation";
import { getOrderCancellationService } from "@/lib/order-cancellations/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Cancellation and supplier stop | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; orderId: string }>; searchParams: Promise<{ caseId?: string }> };
async function Cancellations({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, orderId } = await params, query = await searchParams;
  const data = await (async () => { try { return await getOrderCancellationService().detail(user, workspaceId, orderId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <CancellationView key={orderId} data={data} initialCaseId={query.caseId} />;
}
export default function OrderCancellationsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Checking cancellation records...</p>}><Cancellations {...props} /></Suspense>; }
