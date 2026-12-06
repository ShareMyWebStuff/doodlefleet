"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import { BULK_FIELDS, type BulkField, type BulkListingDetail, type BulkScope, type BulkSelection } from "@/lib/bulk-listings/policy";
import type { ListingLibraryFilters } from "@/lib/listings/policy";

export type BulkPickerRecord = { id: string; title: string; shopId: string | null; shopName: string };
const labels = { selected: "Selected listings", page: "Current page", filtered: "All matching results" } as const;
function shopSummary(shops: { name: string; count: number }[]) { return shops.map((shop) => `${shop.name}: ${shop.count}`).join("; ") || "No matching listings"; }

export function BulkPreviewForm({ workspaceId, workspaceName, filters, records, pageSelection, filteredSelection, canEtsy }: {
  workspaceId: string; workspaceName: string; filters: ListingLibraryFilters; records: BulkPickerRecord[]; pageSelection: BulkSelection; filteredSelection: BulkSelection; canEtsy: boolean;
}) {
  const router = useRouter();
  const transport = useWorkspaceSave("The bulk preview could not be saved.");
  const [scope, setScope] = useState<BulkScope>("selected"), [selected, setSelected] = useState<string[]>([]);
  const [mode, setMode] = useState("local"), [fields, setFields] = useState<BulkField[]>(["description"]);
  const selectedRecords = records.filter((record) => selected.includes(record.id));
  const selectedShops = [...new Set(selectedRecords.map((record) => record.shopId))].map((id) => ({ name: selectedRecords.find((record) => record.shopId === id)!.shopName, count: selectedRecords.filter((record) => record.shopId === id).length }));
  const scopes = { selected: { count: selected.length, shops: selectedShops }, page: pageSelection, filtered: filteredSelection };
  const toggle = (field: BulkField) => setFields((before) => before.includes(field) ? before.filter((value) => value !== field) : [...before, field]);
  return <form className="mt-6 space-y-6" data-testid="bulk-preview-form" onSubmit={async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const changes: Record<string, string | string[]> = {};
    if (mode === "local") for (const field of fields) changes[field] = field === "tags" ? String(form.get(field) ?? "").split(/[,\n]/u).map((value) => value.trim()).filter(Boolean) : String(form.get(field) ?? "");
    const body = { scope, filters, ...(scope === "selected" ? { listingIds: selected } : {}), mode, ...(mode === "local" ? { changes, replaceOverrides: form.get("replaceOverrides") === "on" } : { fields }) };
    await transport.save<BulkListingDetail>(`/api/workspaces/${workspaceId}/bulk-listings`, "POST", { ...body, requestKey: transport.requestKey(body) }, "Exact bulk preview saved.", (result) => { router.push(`/workspaces/${workspaceId}/listings/bulk/${result.batch.id}`); }, false);
  }}>
    <p className="font-semibold">Preparing changes for {workspaceName}</p>
    <fieldset disabled={transport.busy} className="min-w-0 space-y-4"><legend className="text-xl font-semibold">Which listings?</legend>
      {(Object.keys(labels) as BulkScope[]).map((value) => <label key={value} className="flex min-h-11 items-start gap-3 rounded-lg border p-4"><input type="radio" name="scope" value={value} checked={scope === value} onChange={() => setScope(value)} className="mt-1 size-5 shrink-0" /><span className="min-w-0"><strong>{labels[value]}: {scopes[value].count}</strong><span className="mt-1 block text-sm [overflow-wrap:anywhere]">{shopSummary(scopes[value].shops)}</span></span></label>)}
      {scope === "selected" && <div className="rounded-lg border p-4"><div className="flex flex-wrap gap-4"><button type="button" onClick={() => setSelected(records.map((record) => record.id))} className={supplierButton}>Select this page</button><button type="button" onClick={() => setSelected([])} className={supplierButton}>Clear selection</button></div><ul className="mt-4 space-y-2">{records.map((record) => <li key={record.id}><label className="flex min-h-11 items-start gap-3 rounded border p-3"><input type="checkbox" name="listingId" value={record.id} checked={selected.includes(record.id)} onChange={(event) => setSelected((before) => event.target.checked ? [...before, record.id] : before.filter((id) => id !== record.id))} className="mt-1 size-5 shrink-0" /><span className="min-w-0 [overflow-wrap:anywhere]">{record.title}<span className="mt-1 block text-sm text-muted-foreground">{record.shopName}</span></span></label></li>)}</ul><p className="mt-3 text-sm">These choices are from the library page you opened. Use All matching results for every page.</p></div>}
      <p className="text-sm text-muted-foreground">Opening the preview saves its exact members and revisions. Later matching listings are not added to this batch.</p>
      <SupplierField label="Where changes will be applied"><select name="mode" value={mode} onChange={(event) => setMode(event.target.value)} className={supplierField}><option value="local">Local DoodleFleet drafts</option>{canEtsy && <option value="etsy">Etsy - signed-off saved local values</option>}</select></SupplierField>
      <p className="text-sm">{mode === "local" ? "The preview and local apply make no marketplace calls. Publication sign-off must be renewed for material edits before any later Etsy update." : "This reads Etsy for comparison and queues only the selected, already signed-off local fields. A current shop launch sign-off is required. To propose new wording, save a local batch and sign off its listings first."}</p>
      <fieldset className="min-w-0 space-y-4"><legend className="text-xl font-semibold">Fields to review</legend>{BULK_FIELDS.map((field) => <div key={field} className="min-w-0 rounded-lg border p-4"><label className="flex min-h-11 items-center gap-3 font-medium"><input type="checkbox" name="field" value={field} checked={fields.includes(field)} onChange={() => toggle(field)} className="size-5" />{field === "title" ? "Listing title" : field === "description" ? "Description" : "Tags"}</label>{mode === "local" && fields.includes(field) && <SupplierField label={field === "tags" ? "Proposed tags (comma or line separated)" : `Proposed ${field}`}>
        {field === "description" ? <textarea name={field} rows={5} maxLength={10000} className={supplierField} /> : field === "tags" ? <textarea name={field} rows={3} className={supplierField} /> : <input name={field} maxLength={200} required className={supplierField} />}
      </SupplierField>}</div>)}</fieldset>
      {mode === "local" && <label className="flex min-h-11 items-start gap-3 rounded-lg border p-4"><input type="checkbox" name="replaceOverrides" className="mt-1 size-5 shrink-0" /><span>Replace existing listing-specific values in the selected fields.<span className="mt-1 block text-sm">By default, existing copy is preserved. The preview identifies every preserved or unchanged value.</span></span></label>}
      <button type="submit" disabled={!scopes[scope].count || !fields.length} aria-busy={transport.busy} className={supplierButton}>{transport.busy ? "Saving exact preview..." : "Preview bulk changes"}</button>
    </fieldset>
    <SupplierFeedback error={transport.error} message={transport.message} busy={transport.busy} />
  </form>;
}

export function BulkListingAction({ data, action, label, itemId }: { data: BulkListingDetail; action: "approve" | "apply" | "retry" | "reconcile" | "correct"; label: string; itemId?: string }) {
  const router = useRouter();
  const transport = useWorkspaceSave("The bulk action could not be completed.");
  const intent = useRef(0);
  return <form className="space-y-3" data-testid={`bulk-${action}-form`} onSubmit={async (event) => {
    event.preventDefault(); const body = { fingerprint: data.batch.fingerprint, ...(action !== "correct" ? { confirmed: true } : {}), ...(itemId ? { itemId } : {}) };
    await transport.save<BulkListingDetail>(`/api/workspaces/${data.access.id}/bulk-listings/${data.batch.id}/${action}`, "POST", { ...body, requestKey: transport.requestKey({ ...body, intent: intent.current }) }, action === "correct" ? "Corrective local preview saved." : `${label} recorded for ${data.access.name}.`, (result) => { intent.current += 1; if (action === "correct") router.push(`/workspaces/${data.access.id}/listings/bulk/${result.batch.id}`); }, action !== "correct");
  }}>
    <p className="text-sm font-medium">Merchant workspace: {data.access.name}</p>
    <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirmed" required className="mt-1 size-5 shrink-0" /><span>{action === "approve" ? `I reviewed this fixed preview of ${data.batch.count} listings and approve only its recorded changes.` : action === "correct" ? "Create a new local preview using the previous Etsy values. No correction is applied yet." : `Confirm ${label.toLowerCase()} for this saved batch only.`}</span></label>
    <button type="submit" disabled={transport.busy} aria-busy={transport.busy} className={supplierButton}>{transport.busy ? "Saving changes..." : label}</button><SupplierFeedback error={transport.error} message={transport.message} busy={transport.busy} />
  </form>;
}

export function BulkListingProgress({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => { if (!active) return; const timer = window.setInterval(() => { if (!document.hidden) router.refresh(); }, 4000); return () => window.clearInterval(timer); }, [active, router]);
  return <button type="button" onClick={() => router.refresh()} className={supplierButton}>Refresh saved results</button>;
}
