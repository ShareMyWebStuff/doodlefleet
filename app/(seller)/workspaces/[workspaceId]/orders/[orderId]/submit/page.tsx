import { Suspense } from "react";
import { OrderTransactionSummary } from "@/components/transactions/order-summary";
import { OrderFinancialSummary } from "@/components/order-cancellations/order-summary";
import { notFound } from "next/navigation";
import { SupplierOrderReviewView } from "@/components/supplier-orders/review";
import { canOpenShopCustomerCase } from "@/lib/customer-cases/links";
import { getSupplierOrderService } from "@/lib/supplier-orders/runtime";
import { getSupplierTrackingService } from "@/lib/supplier-tracking/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Submit to PrintShrimp | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; orderId: string }> };
async function Review({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, orderId } = await params;
  const data = await (async () => { try { return await getSupplierOrderService().review(user, workspaceId, orderId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const tracking = data.intent?.supplierOrderId ? await getSupplierTrackingService().detail(user, workspaceId, orderId) : null;
  const canOpenCase = await canOpenShopCustomerCase(user, workspaceId, data.shopId);
  return <SupplierOrderReviewView data={data} tracking={tracking} canOpenCase={canOpenCase} financeSummary={<><OrderFinancialSummary actor={user} workspaceId={workspaceId} orderId={orderId} /><OrderTransactionSummary actor={user} workspaceId={workspaceId} orderId={orderId} /></>} />;
}
export default function SubmitSupplierOrderPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Checking supplier submission...</p>}><Review {...props} /></Suspense>; }
