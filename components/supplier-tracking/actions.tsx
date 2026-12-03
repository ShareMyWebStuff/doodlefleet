"use client";

import { useRef, type ReactNode } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import type { SupplierDispatchGrants, SupplierTrackingDetail } from "@/lib/supplier-tracking/policy";

const value = (form: FormData, key: string) => String(form.get(key) ?? "");
type Parcel = SupplierTrackingDetail["parcels"][number];
function endpoint(data: SupplierTrackingDetail) { return `/api/workspaces/${data.access.id}/orders/${data.orderId}/supplier-tracking`; }
function Action({ url, label, children, disabled, build, completed }: { url: string; label: string; children?: ReactNode; disabled?: boolean; build: (form: FormData) => Record<string, unknown>; completed?: () => void }) {
  const save = useWorkspaceSave("This tracking action could not be saved."), intent = useRef(0);
  return <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault();
    try {
      const input = build(new FormData(event.currentTarget));
      await save.save(url, "POST", { ...input, requestKey: save.requestKey({ ...input, intent: intent.current }) }, "Saved. The current tracking record is shown below.", () => { intent.current += 1; completed?.(); });
    } catch (error) { save.setError(error instanceof Error ? error.message : "Check the highlighted tracking details."); }
  }}><fieldset disabled={save.busy || disabled} className="min-w-0 space-y-4">{children}<button type="submit" className={supplierButton}>{save.busy ? "Saving..." : label}</button></fieldset><SupplierFeedback error={save.error} message={save.message} /></form>;
}
function utcDateTime(date?: Date | string | null) { return date ? new Date(date).toISOString().slice(0, 16) : ""; }
function checkedAt(form: FormData) {
  const raw = value(form, "checkedAt");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(raw)) throw new Error("Record the external check date and time in UTC.");
  return new Date(raw + ":00Z").toISOString();
}
export function RefreshSupplierTracking({ data }: { data: SupplierTrackingDetail }) {
  return <Action url={endpoint(data) + "/refresh"} label="Check production and tracking" build={() => ({})}><p className="text-sm">Queue a read of the saved supplier order ID. The last confirmed facts remain visible while the worker checks.</p></Action>;
}
export function RecordParcel({ data, parcel }: { data: SupplierTrackingDetail; parcel?: Parcel }) {
  return <Action url={endpoint(data) + "/parcels"} label={parcel ? "Save this parcel revision" : "Record a parcel"} disabled={!data.canDispatch || data.cancelled} build={(form) => ({
    ...(parcel ? { parcelId: parcel.id, expectedRevision: parcel.revision } : {}),
    reference: value(form, "reference"), stage: value(form, "stage"), carrier: value(form, "carrier"), tracking: value(form, "tracking"),
    source: value(form, "source"), checkedAt: checkedAt(form), evidence: value(form, "evidence"), confirmed: form.get("confirmed") === "on",
    scope: data.lines.flatMap((line) => { const quantity = Number(value(form, `quantity:${line.lineId}`)); if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error(`Enter a whole-number quantity for ${line.sku ?? line.title}.`); return quantity ? [{ lineId: line.lineId, quantity }] : []; }),
  })}>
    <SupplierField label="Supplier parcel or package reference"><input name="reference" required maxLength={160} defaultValue={parcel?.reference ?? ""} readOnly={Boolean(parcel)} className={supplierField} /></SupplierField>
    <div className="grid min-w-0 gap-4 sm:grid-cols-2"><SupplierField label="Parcel stage"><select name="stage" defaultValue={parcel?.stage === "delivered" ? "dispatched" : parcel?.stage ?? "label"} className={supplierField}><option value="label">Outstanding / label created</option><option value="dispatched">Confirmed dispatched</option></select></SupplierField><SupplierField label="Evidence source"><select name="source" defaultValue={parcel?.source ?? "supplier_poll"} className={supplierField}><option value="supplier_poll">Matching PrintShrimp poll</option><option value="external_confirmation">Inspected supplier or carrier confirmation</option></select></SupplierField></div>
    <div className="grid min-w-0 gap-4 sm:grid-cols-2"><SupplierField label="Carrier"><input name="carrier" maxLength={160} defaultValue={parcel?.carrier ?? data.tracking.carrier ?? ""} className={supplierField} /></SupplierField><SupplierField label="Tracking reference"><input name="tracking" maxLength={160} defaultValue={parcel?.tracking ?? data.tracking.tracking ?? ""} className={supplierField} /></SupplierField></div>
    <p className="text-xs text-muted-foreground">Outstanding parcels may have missing tracking. A label or tracking number alone does not confirm handover to the courier.</p>
    <fieldset className="min-w-0 space-y-3 rounded-lg border p-4"><legend className="px-1 text-sm font-semibold">Exact contents of this parcel</legend>{data.lines.map((line) => {
      const assignedElsewhere = data.parcels.filter((item) => item.id !== parcel?.id).reduce((sum, item) => sum + (item.scope.find((part) => part.lineId === line.lineId)?.quantity ?? 0), 0);
      return <SupplierField key={line.lineId} label={`${line.sku ?? line.title} — ${line.quantity} purchased; ${Math.max(0, line.quantity - assignedElsewhere)} available for this parcel`}><input type="number" name={`quantity:${line.lineId}`} min={0} max={Math.max(0, line.quantity - assignedElsewhere)} step={1} defaultValue={parcel?.scope.find((part) => part.lineId === line.lineId)?.quantity ?? 0} className={supplierField} /></SupplierField>;
    })}</fieldset>
    <SupplierField label="Checked at (UTC)"><input type="datetime-local" name="checkedAt" required defaultValue={utcDateTime(parcel?.checkedAt)} className={supplierField} /></SupplierField>
    <SupplierField label="Evidence and what happens next"><textarea name="evidence" required rows={3} maxLength={2000} defaultValue={parcel?.evidence ?? ""} placeholder="Identify the supplier order/package confirmation, contents and any missing information." className={supplierField} /></SupplierField>
    <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirmed" required className="mt-1 size-5 shrink-0" />I checked this parcel reference, its exact line quantities and the evidence for the stage selected.</label>
    <p className="text-xs text-muted-foreground">PrintShrimp provides order-level tracking. Parcel contents need this explicit confirmation. Etsy updates remain held until a current supplier check confirms dispatch and every physical quantity is covered by dispatched parcels.</p>
  </Action>;
}
export function QueueEtsyDispatch({ data, parcel }: { data: SupplierTrackingDetail; parcel: Parcel }) {
  return <Action url={`${endpoint(data)}/parcels/${parcel.id}/dispatch`} label="Confirm tracking on Etsy" disabled={!data.canDispatch || !parcel.eligible || Boolean(parcel.etsy.sendStartedAt) || parcel.etsy.status === "confirmed"} build={(form) => ({ fingerprint: parcel.fingerprint, confirmed: form.get("confirmed") === "on" })}>
    <p className="text-sm">{parcel.carrier || "Carrier missing"} — {parcel.tracking || "Tracking missing"}. This applies to receipt {data.receiptId} at {data.shopName}.</p>
    <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirmed" required className="mt-1 size-5 shrink-0" />I confirm these shipment details. A successful Etsy update marks the receipt shipped and sends the buyer a notification.</label>
    <p className="text-xs text-muted-foreground">The worker first checks Etsy for existing tracking and repeats the current ownership, dispatch and coverage checks.</p>
  </Action>;
}
export function ReconcileEtsyDispatch({ data, parcel }: { data: SupplierTrackingDetail; parcel: Parcel }) {
  return <Action url={`${endpoint(data)}/parcels/${parcel.id}/reconcile`} label="Reconcile this Etsy tracking update" disabled={!data.canDispatch || !parcel.etsy.intentId} build={() => ({})}><p className="text-xs text-muted-foreground">Read Etsy&apos;s existing tracking for this same shipment. An uncertain notification is never blindly sent again.</p></Action>;
}
export function RecordParcelDelivery({ data, parcel }: { data: SupplierTrackingDetail; parcel: Parcel }) {
  return <Action url={`${endpoint(data)}/parcels/${parcel.id}/delivery`} label="Record explicit delivery evidence" disabled={!data.canDispatch || !parcel.dispatchedAt || Boolean(parcel.deliveredAt)} build={(form) => ({ checkedAt: checkedAt(form), evidence: value(form, "evidence") })}>
    <SupplierField label="Carrier delivery confirmed at (UTC)"><input type="datetime-local" name="checkedAt" required className={supplierField} /></SupplierField><SupplierField label="Delivery evidence reference"><textarea name="evidence" required rows={3} maxLength={2000} className={supplierField} /></SupplierField>
    <p className="text-xs text-muted-foreground">Identify an explicit delivery confirmation for this parcel. Payment, a label, dispatch and PrintShrimp&apos;s completed tick do not prove delivery.</p>
  </Action>;
}
export function GrantDispatcher({ data }: { data: SupplierDispatchGrants }) {
  const deadline = useRef<{ input: string; value: string } | null>(null);
  return <Action url={`/api/workspaces/${data.access.id}/shops/${data.shop.id}/dispatch-access/grants`} label="Authorise tracking updates for this shop" disabled={!data.people.length} completed={() => { deadline.current = null; }} build={(form) => {
    const userId = value(form, "userId"), hours = Number(value(form, "hours")), reason = value(form, "reason"), input = JSON.stringify({ userId, hours, reason });
    if (!Number.isSafeInteger(hours) || hours < 1 || hours > 720) throw new Error("Choose an expiry from 1 to 720 hours.");
    if (!deadline.current || deadline.current.input !== input) deadline.current = { input, value: new Date(Date.now() + hours * 3_600_000).toISOString() };
    return { userId, expiresAt: deadline.current.value, reason, confirmed: form.get("confirmed") === "on" };
  }}><SupplierField label="Named Operator with current shop fulfilment access"><select name="userId" required defaultValue="" className={supplierField}><option value="" disabled>Choose a person</option>{data.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></SupplierField><SupplierField label="Access expires after (hours)"><input type="number" name="hours" min={1} max={720} required defaultValue={168} className={supplierField} /></SupplierField><SupplierField label="Authority reference and responsibility"><textarea name="reason" required rows={3} maxLength={2000} className={supplierField} /></SupplierField><label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirmed" required className="mt-1 size-5 shrink-0" />I authorise this person to confirm this shop&apos;s parcel contents and send eligible Etsy tracking updates that notify buyers.</label></Action>;
}
export function RevokeDispatcher({ data, grantId }: { data: SupplierDispatchGrants; grantId: string }) {
  return <Action url={`/api/workspaces/${data.access.id}/shops/${data.shop.id}/dispatch-access/grants/${grantId}/revoke`} label="Revoke tracking-update authority" build={(form) => ({ reason: value(form, "reason") })}><SupplierField label="Reason for revocation"><input name="reason" required maxLength={2000} className={supplierField} /></SupplierField></Action>;
}
