import { Suspense } from "react";
import { FallbackOrderEditor } from "@/components/supplier-fallback/order";
import { FallbackPageShell } from "@/components/supplier-fallback/page-shell";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { supplierPageData } from "@/lib/suppliers/pages";
import { getSupplierFallbackService } from "@/lib/supplier-fallback/runtime";
export const metadata = { title: "Disruption and authorised fallback | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; orderId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, orderId } = await params;
  const data = await supplierPageData(() => getSupplierFallbackService().orderPreview(user, workspaceId, orderId));
  return <FallbackPageShell workspaceId={workspaceId} workspaceName={data.workspace.name} title={"Disruption and authorised fallback" + " / " + data.order.shopName + " / " + data.order.reference} orderId={orderId}><FallbackOrderEditor key={`${workspaceId}:${orderId}`} initial={data} workspaceId={workspaceId} /></FallbackPageShell>;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading supplier assessment and fallback...</p>}><Content {...props} /></Suspense>; }
