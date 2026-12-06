import { Suspense } from "react";
import { notFound } from "next/navigation";
import { OperationalAlertView } from "@/components/operational-alerts/presentation";
import { getOperationalAlertService } from "@/lib/operational-alerts/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Operational alert | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; alertId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, alertId } = await params;
  const data = await (async () => { try { return await getOperationalAlertService().detail(user, workspaceId, alertId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <OperationalAlertView data={data} />;
}
export default function OperationalAlertPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Checking this alert and its source access...</p>}><Content {...props} /></Suspense>; }
