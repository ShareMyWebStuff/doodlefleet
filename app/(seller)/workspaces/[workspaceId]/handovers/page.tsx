import { Suspense } from "react";
import { notFound } from "next/navigation";
import { HandoverReviewView } from "@/components/handover/presentation";
import { getHandoverService } from "@/lib/handover/runtime";
import { getRestoreService } from "@/lib/restore/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Exports and handover | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId } = await params;
  const data = await (async () => { try {
    const review = await getHandoverService().review(user, workspaceId);
    const restores = await getRestoreService().history(user, workspaceId);
    return { review, restores };
  } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <HandoverReviewView data={data.review} restores={data.restores} />;
}
export default function HandoverReviewPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Reviewing this workspace for handover...</p>}><Content {...props} /></Suspense>; }
