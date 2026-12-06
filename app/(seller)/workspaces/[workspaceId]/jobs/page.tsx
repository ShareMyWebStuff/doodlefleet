import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { OperationalAlerts } from "@/components/operational-alerts/presentation";
import { getOperationalAlertService } from "@/lib/operational-alerts/runtime";
import { ServiceMeasurementsView } from "@/components/service-measurements/presentation";
import { getServiceMeasurementsService } from "@/lib/service-measurements/runtime";
import { renderStatusLabels } from "@/components/render-jobs/status";
import { JobsRefresh } from "@/components/render-jobs/progress";
import { getRenderJobService } from "@/lib/render-jobs/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Jobs and alerts | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Jobs({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const query = await searchParams;
  if ([query.page, query.alertPage, query.alertStatus, query.alertType, query.metricsHours].some(Array.isArray)) notFound();
  const page = String(query.page ?? "1"), alertStatus = String(query.alertStatus ?? "open"), alertType = String(query.alertType ?? "all");
  const { data, alerts, measurements, workspaces, canRender } = await (async () => { try {
    const alerts = await getOperationalAlertService().list(user, workspaceId, { status: alertStatus, type: alertType, page: String(query.alertPage ?? "1") });
    const canRender = alerts.access.role === "owner" || alerts.access.role === "operator";
    const data = canRender ? await getRenderJobService().list(user, workspaceId, { page }) : { access: alerts.access, records: [], total: 0, page: 1, pageSize: 20 };
    const measurements = canRender ? await getServiceMeasurementsService().get(user, workspaceId, { hours: String(query.metricsHours ?? "24") }) : null;
    return { data, alerts, measurements, canRender, workspaces: await listAccessibleWorkspaces(getDatabase(), user) };
  } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const path = `/workspaces/${workspaceId}/jobs`;
  const jobPage = (page: number) => `${path}?${new URLSearchParams({ page: String(page), alertStatus, alertType, alertPage: String(query.alertPage ?? "1"), metricsHours: String(query.metricsHours ?? "24") })}`;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><p className="text-sm font-medium text-primary">Work</p><h1 className="mt-2 text-3xl font-semibold">Jobs and alerts</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Follow renders, syncs, connections, approvals and fulfilment issues you can access. Open the source record for its next safe action. Processing continues outside the browser.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="jobs" />{canRender && <><Link href={`/workspaces/${workspaceId}/artwork`} prefetch={false} className={artworkLink}>Open Artwork to generate previews</Link><Link href={`/workspaces/${workspaceId}/scene-images`} prefetch={false} className={artworkLink + " ml-5 inline-block"}>Open Scene images</Link></>}{data.access.role === "owner" && <Link href={`/workspaces/${workspaceId}/publishing`} prefetch={false} className={artworkLink + " ml-5 inline-block"}>Etsy publishing queue</Link>}{data.access.role === "owner" && <Link href={`/workspaces/${workspaceId}/orders`} prefetch={false} className={artworkLink + " ml-5 inline-block"}>All orders and receipt reconciliation</Link>}<JobsRefresh enabled /><OperationalAlerts data={alerts} status={alertStatus} type={alertType} />{measurements && <ServiceMeasurementsView data={measurements} />}
    {canRender && <section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">{data.total} {data.total === 1 ? "job" : "jobs"}</h2>{data.records.length ? <ul className="mt-3 divide-y">{data.records.map((job) => <li key={job.id} data-job-id={job.id} data-job-status={job.status} className="grid gap-3 py-4 sm:grid-cols-3"><div><Link href={`${path}/${job.id}`} prefetch={false} className={artworkLink}>Render job · {job.counts.total} {job.counts.total === 1 ? "item" : "items"}</Link><p className="text-xs text-muted-foreground"><ArtworkTime value={job.createdAt} /></p></div><div className="text-sm"><p className="font-medium">{job.counts.completed} of {job.counts.total} completed</p><p role="status" className="mt-2">{renderStatusLabels[job.status] ?? job.status}</p></div><div className="text-sm"><p>Requested by {job.requester.name}</p>{job.counts.failed > 0 && <p className="mt-2 text-destructive">{job.counts.failed} failed · open job to retry</p>}<p className="mt-2 text-muted-foreground">{job.counts.queued} queued · {job.counts.running} running</p></div></li>)}</ul> : <p className="mt-4 text-muted-foreground">No render jobs yet. Open Studio to prepare an artwork preview, print file or scene image.</p>}<nav aria-label="Jobs pages" className="mt-4 flex flex-wrap gap-5">{data.page > 1 && <Link href={jobPage(data.page - 1)} prefetch={false} className={artworkLink}>Previous page</Link>}{data.page * data.pageSize < data.total && <Link href={jobPage(data.page + 1)} prefetch={false} className={artworkLink}>Next page</Link>}</nav></section>}
  </main>;
}
export default function JobsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading Jobs and alerts…</p>}><Jobs {...props} /></Suspense>; }
