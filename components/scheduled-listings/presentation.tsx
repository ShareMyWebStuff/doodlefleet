import Link from "next/link";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { JobsRefresh } from "@/components/render-jobs/progress";
import { ManageScheduleForm, ScheduleChanges, ScheduleUpdateForm } from "@/components/scheduled-listings/forms";
import type { createScheduledListingService } from "@/lib/scheduled-listings/service";
import type { ScheduledUpdateRecord } from "@/lib/scheduled-listings/policy";

type Service = ReturnType<typeof createScheduledListingService>;
type Context = Awaited<ReturnType<Service["forListing"]>>;
const statusLabels: Record<string, string> = { preview: "Preview only", pending: "Scheduled", executing: "Outbound operation started", completed: "Etsy-confirmed update", cancelled: "Cancelled", paused: "Paused - action required", uncertain: "Needs reconciliation", needs_attention: "Needs attention" };
export function scheduledStatus(status: string) { return statusLabels[status] ?? status.replaceAll("_", " "); }
function ScheduledInstant({ value }: { value: Date | string }) { const iso = new Date(value).toISOString(); return <time dateTime={iso} className="[overflow-wrap:anywhere]">{iso} (UTC)</time>; }
function ScheduleTime({ schedule }: { schedule: ScheduledUpdateRecord }) {
  return <><p className="mt-2 font-semibold">{schedule.localDate} at {schedule.localTime} / {schedule.timeZone}</p><p className="mt-2 text-xs">Stored execution instant: <ScheduledInstant value={schedule.scheduledAt} /></p>{schedule.disambiguation && <p className="mt-2 text-xs">Repeated local time: {schedule.disambiguation} occurrence</p>}</>;
}
export function ScheduledQueue({ workspaceId, schedules }: { workspaceId: string; schedules: ScheduledUpdateRecord[] }) {
  return <section className={artworkCard + " mt-5"} aria-labelledby="scheduled-updates-heading"><h2 id="scheduled-updates-heading" className="text-xl font-semibold">Scheduled listing updates</h2>
    {schedules.length ? <ul className="mt-4 divide-y">{schedules.map((schedule) => <li key={schedule.id} className="grid min-w-0 gap-4 py-5 sm:grid-cols-3"><div className="min-w-0"><Link href={`/workspaces/${workspaceId}/publishing/scheduled/${schedule.id}`} prefetch={false} className={artworkLink + " [overflow-wrap:anywhere]"}>{schedule.listingTitle}</Link><p className="mt-2 text-sm [overflow-wrap:anywhere]">{schedule.shopName} / Approved revision {schedule.approvalRevision}</p><p className="mt-2 text-sm font-semibold">{scheduledStatus(schedule.status)}</p></div><div className="min-w-0 text-sm"><ScheduleTime schedule={schedule} /></div><div className="min-w-0 text-sm">{schedule.actualAttemptAt ? <p>Actual attempt: <ScheduledInstant value={schedule.actualAttemptAt} /></p> : <p>No outbound attempt recorded.</p>}{schedule.confirmedOutcomeAt && <p className="mt-2">Etsy confirmed: <ScheduledInstant value={schedule.confirmedOutcomeAt} /></p>}{schedule.lastError && <p className="mt-2 [overflow-wrap:anywhere]">{schedule.lastError}</p>}</div></li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No scheduled updates. Open an approved, linked Etsy listing and choose Schedule update.</p>}
  </section>;
}

export function ScheduleListingView({ data }: { data: Context }) {
  const workspaceId = data.access.id, listingId = data.listing.id;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <div className="flex flex-wrap gap-5"><Link href={`/workspaces/${workspaceId}/listings/${listingId}/publication`} prefetch={false} className={artworkLink}>Back to listing sign-off</Link><Link href={`/workspaces/${workspaceId}/publishing`} prefetch={false} className={artworkLink}>Publishing queue</Link></div>
    <h1 className="mt-4 text-3xl font-semibold">Schedule update</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p>
    <section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{data.listing.title}</h2><p className="mt-3 font-semibold [overflow-wrap:anywhere]">Destination shop: {data.shop.name}</p><p className="mt-2">Channel: Etsy</p><p className="mt-2">Approved revision: {data.currentApproval?.revision ?? "Fresh sign-off required"}</p><p className="mt-3 text-sm">This schedules an update to an already linked Etsy listing. The worker rechecks the original approved revision, current authority, connection and conflicts when it is due. A late worker records when it actually attempted and confirmed the update.</p><Link href={`/workspaces/${workspaceId}/sync-conflicts/${listingId}`} prefetch={false} className={artworkLink + " mt-3 inline-block"}>Review current Etsy comparison and conflicts</Link></section>
    {data.currentApproval ? <ScheduleUpdateForm key={`${workspaceId}:${listingId}:${data.currentApproval.id}`} workspaceId={workspaceId} listingId={listingId} fields={data.fields} /> : <p role="status" className={artworkCard + " mt-5"}>Sign off the current saved listing before scheduling an update.</p>}
    <ScheduledQueue workspaceId={workspaceId} schedules={data.schedules} />
  </main>;
}

export function ScheduledDetailView({ data }: { data: Awaited<ReturnType<Service["get"]>> }) {
  const { access, schedule } = data, workspaceId = access.id;
  const base = `/workspaces/${workspaceId}`, listingBase = `${base}/listings/${schedule.listingId}`;
  const remedy = schedule.correctiveHref;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <div className="flex flex-wrap gap-5"><Link href={`${base}/publishing`} prefetch={false} className={artworkLink}>Back to publishing queue</Link><Link href={listingBase} prefetch={false} className={artworkLink}>Open the local listing</Link></div>
    <h1 className="mt-4 text-3xl font-semibold">Scheduled update</h1><p className="mt-3 font-medium">Active workspace: {access.name}</p>
    <section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{schedule.listingTitle}</h2><p className="mt-3 font-semibold [overflow-wrap:anywhere]">Destination shop: {schedule.shopName} / Etsy</p><p className="mt-2">Approved revision {schedule.approvalRevision}</p><p role="status" className="mt-3 font-semibold">{scheduledStatus(schedule.status)}</p><ScheduleTime schedule={schedule} /><p className="mt-4 text-sm">Actual outbound attempt: {schedule.actualAttemptAt ? <ScheduledInstant value={schedule.actualAttemptAt} /> : "Not started"}</p><p className="mt-2 text-sm">Channel-confirmed outcome: {schedule.confirmedOutcomeAt ? <ScheduledInstant value={schedule.confirmedOutcomeAt} /> : "Not confirmed"}</p>{schedule.lastError && <div className="mt-4 rounded-lg border p-4"><p role="alert" className="text-sm [overflow-wrap:anywhere]">{schedule.lastError}</p><Link href={remedy} prefetch={false} className={artworkLink + " mt-3 inline-block"}>Open the corrective record</Link></div>}<JobsRefresh enabled={["pending", "executing", "running", "queued"].includes(schedule.status)} /></section>
    <section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">Saved change summary</h2><p className="mt-3 text-sm">A newer listing edit never replaces this scheduled revision.</p><ScheduleChanges schedule={schedule} /></section>
    <ManageScheduleForm key={`${schedule.id}:${schedule.version}:${schedule.status}`} workspaceId={workspaceId} schedule={schedule} />
    <section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">Schedule history</h2><ol className="mt-4 space-y-4">{schedule.history.map((event) => <li key={event.id} className="text-sm"><p className="font-semibold">{event.action.replaceAll("_", " ")}</p><p className="mt-1">{event.actorName} / <ScheduledInstant value={event.createdAt} /></p></li>)}</ol></section>
  </main>;
}
