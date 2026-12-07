import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { getEtsyLifecycleService } from "@/lib/etsy-lifecycle/runtime";
import { ReconcileEtsyListingAction } from "@/components/etsy-lifecycle/history";

export const metadata = { title: "Etsy listing action history | DoodleFleet", robots: { index: false, follow: false } };
const labels: Record<string, string> = { activate: "Reactivate on Etsy", deactivate: "Deactivate on Etsy", delete: "Delete permanently from Etsy" };
async function History({ params }: { params: Promise<{ workspaceId: string; shopId: string; externalListingId: string }> }) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, shopId, externalListingId } = await params;
  const { jobs } = await (async () => { try { return await getEtsyLifecycleService().get(user, workspaceId, shopId, externalListingId); } catch (error) { if (error instanceof WorkspaceAccessError && [403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mr-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
    <Link href={`/workspaces/${workspaceId}/shops/${shopId}/listings`} prefetch={false} className="inline-flex min-h-11 items-center underline">Back to shop listings</Link>
    <h1 className="mt-4 text-3xl font-semibold">Etsy listing action history</h1><p className="mt-3 text-sm text-muted-foreground">Etsy listing {externalListingId}. Saved actions retain local orders, financial records and catalogue mappings.</p>
    {jobs.length === 0 ? <p className="mt-7">No listing actions have been prepared.</p> : <ol className="mt-7 space-y-5">{jobs.map((job) => <li key={job.id} className="min-w-0 rounded-xl border bg-card p-5 sm:p-6">
      <h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{labels[job.action]}: {job.title}</h2><p className="mt-3 text-sm [overflow-wrap:anywhere]">Shop: {job.externalShopName} · Etsy shop {job.externalShopId}</p><p className="mt-2 text-sm">Saved status: <strong>{job.status.replaceAll("_", " ")}</strong></p><p className="mt-2 text-sm">Reviewed Etsy state: {job.before.state}{job.status === "completed" ? ` → ${job.after?.state ?? "deleted"}` : ""}</p><p className="mt-2 text-xs text-muted-foreground">Prepared by {job.requesterName} at <time dateTime={job.createdAt.toISOString()}>{job.createdAt.toISOString()}</time></p>
      {job.lastError && <p role="status" className="mt-4 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]">{job.lastError}</p>}{job.canReconcile && <ReconcileEtsyListingAction job={job} />}
      <details className="mt-4"><summary className="min-h-11 cursor-pointer py-2 text-sm font-medium underline">Recorded action events</summary><ol className="space-y-2">{job.history.map((event) => <li key={event.id} className="text-sm">{event.event.replaceAll("_", " ")} · {event.actorName} · <time dateTime={event.createdAt.toISOString()}>{event.createdAt.toISOString()}</time></li>)}</ol></details>
    </li>)}</ol>}
  </main>;
}
export default function EtsyListingLifecyclePage(props: { params: Promise<{ workspaceId: string; shopId: string; externalListingId: string }> }) { return <Suspense fallback={<p role="status" className="p-6">Loading saved Etsy actions…</p>}><History {...props} /></Suspense>; }
