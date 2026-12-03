import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkLink } from "@/components/artwork/presentation";
import { LaunchChecklistPresentation } from "@/components/launch-checklists/presentation";
import { getLaunchChecklistService } from "@/lib/launch-checklists/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Pilot launch sign-off | PeppyPress", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; pilotId: string }>; searchParams: Promise<{ listingId?: string }> };
async function Pilot({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId, pilotId } = await params;
  const data = await (async () => {
    try { return await getLaunchChecklistService().get(user, workspaceId, pilotId); }
    catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; }
  })();
  const requested = (await searchParams).listingId;
  const selectedListingId = data.pilot.entries.some((entry) => entry.listingId === requested) ? requested : undefined;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><div className="flex flex-wrap gap-5"><Link href={`/workspaces/${workspaceId}/launch-checklists`} prefetch={false} className={artworkLink}>Back to launch checklists</Link><Link href={`/workspaces/${workspaceId}/publishing`} prefetch={false} className={artworkLink}>Publishing queue</Link></div><h1 className="mt-4 text-3xl font-semibold">Pilot launch sign-off</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><LaunchChecklistPresentation data={data} selectedListingId={selectedListingId} /></main>;
}
export default function LaunchPilotPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading pilot evidence...</p>}><Pilot {...props} /></Suspense>; }
