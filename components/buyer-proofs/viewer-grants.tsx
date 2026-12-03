"use client";

import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { useRef } from "react";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import type { ProofViewers } from "@/lib/buyer-proofs/view-grants";

export function BuyerProofViewerGrants({ workspaceId, merchantName, lineId, data }: { workspaceId: string; merchantName: string; lineId: string; data: ProofViewers }) {
  const transport = useWorkspaceSave("Proof viewer access could not be saved.");
  const intent = useRef(0);
  const endpoint = `/api/workspaces/${workspaceId}/proofs/${lineId}/viewers`;
  return <section className="mt-6 rounded-xl border bg-card p-5 sm:p-6" aria-labelledby="proof-viewers-title"><h2 id="proof-viewers-title" className="text-xl font-semibold">Named proof viewers</h2><p className="mt-3 text-sm font-medium">Merchant: {merchantName}</p><p className="mt-3 text-sm">Grant a current Operator preview access to this one order line and its retained proof versions. They receive no authority to approve, share, regenerate or release its production file.</p>{data.people.length > 0 ? <form className="mt-5 space-y-4" onSubmit={async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const body = { userId: String(form.get("userId")), expiresAt: new Date(String(form.get("expiresAt"))).toISOString(), reason: String(form.get("reason") ?? "").trim(), confirmed: form.get("confirmed") === "on" };
      await transport.save(endpoint, "POST", { ...body, requestKey: transport.requestKey({ ...body, intent: intent.current }) }, `Preview-only access saved for ${merchantName}.`, () => { intent.current += 1; });
    } catch { transport.setError("Choose a current Operator, expiry and non-sensitive access reference."); }
  }}><fieldset disabled={transport.busy} className="min-w-0 space-y-4"><SupplierField label="Named workspace Operator"><select required name="userId" className={supplierField}>{data.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></SupplierField><SupplierField label="Preview access expires (within 31 days)"><input type="datetime-local" name="expiresAt" required className={supplierField} /></SupplierField><SupplierField label="Non-sensitive access reference"><input name="reason" maxLength={2000} required className={supplierField} /></SupplierField><label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" name="confirmed" required className="size-5" />I authorise preview access for this exact {merchantName} order line.</label><button type="submit" className={supplierButton}>{transport.busy ? "Saving access..." : "Grant preview-only access"}</button></fieldset></form> : <p className="mt-4 text-sm">Invite a named Operator to this workspace before granting proof preview access.</p>}
    <SupplierFeedback error={transport.error} message={transport.message} busy={transport.busy} />
    <ul className="mt-5 space-y-3">{data.grants.map((grant) => <li key={grant.id} className="min-w-0 rounded-lg border p-4"><p className="font-semibold">{grant.userName} - {grant.active ? "Preview access active" : grant.revokedAt ? "Revoked" : "Expired or workspace access changed"}</p><p className="mt-2 text-sm">Granted by {grant.grantedByName}; expires <time dateTime={new Date(grant.expiresAt).toISOString()}>{new Date(grant.expiresAt).toISOString().replace("T", " ").slice(0, 19)} UTC</time>.</p>{grant.active && <button type="button" disabled={transport.busy} className={supplierButton + " mt-3"} onClick={async () => { const body = { reason: "Owner revoked this exact line's preview-only grant.", requestKey: transport.requestKey({ action: "revoke", grantId: grant.id }) }; await transport.save(`${endpoint}/${grant.id}/revoke`, "POST", body, `Proof preview access revoked for ${merchantName}.`); }}>Revoke {grant.userName}&apos;s preview access</button>}</li>)}</ul>
  </section>;
}
