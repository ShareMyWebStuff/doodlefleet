"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import { artworkLink } from "@/components/artwork/presentation";
import type { ScheduledUpdateRecord } from "@/lib/scheduled-listings/policy";

type Timing = { localDate: string; localTime: string; timeZone: string; disambiguation: "" | "earlier" | "later" };
const initialTiming: Timing = { localDate: "", localTime: "09:00", timeZone: "Europe/London", disambiguation: "" };
function timingInput(value: Timing) { return { ...value, disambiguation: value.disambiguation || undefined }; }
function TimingFields({ value, onChange }: { value: Timing; onChange: (value: Timing) => void }) {
  return <div className="space-y-4">
    <div className="grid min-w-0 gap-4 sm:grid-cols-2">
      <SupplierField label="Date"><input name="localDate" type="date" required value={value.localDate} onChange={(event) => onChange({ ...value, localDate: event.target.value })} className={supplierField} /></SupplierField>
      <SupplierField label="Local time"><input name="localTime" type="time" required step={60} value={value.localTime} onChange={(event) => onChange({ ...value, localTime: event.target.value })} className={supplierField} /></SupplierField>
    </div>
    <SupplierField label="Named time zone"><input name="timeZone" required maxLength={100} list="schedule-time-zones" value={value.timeZone} onChange={(event) => onChange({ ...value, timeZone: event.target.value })} className={supplierField} /><datalist id="schedule-time-zones"><option value="Europe/London" /><option value="Europe/Paris" /><option value="America/New_York" /><option value="America/Los_Angeles" /><option value="Australia/Sydney" /><option value="Asia/Tokyo" /><option value="Etc/UTC" /></datalist></SupplierField>
    <SupplierField label="If the clock repeats this local time"><select name="disambiguation" value={value.disambiguation} onChange={(event) => onChange({ ...value, disambiguation: event.target.value as Timing["disambiguation"] })} className={supplierField}><option value="">Ask me to choose if needed</option><option value="earlier">First occurrence (earlier instant)</option><option value="later">Second occurrence (later instant)</option></select></SupplierField>
    <p className="text-sm text-muted-foreground">Use a named zone, such as Europe/London. A time skipped by a clock change cannot be scheduled. When the clock repeats, choose the first or second occurrence explicitly.</p>
  </div>;
}

export function ScheduleChanges({ schedule }: { schedule: ScheduledUpdateRecord }) {
  return <dl className="mt-4 space-y-5">{schedule.changes.map((change) => <div key={change.fieldKey} className="min-w-0 rounded-lg border p-4">
    <dt className="font-semibold [overflow-wrap:anywhere]">{change.fieldKey}</dt>
    <dd className="mt-3 grid min-w-0 gap-4 sm:grid-cols-2"><div className="min-w-0"><p className="text-xs font-semibold">Etsy at review</p><p className="mt-2 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{display(change.before)}</p></div><div className="min-w-0"><p className="text-xs font-semibold">Approved DoodleFleet value</p><p className="mt-2 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{display(change.after)}</p></div></dd>
  </div>)}</dl>;
}
function display(value: unknown) { if (Array.isArray(value)) return value.join(", "); if (value === null) return "Not recorded"; if (typeof value === "object") return JSON.stringify(value); return String(value); }
function instant(value: Date | string) { return new Date(value).toISOString(); }

export function ScheduleUpdateForm({ workspaceId, listingId, fields }: { workspaceId: string; listingId: string; fields: { fieldKey: string; field: string }[] }) {
  const router = useRouter(), transport = useWorkspaceSave("The scheduled update could not be saved.");
  const [timing, setTiming] = useState<Timing>(initialTiming), [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<ScheduledUpdateRecord | null>(null), [confirmed, setConfirmed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null), previewButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (preview) heading.current?.focus(); }, [preview]);
  const choices = fields.length ? fields.filter((field) => field.field !== "stock") : ["title", "description", "tags"].map((field) => ({ fieldKey: field, field }));
  const base = `/api/workspaces/${workspaceId}/listing-library/${listingId}/schedule`;
  function reset() { setPreview(null); setConfirmed(false); }
  return <section className="mt-6 min-w-0 rounded-xl border p-5 sm:p-6">
    <h2 className="text-xl font-semibold">Choose an approved update and time</h2>
    <p className="mt-3 text-sm">Preview reads Etsy to compare the selected fields. It makes no Etsy write. Only the values in this saved preview can run later.</p>
    <form data-testid="schedule-preview-form" className="mt-5 space-y-5" onSubmit={async (event) => {
      event.preventDefault(); const body = { ...timingInput(timing), fields: selected };
      await transport.save<{ schedule: ScheduledUpdateRecord }>(`${base}/preview`, "POST", { ...body, requestKey: transport.requestKey(body) }, "Preview ready. Review the exact changes and time below.", (result) => { setPreview(result.schedule); setConfirmed(false); }, false);
    }}><fieldset disabled={transport.busy} className="min-w-0 space-y-5"><legend className="sr-only">Schedule settings</legend>
      <fieldset className="min-w-0 space-y-3"><legend className="mb-2 text-sm font-semibold">Fields to update on Etsy</legend>{choices.map((field) => <label key={field.fieldKey} className="flex min-h-11 items-center gap-3 text-sm"><input name="fields" type="checkbox" value={field.fieldKey} checked={selected.includes(field.fieldKey)} onChange={(event) => { reset(); setSelected((current) => event.target.checked ? [...current, field.fieldKey] : current.filter((key) => key !== field.fieldKey)); }} className="size-5 shrink-0 accent-primary" /><span className="[overflow-wrap:anywhere]">{field.fieldKey}</span></label>)}</fieldset>
      <TimingFields value={timing} onChange={(value) => { reset(); setTiming(value); }} />
      <button ref={previewButton} type="submit" disabled={!selected.length} aria-busy={transport.busy} className={supplierButton}>Preview scheduled update</button>
    </fieldset></form>
    {preview && <section className="mt-6 min-w-0 rounded-lg border p-4" aria-labelledby="schedule-confirm-heading">
      <h2 ref={heading} id="schedule-confirm-heading" tabIndex={-1} className="text-xl font-semibold focus:outline-2 focus:outline-offset-4 focus:outline-ring">Confirm this scheduled update</h2>
      <p className="mt-3 font-semibold [overflow-wrap:anywhere]">{preview.shopName} / {preview.listingTitle}</p>
      <p className="mt-2">Approved revision {preview.approvalRevision}</p>
      <p className="mt-2 font-semibold">{preview.localDate} at {preview.localTime} / {preview.timeZone}</p>
      <p className="mt-2 text-sm">Execution instant: {instant(preview.scheduledAt)}{preview.disambiguation ? ` / ${preview.disambiguation} occurrence` : ""}</p>
      <ScheduleChanges schedule={preview} />
      <form data-testid="schedule-confirm-form" className="mt-5 space-y-4" onSubmit={async (event) => {
        event.preventDefault(); const body = { previewId: preview.id, fingerprint: preview.fingerprint, confirmed: true };
        await transport.save<{ schedule: ScheduledUpdateRecord }>(`${base}/confirm`, "POST", { ...body, requestKey: transport.requestKey(body) }, "Update scheduled.", (result) => router.push(`/workspaces/${workspaceId}/publishing/scheduled/${result.schedule.id}`), false);
      }}><fieldset disabled={transport.busy} className="space-y-4"><legend className="sr-only">Explicit schedule confirmation</legend><label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="size-5 shrink-0 accent-primary" />I reviewed this shop, approved revision, exact changes and local time.</label><div className="flex flex-wrap gap-4"><button type="submit" disabled={!confirmed} className={supplierButton} aria-busy={transport.busy}>Confirm schedule</button><button type="button" onClick={() => { reset(); previewButton.current?.focus(); }} className={supplierButton}>Discard preview</button></div></fieldset></form>
    </section>}
    <div className="mt-4"><SupplierFeedback busy={transport.busy} error={transport.error} message={transport.message} /></div>
  </section>;
}

export function ManageScheduleForm({ workspaceId, schedule }: { workspaceId: string; schedule: ScheduledUpdateRecord }) {
  const transport = useWorkspaceSave("The schedule could not be changed.");
  const [timing, setTiming] = useState<Timing>({ localDate: schedule.localDate, localTime: schedule.localTime, timeZone: schedule.timeZone, disambiguation: schedule.disambiguation === "earlier" || schedule.disambiguation === "later" ? schedule.disambiguation : "" });
  const [cancelConfirmed, setCancelConfirmed] = useState(false);
  const base = `/api/workspaces/${workspaceId}/scheduled-updates/${schedule.id}`;
  return <section className="mt-6 min-w-0 rounded-xl border p-5 sm:p-6"><h2 className="text-xl font-semibold">Manage this schedule</h2>
    {schedule.canReschedule && <form data-testid="schedule-reschedule-form" className="mt-5 space-y-5" onSubmit={async (event) => {
      event.preventDefault(); const body = { ...timingInput(timing), version: schedule.version };
      await transport.save(`${base}/reschedule`, "POST", { ...body, requestKey: transport.requestKey(body) }, "Schedule changed. Its previous execution time is invalid.");
    }}><fieldset disabled={transport.busy} className="min-w-0 space-y-5"><legend className="text-sm font-semibold">Reschedule the same approved revision</legend><TimingFields value={timing} onChange={setTiming} /><p className="text-sm">Save for {timing.localDate || "your chosen date"} at {timing.localTime} in {timing.timeZone}. The approved fields above stay unchanged.</p><button type="submit" className={supplierButton} aria-busy={transport.busy}>Save new schedule</button></fieldset></form>}
    {schedule.canCancel && <form data-testid="schedule-cancel-form" className="mt-6 space-y-4 border-t pt-5" onSubmit={async (event) => {
      event.preventDefault(); const body = { version: schedule.version, confirmed: true };
      await transport.save(`${base}/cancel`, "POST", { ...body, requestKey: transport.requestKey(body) }, "Cancellation confirmed. This schedule cannot send an Etsy update.");
    }}><fieldset disabled={transport.busy} className="space-y-4"><legend className="sr-only">Cancel before the outbound operation starts</legend><label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" required checked={cancelConfirmed} onChange={(event) => setCancelConfirmed(event.target.checked)} className="size-5 shrink-0 accent-primary" />Cancel the scheduled update for {schedule.shopName}.</label><button type="submit" disabled={!cancelConfirmed} className={supplierButton} aria-busy={transport.busy}>Cancel scheduled update</button></fieldset></form>}
    {!schedule.canCancel && !schedule.canReschedule && <p className="mt-3 text-sm">{schedule.outboundStartedAt ? "The outbound operation has started. Its saved result must be checked before any further action." : "This schedule cannot be changed in its current state."}</p>}
    <div className="mt-4"><SupplierFeedback busy={transport.busy} error={transport.error} message={transport.message} /></div>
    {schedule.syncJobId && <Link href={`/workspaces/${workspaceId}/sync-jobs/${schedule.syncJobId}`} prefetch={false} className={artworkLink + " mt-4 inline-block"}>Check Etsy outcome and reviewed field results</Link>}
  </section>;
}
