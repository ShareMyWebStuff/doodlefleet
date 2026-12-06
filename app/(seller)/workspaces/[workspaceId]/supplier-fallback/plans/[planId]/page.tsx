import { Suspense } from "react";
import { PlanEditor } from "@/components/supplier-fallback/workspace";
import { FallbackPageShell } from "@/components/supplier-fallback/page-shell";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { supplierPageData } from "@/lib/suppliers/pages";
import { getSupplierFallbackService } from "@/lib/supplier-fallback/runtime";
export const metadata = { title: "Scoped fallback plan | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; planId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, planId } = await params;
  const data = await supplierPageData(() => getSupplierFallbackService().getPlan(user, workspaceId, planId));
  return <FallbackPageShell workspaceId={workspaceId} workspaceName={data.workspace.name} title={"Scoped fallback plan" + " / " + data.shop.name + " / " + data.plan.sku}><PlanEditor key={`${workspaceId}:${planId}`} initial={data} workspaceId={workspaceId} /></FallbackPageShell>;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading supplier assessment and fallback...</p>}><Content {...props} /></Suspense>; }
