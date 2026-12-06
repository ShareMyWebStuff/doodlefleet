import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkLink } from "@/components/artwork/presentation";
import { PilotRunPresentation } from "@/components/pilot-runs/presentation";
import { getPilotRunService } from "@/lib/pilot-runs/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Pilot evidence | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; pilotId: string; runId: string }> };
async function Run({ params }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId, pilotId, runId } = await params;
  const data = await (async () => { try { return await getPilotRunService().get(user, workspaceId, pilotId, runId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/launch-checklists/${pilotId}/runs`} prefetch={false} className={artworkLink}>Back to pilot runs</Link><h1 className="mt-4 text-3xl font-semibold">Pilot evidence timeline</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><PilotRunPresentation data={data} /></main>;
}
export default function PilotRunPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading journey evidence...</p>}><Run {...props} /></Suspense>; }
