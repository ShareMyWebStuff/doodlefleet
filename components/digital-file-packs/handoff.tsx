"use client";

import { useState } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";

export function DigitalHandoffForm({ workspaceId, orderId, lineId, revisionId, defaultOccurredAt }: { workspaceId: string; orderId: string; lineId: string; revisionId: string; defaultOccurredAt: string }) {
  const transport = useWorkspaceSave("The manual handoff could not be recorded.");
  const [channel, setChannel] = useState("etsy_manual"), [reference, setReference] = useState(""), [permissionReference, setPermissionReference] = useState("");
  const [occurredAt, setOccurredAt] = useState(defaultOccurredAt), [confirmed, setConfirmed] = useState(false);
  return <form data-testid="digital-handoff-form" className="mt-4 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); const parsed = new Date(occurredAt + "Z");
    if (!Number.isFinite(parsed.getTime())) { transport.setError("Choose the date and time the handoff actually happened, in UTC."); return; }
    const body = { revisionId, channel, reference, permissionReference, occurredAt: parsed.toISOString(), confirmed: true };
    await transport.save(`/api/workspaces/${workspaceId}/orders/${orderId}/lines/${lineId}/digital-files/handoff`, "POST", { ...body, requestKey: transport.requestKey(body) }, "Manual evidence recorded: files made available. No buyer download is confirmed.");
  }}><fieldset disabled={transport.busy} className="min-w-0 space-y-4"><legend className="sr-only">Record a completed permitted handoff for this exact order line</legend>
    <SupplierField label="Handoff channel"><select name="channel" value={channel} onChange={(event) => setChannel(event.target.value)} className={supplierField}><option value="etsy_manual">Manually completed in Etsy</option><option value="merchant_agreed">Merchant-agreed delivery channel</option></select></SupplierField>
    <SupplierField label="External handoff reference"><input name="reference" required maxLength={300} value={reference} onChange={(event) => setReference(event.target.value)} className={supplierField} /></SupplierField>
    <SupplierField label="Permitted-channel or agreement reference"><input name="permissionReference" required maxLength={1000} value={permissionReference} onChange={(event) => setPermissionReference(event.target.value)} className={supplierField} /></SupplierField>
    <SupplierField label="Completed handoff date and time (UTC)"><input name="occurredAt" required type="datetime-local" step={1} value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} className={supplierField} /></SupplierField>
    <p className="text-sm">Use non-sensitive references. Keep buyer details, credentials and private download links out of these fields.</p>
    <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="size-5 shrink-0 accent-primary" />I made the exact purchased files available through this permitted channel.</label>
    <button type="submit" disabled={!confirmed} aria-busy={transport.busy} className={supplierButton}>Record completed manual handoff</button>
  </fieldset><SupplierFeedback busy={transport.busy} error={transport.error} message={transport.message} /></form>;
}
