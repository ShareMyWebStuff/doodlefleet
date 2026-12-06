import { Suspense } from "react";
import { FallbackIndex } from "@/components/supplier-fallback/workspace";
import { FallbackPageShell } from "@/components/supplier-fallback/page-shell";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { supplierPageData } from "@/lib/suppliers/pages";
import { getSupplierFallbackService } from "@/lib/supplier-fallback/runtime";
export const metadata = { title: "Additional suppliers and sales channels | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const data = await supplierPageData(() => getSupplierFallbackService().list(user, workspaceId));
  return <FallbackPageShell workspaceId={workspaceId} workspaceName={data.workspace.name} title={"Additional suppliers and sales channels"}><FallbackIndex key={`${workspaceId}:index`} initial={data} workspaceId={workspaceId} /></FallbackPageShell>;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading supplier assessment and fallback...</p>}><Content {...props} /></Suspense>; }
