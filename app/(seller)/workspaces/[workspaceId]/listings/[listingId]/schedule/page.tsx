import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ScheduleListingView } from "@/components/scheduled-listings/presentation";
import { getScheduledListingService } from "@/lib/scheduled-listings/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Scheduled listing update | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; listingId: string }> };
async function Scheduled({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, listingId } = await params;
  const data = await (async () => { try { return await getScheduledListingService().forListing(user, workspaceId, listingId); } catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <ScheduleListingView data={data} />;
}
export default function ScheduledPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading the saved schedule...</p>}><Scheduled {...props} /></Suspense>; }
