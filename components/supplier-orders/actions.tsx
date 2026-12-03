"use client";
import { useRef, type ReactNode } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import type { SupplierOrderGrants, SupplierOrderReview } from "@/lib/supplier-orders/policy";
const text = (form: FormData, key: string) => String(form.get(key) ?? "");
function Action({ endpoint, label, children, disabled, build, completed }: { endpoint: string; label: string; children?: ReactNode; disabled?: boolean; build: (form: FormData) => Record<string, unknown>; completed?: () => void }) {
  const save = useWorkspaceSave("This supplier action could not be saved."), intent = useRef(0);
  return <form className="space-y-4" onSubmit={async (event) => { event.preventDefault(); try { const input = build(new FormData(event.currentTarget)); await save.save(endpoint, "POST", { ...input, requestKey: save.requestKey({ ...input, intent: intent.current }) }, "Saved. The current supplier outcome is shown below.", () => { intent.current += 1; completed?.(); }); } catch (error) { save.setError(error instanceof Error ? error.message : "Check this supplier action."); } }}><fieldset disabled={save.busy || disabled} className="min-w-0 space-y-4">{children}<button type="submit" className={supplierButton}>{save.busy ? "Saving..." : label}</button></fieldset><SupplierFeedback error={save.error} message={save.message} /></form>;
}
export function ConfirmSupplierOrder({ data }: { data: SupplierOrderReview }) {
  return <Action endpoint={`/api/workspaces/${data.access.id}/orders/${data.orderId}/supplier-submission/confirm`} label="Confirm submission to PrintShrimp" disabled={!data.eligible || Boolean(data.intent?.sendStartedAt)} build={(form) => ({ fingerprint: data.fingerprint, confirmed: form.get("confirmed") === "on" })}><label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirmed" required className="mt-1 size-5 shrink-0" />I confirm these physical items, destination, approved artwork and the shop&apos;s recorded payment authority. PrintShrimp wallet auto-payment may charge and start production according to the merchant&apos;s supplier settings.</label><p className="text-xs text-muted-foreground">This creates or reuses one durable submission intent. The worker rechecks current permissions, cancellation, readiness and file hashes before sending.</p></Action>;
}
export function RefreshSupplierOrder({ data }: { data: SupplierOrderReview }) {
  return <Action endpoint={`/api/workspaces/${data.access.id}/orders/${data.orderId}/supplier-submission/refresh`} label="Check this supplier order and payment" disabled={!data.intent} build={() => ({})}><p className="text-xs text-muted-foreground">Recovery checks the existing external reference or supplier ID. It never pays the supplier, changes Etsy dispatch or blindly creates another order.</p></Action>;
}
export function GrantSupplierSubmitter({ data }: { data: SupplierOrderGrants }) {
  const deadline = useRef<{ input: string; value: string } | null>(null);
  return <Action endpoint={`/api/workspaces/${data.access.id}/shops/${data.shop.id}/fulfilment-access/grants`} label="Authorise this Operator for this shop" disabled={!data.people.length} build={(form) => {
    const userId = text(form, "userId"), hours = Number(text(form, "hours")), reason = text(form, "reason"), input = JSON.stringify({ userId, hours, reason });
    if (!Number.isSafeInteger(hours) || hours < 1 || hours > 720) throw new Error("Choose an expiry from 1 to 720 hours.");
    if (!deadline.current || deadline.current.input !== input) deadline.current = { input, value: new Date(Date.now() + hours * 3_600_000).toISOString() };
    return { userId, expiresAt: deadline.current.value, reason, confirmed: form.get("confirmed") === "on" };
  }} completed={() => { deadline.current = null; }}><SupplierField label="Named active Operator"><select name="userId" required className={supplierField} defaultValue=""><option value="" disabled>Choose a person</option>{data.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></SupplierField><SupplierField label="Access expires after (hours)"><input type="number" name="hours" min={1} max={720} required defaultValue={168} className={supplierField} /></SupplierField><SupplierField label="Authority and responsibility reference"><textarea name="reason" required rows={3} maxLength={2000} className={supplierField} /></SupplierField><label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirmed" required className="mt-1 size-5 shrink-0" />I authorise this person to read this shop&apos;s necessary order/delivery details and release eligible orders under the recorded fulfilment and payment arrangements.</label><p className="text-xs text-muted-foreground">This grant applies only to this shop. It does not expose API keys, allow membership management or authorise an independent payment API call.</p></Action>;
}
export function RevokeSupplierSubmitter({ data, grantId }: { data: SupplierOrderGrants; grantId: string }) {
  return <Action endpoint={`/api/workspaces/${data.access.id}/shops/${data.shop.id}/fulfilment-access/grants/${grantId}/revoke`} label="Revoke this shop grant" build={(form) => ({ reason: text(form, "reason") })}><SupplierField label="Reason for revocation"><input name="reason" required maxLength={2000} className={supplierField} /></SupplierField></Action>;
}
