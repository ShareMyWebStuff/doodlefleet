import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { CreateLaunchPilot } from "@/components/launch-checklists/forms";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { getLaunchChecklistService } from "@/lib/launch-checklists/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Launch checklist | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Checklists({ params }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId } = await params;
  const { data, workspaces } = await (async () => {
    try { return { data: await getLaunchChecklistService().list(user, workspaceId), workspaces: await listAccessibleWorkspaces(getDatabase(), user) }; }
    catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; }
  })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/publishing`} prefetch={false} className={artworkLink}>Back to the publishing queue</Link><h1 className="mt-4 text-3xl font-semibold">Launch checklist</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-sm">Check the live pilot, record its external order-to-tracking evidence and resolve critical defects before authorising a wider launch.</p><Link href={`/workspaces/${workspaceId}/ebay-pilots`} prefetch={false} className={artworkLink+" mt-3"}>eBay channel pilot and rollout evidence</Link><Link href={`/workspaces/${workspaceId}/storefront-pilots`} prefetch={false} className={artworkLink+" mt-3 ml-4"}>Shopify and owned storefront pilot</Link><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="launch-checklists" /><section className={artworkCard}><h2 className="text-xl font-semibold">Start a pilot for one shop</h2><CreateLaunchPilot data={data} /></section><section className={artworkCard + " mt-6"}><h2 className="text-xl font-semibold">Saved pilot selections</h2>{data.pilots.length ? <ul className="mt-4 divide-y">{data.pilots.map((pilot) => <li className="min-w-0 py-4" key={pilot.id}><Link href={`/workspaces/${workspaceId}/launch-checklists/${pilot.id}`} prefetch={false} className={artworkLink}>{pilot.shopName} · Pilot {pilot.number}</Link><p className="mt-2 text-sm">{pilot.entries.length} confirmed live listing{pilot.entries.length === 1 ? "" : "s"} · {pilot.isLatest ? "Current selection" : "Earlier selection"}</p><p className="mt-2 text-sm">{pilot.actorName} · <ArtworkTime value={pilot.createdAt} /></p><p className="mt-2 text-sm [overflow-wrap:anywhere]">{pilot.entries.map((entry) => entry.title).join(", ")}</p></li>)}</ul> : <p className="mt-4 text-sm">No launch pilot recorded yet. Select confirmed live listings above to start.</p>}</section></main>;
}
export default function LaunchChecklistsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading launch checklists...</p>}><Checklists {...props} /></Suspense>; }
