import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { CreatePilotRun } from "@/components/pilot-runs/forms";
import { getPilotRunService } from "@/lib/pilot-runs/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Pilot journeys | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; pilotId: string }> };
async function Runs({ params }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId, pilotId } = await params;
  const data = await (async () => { try { return await getPilotRunService().list(user, workspaceId, pilotId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const base = `/workspaces/${workspaceId}/launch-checklists/${pilotId}`;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={base} prefetch={false} className={artworkLink}>Back to launch checklist</Link><h1 className="mt-4 text-3xl font-semibold">Pilot journeys</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><p className="mt-2 font-medium">Shop: {data.shopName}</p><section className={artworkCard + " mt-6"} aria-labelledby="start-run"><h2 id="start-run" className="mb-4 text-xl font-semibold">Start a rehearsal or live pilot run</h2><CreatePilotRun data={data} /></section><section className={artworkCard + " mt-6"} aria-labelledby="existing-runs"><h2 id="existing-runs" className="text-xl font-semibold">Saved runs</h2>{!data.runs.length ? <p className="mt-4 text-sm">No runs yet. A rehearsal proves the local workflows while live sign-off stays outstanding.</p> : <ol className="mt-4 divide-y">{data.runs.map((run) => <li key={run.id} className="min-w-0 py-4"><Link href={`${base}/runs/${run.id}`} prefetch={false} className={artworkLink}>{run.mode === "rehearsal" ? "Rehearsal" : "Live pilot"} {run.number}</Link><p className="mt-2 text-sm">Started by {run.actorName} - <ArtworkTime value={run.createdAt} /></p></li>)}</ol>}</section></main>;
}
export default function PilotRunsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading pilot runs...</p>}><Runs {...props} /></Suspense>; }
