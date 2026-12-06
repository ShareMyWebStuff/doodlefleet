import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ScheduledDetailView } from "@/components/scheduled-listings/presentation";
import { getScheduledListingService } from "@/lib/scheduled-listings/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Scheduled listing update | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; scheduleId: string }> };
async function Scheduled({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, scheduleId } = await params;
  const data = await (async () => { try { return await getScheduledListingService().get(user, workspaceId, scheduleId); } catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <ScheduledDetailView data={data} />;
}
export default function ScheduledPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading the saved schedule...</p>}><Scheduled {...props} /></Suspense>; }
