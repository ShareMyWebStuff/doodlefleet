import Link from "next/link";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import { formatMeasurementTime, type ServiceMeasurements } from "@/lib/service-measurements/policy";

function MeasurementTime({ value }: { value: Date | string }) { const time = formatMeasurementTime(value); return <time dateTime={time.dateTime}>{time.label}</time>; }
function duration(milliseconds: number | null) {
  if (milliseconds === null) return "No observations";
  if (milliseconds < 1000) return `${milliseconds.toFixed(0)} ms`;
  if (milliseconds < 60_000) return `${(milliseconds / 1000).toFixed(2)} seconds`;
  if (milliseconds < 3_600_000) return `${(milliseconds / 60_000).toFixed(1)} minutes`;
  return `${(milliseconds / 3_600_000).toFixed(1)} hours`;
}
export function ServiceMeasurementsView({ data }: { data: ServiceMeasurements }) {
  const { render, window } = data;
  return <section id="service-measurements" aria-labelledby="service-measurements-heading" className={artworkCard + " mt-6 scroll-mt-5"}>
    <h2 id="service-measurements-heading" className="text-2xl font-semibold">Service measurements</h2>
    <p className="mt-3 text-sm">Service observations for the records you can access. These are baselines; no queue or render performance target has been agreed.</p>
    <form action={`/workspaces/${data.access.id}/jobs#service-measurements`} method="GET" className="mt-4 flex flex-wrap items-end gap-4"><SupplierField label="Observation window"><select name="metricsHours" defaultValue={window.hours} className={supplierField}><option value="1">Last hour</option><option value="24">Last 24 hours</option><option value="168">Last 7 days</option></select></SupplierField><button className={supplierButton} type="submit">Update measurements</button></form>
    <p className="mt-4 text-sm [overflow-wrap:anywhere]">Window in UTC: <MeasurementTime value={window.from} /> to <MeasurementTime value={window.to} />. Observed <MeasurementTime value={data.observedAt} />.</p>
    <p className="mt-3 text-sm">Current render outputs: {render.states.queued} waiting, {render.states.running} in progress, {render.states.completed} completed and {render.states.failed} failed.</p>
    <dl className="mt-5 grid min-w-0 gap-4 sm:grid-cols-2">
      <div className="min-w-0 rounded-lg border p-4"><dt className="font-semibold">Queue wait p95</dt><dd className="mt-2">{duration(render.queueWait.p95Ms)}</dd><dd className="mt-2 text-sm">{render.queueWait.samples} measured attempts; median {duration(render.queueWait.p50Ms)}.</dd><dd className="mt-2 text-sm">After becoming eligible: p95 {duration(render.eligibleQueueWait.p95Ms)}. Intentional retry backoff is shown separately from worker availability.</dd></div>
      <div className="min-w-0 rounded-lg border p-4"><dt className="font-semibold">Render duration p95</dt><dd className="mt-2">{duration(render.duration.p95Ms)}</dd><dd className="mt-2 text-sm">{render.duration.samples} measured attempts; median {duration(render.duration.p50Ms)}.</dd></div>
      <div className="min-w-0 rounded-lg border p-4"><dt className="font-semibold">Render attempt error rate</dt><dd className="mt-2">{render.attempts.errorRatePercent === null ? "No terminal observations" : `${render.attempts.errorRatePercent.toFixed(1)}%`}</dd><dd className="mt-2 text-sm">{render.attempts.completed} completed, {render.attempts.failed} failed, {render.attempts.abandoned} abandoned and {render.attempts.running} still in progress in this window.</dd></div>
      <div className="min-w-0 rounded-lg border p-4"><dt className="font-semibold">Oldest failure without an assigned follow-up</dt><dd className="mt-2">{data.unassignedFailures.oldest ? duration(data.unassignedFailures.oldest.ageMs) : "None observed"}</dd><dd className="mt-2 text-sm">{data.unassignedFailures.count} unassigned failures. {data.unassignedFailures.basis}</dd>{data.unassignedFailures.oldest && <dd className="mt-3 text-sm [overflow-wrap:anywhere]"><Link href={data.unassignedFailures.oldest.href} prefetch={false} className={artworkLink}>Open oldest failure</Link><p className="mt-2">{data.unassignedFailures.oldest.subjectType} {data.unassignedFailures.oldest.subjectId}</p><p className="mt-1">First observed <MeasurementTime value={data.unassignedFailures.oldest.observedAt} /></p></dd>}</div>
    </dl>
    {data.sync && <p className="mt-5 text-sm">Last confirmed Etsy sync: {data.sync.lastSuccessfulAt ? <><MeasurementTime value={data.sync.lastSuccessfulAt} /> · {duration(data.sync.ageMs)} ago</> : "No successful sync recorded"}. {data.sync.confirmedSources} confirmed source records. A connection health check does not count as a successful sync.</p>}
    {data.sync && <p className="mt-3 text-sm">Sync pass error rate in this window: {data.sync.errorRatePercent === null ? "No terminal observations" : `${data.sync.errorRatePercent.toFixed(1)}%`} ({data.sync.passes.failed} failed or partial, {data.sync.passes.completed} completed). Retries count as separate observed passes.</p>}
    {render.legacyUnmeasured > 0 && <p className="mt-4 text-sm">{render.legacyUnmeasured} earlier render attempts have no timings. Their durations are unavailable.</p>}
    <ul className="mt-4 space-y-2 text-sm">{data.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
  </section>;
}
