"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SupplierField as Field, SupplierFeedback, minorUnits, supplierButton, supplierField, useSupplierSave } from "@/components/suppliers/shared";

export function SupplierOptionForm({ workspaceId }: { workspaceId: string }) {
  const state = useSupplierSave(); const router = useRouter(); const [provenance, setProvenance] = useState("manual");
  return <form className="mt-5 space-y-6" onSubmit={(event) => {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    try {
      const input = { supplierName: String(data.get("supplierName")), supplierWebsite: String(data.get("supplierWebsite") ?? ""), name: String(data.get("name")), reference: String(data.get("reference")),
        variant: { size: String(data.get("size")), frame: String(data.get("frame")), finish: String(data.get("finish") ?? "") },
        requirements: { widthMm: Number(data.get("widthMm")), heightMm: Number(data.get("heightMm")), minPpi: Number(data.get("minPpi")), maxBytes: Math.round(Number(data.get("maxMiB")) * 1024 * 1024), formats: data.getAll("formats").map(String) },
        costs: { unitCostMinor: minorUnits(data.get("itemCost")), shippingCostMinor: minorUnits(data.get("deliveryCost")), sampleCostMinor: minorUnits(data.get("sampleCost")), currency: String(data.get("currency")) },
        markets: String(data.get("markets")).split(/[,\s]+/u).filter(Boolean), terms: String(data.get("terms")), provenance: { kind: provenance, reference: String(data.get("source")), ...(provenance === "verified" ? { checkedAt: new Date(String(data.get("checkedAt")) + "T00:00:00Z").toISOString() } : {}) } };
      void state.save<{ option: { id: string } }>(`/api/workspaces/${workspaceId}/suppliers/options`, "POST", { ...input, requestKey: state.requestKey(input) }, "Supplier option saved.", (result) => router.push(`/workspaces/${workspaceId}/suppliers/options/${result.option.id}`));
    } catch (error) { state.setError(error instanceof Error ? error.message : "Check the supplier fields."); }
  }}><fieldset disabled={state.busy} className="space-y-6">
    <section><h2 className="text-xl font-semibold">Supplier and exact option</h2><div className="mt-4 grid min-w-0 gap-5 sm:grid-cols-2">
      <Field label="Supplier name"><input name="supplierName" required defaultValue="PrintShrimp" maxLength={120} className={supplierField} /></Field>
      <Field label="Supplier website (optional)"><input name="supplierWebsite" type="url" placeholder="https://…" maxLength={1000} className={supplierField} /></Field>
      <Field label="Option name"><input name="name" required maxLength={200} placeholder="A3 light-oak print" className={supplierField} /></Field>
      <Field label="Supplier option reference"><input name="reference" required maxLength={200} placeholder="The supplier's own reference or local fixture reference" className={supplierField} /></Field>
      <Field label="Size"><input name="size" required maxLength={120} placeholder="A3" className={supplierField} /></Field>
      <Field label="Frame"><input name="frame" defaultValue="Unframed" maxLength={120} placeholder="Light oak" className={supplierField} /></Field>
      <Field label="Finish (optional)"><input name="finish" maxLength={120} className={supplierField} /></Field>
    </div></section>
    <section><h2 className="text-xl font-semibold">Print-file requirements</h2><p className="mt-2 text-sm text-muted-foreground">Enter the supplier&apos;s requirements. These are checked against the exact PP-015 approved file selected for each SKU.</p><div className="mt-4 grid min-w-0 gap-5 sm:grid-cols-2">
      <Field label="Required print width (mm)"><input name="widthMm" type="number" min="1" max="2000" step="0.001" required className={supplierField} /></Field><Field label="Required print height (mm)"><input name="heightMm" type="number" min="1" max="2000" step="0.001" required className={supplierField} /></Field>
      <Field label="Minimum required print resolution (PPI)"><input name="minPpi" type="number" min="1" max="1200" step="1" required defaultValue="300" className={supplierField} /></Field>
      <Field label="Maximum file size (MiB)"><input name="maxMiB" type="number" min="0.01" max="100" step="0.01" required defaultValue="50" className={supplierField} /></Field>
      <fieldset className="min-w-0 rounded-lg border p-4"><legend className="px-1 text-sm font-medium">Accepted file formats</legend><label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="formats" value="png" defaultChecked className="size-5" />PNG</label><label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="formats" value="jpeg" className="size-5" />JPEG</label></fieldset>
    </div></section>
    <section><h2 className="text-xl font-semibold">Costs and delivery</h2><div className="mt-4 grid min-w-0 gap-5 sm:grid-cols-2"><Field label="Currency"><select name="currency" defaultValue="GBP" className={supplierField}>{["GBP", "EUR", "USD", "CAD", "AUD"].map((currency) => <option key={currency}>{currency}</option>)}</select></Field>{[["itemCost", "Item cost"], ["deliveryCost", "Delivery cost"], ["sampleCost", "Quoted sample cost"]].map(([name, label]) => <Field key={name} label={`${label} (optional)`}><input name={name} type="number" min="0" step="0.01" className={supplierField} /></Field>)}<Field label="Supported destinations (country codes)"><input name="markets" required defaultValue="GB" placeholder="GB, IE" maxLength={300} className={supplierField} /></Field></div><p className="mt-3 text-sm text-muted-foreground">Blank costs are unrecorded; zero means no charge. Use country codes such as GB for the United Kingdom. UK is also accepted.</p><div className="mt-4"><Field label="Delivery terms and exception terms"><textarea name="terms" required maxLength={4000} rows={5} placeholder="Record delivery estimates, dispatch terms, damaged or missing parcels, replacements and other exceptions." className={supplierField} /></Field></div></section>
    <section><h2 className="text-xl font-semibold">Data source</h2><div className="mt-4 grid min-w-0 gap-5 sm:grid-cols-2"><Field label="Source status"><select value={provenance} onChange={(event) => setProvenance(event.target.value)} className={supplierField}><option value="manual">Operator-entered</option><option value="verified">Verified against a supplier source</option></select></Field><Field label="Source or verification reference"><input name="source" required maxLength={1000} placeholder="Fixture data, supplier quote or source URL" className={supplierField} /></Field>{provenance === "verified" && <Field label="Date checked"><input name="checkedAt" type="date" required className={supplierField} /></Field>}</div><p className="mt-3 text-sm text-muted-foreground">PeppyPress records your source and who entered it. You can use clearly labelled fixture data locally without placing an order. To change saved specifications later, create a replacement option and withdraw the old one.</p></section>
  </fieldset><button type="submit" disabled={state.busy} className={supplierButton + " bg-primary text-primary-foreground"}>{state.busy ? "Saving option…" : "Save supplier option"}</button><SupplierFeedback {...state} /></form>;
}

export function WithdrawSupplierOption({ workspaceId, optionId }: { workspaceId: string; optionId: string }) {
  const state = useSupplierSave();
  return <form className="mt-4 space-y-4" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); void state.save(`/api/workspaces/${workspaceId}/suppliers/options/${optionId}`, "PATCH", { reason: data.get("reason") }, "Supplier option withdrawn. Affected mappings are now blocked; inspection history is retained."); }}><fieldset disabled={state.busy}><Field label="Reason for withdrawal"><textarea name="reason" required maxLength={2000} rows={3} className={supplierField} /></Field></fieldset><button type="submit" disabled={state.busy} className={supplierButton}>{state.busy ? "Withdrawing…" : "Withdraw option"}</button><SupplierFeedback {...state} /></form>;
}
