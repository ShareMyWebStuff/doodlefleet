"use client";

import { useRef, type ReactNode } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import type { OrderReadinessDetail, OrderReadinessHold, OrderReadinessLine } from "@/lib/order-readiness/policy";

const text = (form: FormData, field: string) => String(form.get(field) ?? "");
const base = (data: OrderReadinessDetail) => `/api/workspaces/${data.access.id}/orders/${data.order.id}`;
function EvidenceForm({ endpoint, label, success, children, build }: { endpoint: string; label: string; success: string; children: ReactNode; build: (form: FormData) => Record<string, unknown> }) {
  const transport = useWorkspaceSave("The order evidence could not be saved."), intent = useRef(0);
  return <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault();
    try {
      const input = build(new FormData(event.currentTarget));
      await transport.save(endpoint, "POST", { ...input, requestKey: transport.requestKey({ ...input, intent: intent.current }) }, success, () => { intent.current += 1; });
    } catch (error) { transport.setError(error instanceof Error ? error.message : "Check the order evidence."); }
  }}><fieldset disabled={transport.busy} className="min-w-0 space-y-4">{children}<button type="submit" className={supplierButton}>{transport.busy ? "Saving..." : label}</button></fieldset><SupplierFeedback error={transport.error} message={transport.message} /></form>;
}

export function RecheckOrderReadiness({ data }: { data: OrderReadinessDetail }) {
  const transport = useWorkspaceSave("The order readiness check could not be completed."), intent = useRef(0);
  return <div className="space-y-3"><button type="button" disabled={transport.busy} className={supplierButton} onClick={async () => {
    await transport.save(base(data) + "/readiness/evaluate", "POST", { requestKey: transport.requestKey({ intent: intent.current }) }, "Current checks refreshed. Only holds whose underlying issues are resolved have closed.", () => { intent.current += 1; });
  }}>Recheck readiness</button><SupplierFeedback error={transport.error} message={transport.message} /></div>;
}

export function RefreshOrderBuyer({ data }: { data: OrderReadinessDetail }) {
  const transport = useWorkspaceSave("Private buyer details could not be refreshed."), intent = useRef(0);
  return <div className="space-y-3"><button type="button" disabled={transport.busy} className={supplierButton} onClick={async () => {
    const input = { expectedEvidenceId: data.buyer?.id ?? null };
    await transport.save(base(data) + "/buyer/refresh", "POST", { ...input, requestKey: transport.requestKey({ ...input, intent: intent.current }) }, "Available private buyer details refreshed from the authorised shop. Address completeness is assessed separately.", () => { intent.current += 1; });
  }}>Refresh buyer details from Etsy</button><SupplierFeedback error={transport.error} message={transport.message} /><p className="text-xs text-muted-foreground">This reads the selected receipt. Restricted or unavailable address fields stay unknown; it does not verify deliverability.</p></div>;
}

const addressFields = [["name", "Recipient name"], ["firstLine", "Address line 1"], ["secondLine", "Address line 2"], ["city", "Town or city"], ["region", "State, province or region"], ["postalCode", "Postal code"], ["countryIso", "Destination country (two-letter code, for example GB)"]] as const;
export function OrderBuyerForm({ data }: { data: OrderReadinessDetail }) {
  const personalised = data.lines.filter((line) => line.personalisation.fields.length > 0 || data.buyer?.personalisation[line.transactionId]);
  return <EvidenceForm endpoint={base(data) + "/buyer"} label="Save buyer details and recheck" success="Buyer evidence saved. Readiness and the affected holds have been rechecked." build={(form) => ({
    expectedEvidenceId: data.buyer?.id ?? null,
    addressAvailability: text(form, "addressAvailability"),
    address: Object.fromEntries(addressFields.map(([name]) => [name, text(form, `address.${name}`)])),
    gift: { isGift: text(form, "gift.isGift") === "unknown" ? null : text(form, "gift.isGift") === "true", message: text(form, "gift.message"), sender: text(form, "gift.sender"), instructions: text(form, "gift.instructions") },
    personalisation: { ...(data.buyer?.personalisation ?? {}), ...Object.fromEntries(personalised.map((line) => [line.transactionId, text(form, `personalisation.${line.transactionId}`)])) },
    reference: text(form, "reference"),
  })}><fieldset className="min-w-0 space-y-4"><legend className="mb-3 font-semibold">Destination and address</legend><SupplierField label="Address evidence availability"><select name="addressAvailability" defaultValue={data.buyer?.addressAvailability ?? "unknown"} className={supplierField}><option value="unknown">Unavailable or not yet confirmed</option><option value="available">Address supplied by the buyer</option></select></SupplierField><div className="grid min-w-0 gap-4 sm:grid-cols-2">{addressFields.map(([name, label]) => <SupplierField key={name} label={label}><input name={`address.${name}`} defaultValue={data.buyer?.address[name] ?? (name === "countryIso" ? data.receipt?.countryIso ?? "" : "")} maxLength={name === "countryIso" ? 2 : name === "postalCode" ? 40 : 200} className={supplierField} autoComplete="off" /></SupplierField>)}</div><p className="text-xs text-muted-foreground">These fields support a completeness check. Saving them does not verify the address with a postal service or supplier.</p></fieldset><fieldset className="min-w-0 space-y-4"><legend className="mb-3 font-semibold">Buyer personalisation</legend>{personalised.length ? personalised.map((line) => <div key={line.id} className="min-w-0 rounded-lg border p-3"><SupplierField label={`${line.sku ?? line.title} - ${line.personalisation.fieldLabel ?? "Buyer wording"}`}><textarea name={`personalisation.${line.transactionId}`} defaultValue={data.buyer?.personalisation[line.transactionId] ?? line.personalisation.text ?? ""} rows={3} maxLength={4000} className={supplierField} /></SupplierField><p className="mt-2 text-xs text-muted-foreground">Transaction {line.transactionId}. {line.personalisation.fields[0] ? `${line.personalisation.fields[0].required ? "Required" : "Optional"} under the purchase-time policy; limit ${line.personalisation.fields[0].maxLength} characters.` : "No approved personalisation policy was effective at purchase; review this buyer instruction before release."} Wording and visual fit are validated on the server.</p></div>) : <p className="text-sm">No applicable personalisation field is recorded for these lines.</p>}</fieldset><fieldset className="min-w-0 space-y-4"><legend className="mb-3 font-semibold">Gift instructions</legend><SupplierField label="Gift status"><select name="gift.isGift" defaultValue={data.buyer?.gift.isGift === null || !data.buyer ? "unknown" : String(data.buyer.gift.isGift)} className={supplierField}><option value="unknown">Not provided</option><option value="true">Gift</option><option value="false">Not a gift</option></select></SupplierField><SupplierField label="Gift message"><textarea name="gift.message" defaultValue={data.buyer?.gift.message ?? ""} maxLength={2000} rows={3} className={supplierField} /></SupplierField><SupplierField label="Gift sender"><input name="gift.sender" defaultValue={data.buyer?.gift.sender ?? ""} maxLength={200} className={supplierField} /></SupplierField><SupplierField label="Packing or gift instructions"><textarea name="gift.instructions" defaultValue={data.buyer?.gift.instructions ?? ""} maxLength={2000} rows={2} className={supplierField} /></SupplierField></fieldset><SupplierField label="Evidence/reference for the buyer details or correction"><textarea name="reference" required maxLength={2000} rows={2} className={supplierField} /></SupplierField></EvidenceForm>;
}

export function AssignOrderHold({ data, hold }: { data: OrderReadinessDetail; hold: OrderReadinessHold }) {
  return <EvidenceForm endpoint={base(data) + `/holds/${hold.id}/assign`} label="Save hold responsibility" success="Responsibility updated. The hold still follows the underlying readiness check." build={(form) => ({ assigneeId: text(form, "assigneeId") || null, team: text(form, "team"), note: text(form, "note") })}><SupplierField label="Responsible person"><select name="assigneeId" defaultValue={hold.assigneeEligible ? hold.assigneeId ?? "" : ""} className={supplierField}><option value="">Assign to a team</option>{data.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></SupplierField><SupplierField label="Responsible team (optional when a person is assigned)"><input name="team" defaultValue={hold.team ?? ""} maxLength={120} className={supplierField} /></SupplierField><SupplierField label="Assignment note"><textarea name="note" required rows={2} maxLength={2000} className={supplierField} /></SupplierField><p className="text-xs text-muted-foreground">Assignment grants no access to private buyer evidence. The workspace owner records the resolution after the underlying issue is corrected.</p></EvidenceForm>;
}

export function RecordOrderBuyerProof({ data, line }: { data: OrderReadinessDetail; line: OrderReadinessLine }) {
  return <EvidenceForm endpoint={base(data) + `/lines/${line.id}/proof`} label="Record buyer approval evidence" success="Buyer approval evidence retained for this exact wording and purchase-time policy." build={(form) => {
    const value = text(form, "approvedAt");
    if (!value || !Number.isFinite(new Date(value).getTime())) throw new Error("Enter the date and time of the buyer's approval.");
    return { policyVersionId: line.personalisation.versionId, inputFingerprint: line.personalisation.inputFingerprint, approvedAt: new Date(value).toISOString(), evidence: text(form, "evidence"), confirmed: form.get("confirmed") === "on" };
  }}><p className="whitespace-pre-wrap rounded-lg border p-3 text-sm">Wording being evidenced: {line.personalisation.text}</p><SupplierField label="When the buyer approved (your local date and time)"><input name="approvedAt" type="datetime-local" required className={supplierField} /></SupplierField><SupplierField label="Evidence/reference for the buyer's explicit approval of this wording"><textarea name="evidence" required rows={3} maxLength={2000} className={supplierField} /></SupplierField><label className="flex min-h-11 items-start gap-3 text-sm"><input name="confirmed" type="checkbox" required className="mt-1 size-5 shrink-0" />I checked the buyer&apos;s explicit approval of this exact wording under the recorded policy. This is evidence of their decision.</label></EvidenceForm>;
}
