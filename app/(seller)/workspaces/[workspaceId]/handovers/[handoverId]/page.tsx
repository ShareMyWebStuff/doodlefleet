import { Suspense } from "react";
import { notFound } from "next/navigation";
import { HandoverDetailView } from "@/components/handover/presentation";
import { getHandoverService } from "@/lib/handover/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Handover package | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; handoverId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, handoverId } = await params;
  const data = await (async () => { try { return await getHandoverService().detail(user, workspaceId, handoverId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <HandoverDetailView data={data} />;
}
export default function HandoverDetailPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading the saved package...</p>}><Content {...props} /></Suspense>; }
