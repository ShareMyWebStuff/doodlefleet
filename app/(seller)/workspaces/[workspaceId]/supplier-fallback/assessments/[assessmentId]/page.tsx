import { Suspense } from "react";
import { AssessmentEditor } from "@/components/supplier-fallback/workspace";
import { FallbackPageShell } from "@/components/supplier-fallback/page-shell";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { supplierPageData } from "@/lib/suppliers/pages";
import { getSupplierFallbackService } from "@/lib/supplier-fallback/runtime";
export const metadata = { title: "Candidate assessment | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; assessmentId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, assessmentId } = await params;
  const data = await supplierPageData(() => getSupplierFallbackService().getAssessment(user, workspaceId, assessmentId));
  return <FallbackPageShell workspaceId={workspaceId} workspaceName={data.workspace.name} title={"Candidate assessment"}><AssessmentEditor key={`${workspaceId}:${assessmentId}`} initial={data} workspaceId={workspaceId} /></FallbackPageShell>;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading supplier assessment and fallback...</p>}><Content {...props} /></Suspense>; }
