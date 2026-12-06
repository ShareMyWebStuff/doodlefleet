import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ActivityDetailView } from "@/components/governance/presentation";
import { getGovernanceService } from "@/lib/governance/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Activity record | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; eventKey: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, eventKey } = await params;
  const data = await (async () => { try { return await getGovernanceService().detail(user, workspaceId, eventKey); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <ActivityDetailView data={data} />;
}
export default function ActivityDetailPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading the activity record...</p>}><Content {...props} /></Suspense>; }
