"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import { validateDigitalManifest, type DigitalFilePackDetail, type DigitalManifestFile } from "@/lib/digital-file-packs/policy";

export function ExactDigitalPreview({ file, href }: { file: DigitalManifestFile; href: string }) {
  const [open, setOpen] = useState(false);
  return <div className="mt-4"><button type="button" className={supplierButton} aria-expanded={open} onClick={() => setOpen((value) => !value)}>{open ? "Hide" : "Preview"} exact file: {file.filename}</button>{open && <div className="mt-4 min-w-0 rounded-lg border p-3"><Image unoptimized src={href} alt={`Exact buyer file: ${file.filename}, ${file.ratio}`} width={file.width} height={file.height} className="max-h-[36rem] w-full object-contain" /><p className="mt-3 text-xs">This is the stored file in this manifest, shown at screen size. Download it to inspect its full resolution.</p></div>}</div>;
}

export function DigitalPackEditor({ data }: { data: DigitalFilePackDetail }) {
  const transport = useWorkspaceSave("The digital pack draft could not be saved.");
  const [rows, setRows] = useState(() => (data.current?.manifest.files ?? []).map((file) => ({ id: file.id, printApprovalId: file.printApprovalId, filename: file.filename })));
  const focusNewRow = useRef(false), addButton = useRef<HTMLButtonElement>(null);
  const destination = data.destination;
  const candidate = { channel: destination.channel ?? "", files: rows.flatMap((row) => { const selected = data.options.find((file) => file.printApprovalId === row.printApprovalId); return selected ? [{ ...selected, id: row.id, filename: row.filename }] : []; }) };
  const validation = validateDigitalManifest(candidate);
  return <section id="digital-file-pack-editor" tabIndex={-1} className="mt-6 min-w-0 scroll-mt-6 rounded-xl border p-5 sm:p-6" aria-labelledby="digital-edit-heading"><h2 id="digital-edit-heading" className="text-xl font-semibold">Prepare the buyer&apos;s files</h2>
    <p className="mt-3 text-sm">Choose approved print outputs and buyer-facing filenames. Save incomplete work at any time. Saving a replacement draft keeps the released version in force.</p>
    {!data.options.length && <p className="mt-3 text-sm">No approved print outputs are available. Prepare, inspect and approve print files in Studio → Artwork first.</p>}
    <form data-testid="digital-pack-form" className="mt-5 space-y-5" onSubmit={async (event) => {
      event.preventDefault(); const body = { expectedVersion: data.pack?.currentRevision ?? 0, shopId: destination.shopId, channel: destination.channel, files: rows.filter((row) => row.printApprovalId).map(({ printApprovalId, filename }) => ({ printApprovalId, filename })) };
      await transport.save(`/api/workspaces/${data.access.id}/listing-library/${data.listing.id}/digital-files`, "PATCH", { ...body, requestKey: transport.requestKey(body) }, "Digital pack draft saved.");
    }}><fieldset disabled={transport.busy} className="min-w-0 space-y-5"><legend className="sr-only">Exact print files and filenames</legend>
      <ol className="space-y-5">{rows.map((row, index) => {
        const selected = data.options.find((file) => file.printApprovalId === row.printApprovalId);
        return <li key={row.id} className="min-w-0 rounded-lg border p-4"><h3 className="font-semibold">File {index + 1}</h3>
          <SupplierField label={`Approved print output for file ${index + 1}`}><select name={`print-${index}`} ref={index === rows.length - 1 ? (element) => { if (element && focusNewRow.current) { focusNewRow.current = false; element.focus(); } } : undefined} value={row.printApprovalId} onChange={(event) => {
            const option = data.options.find((file) => file.printApprovalId === event.target.value);
            setRows((current) => current.map((item) => item.id === row.id ? { ...item, printApprovalId: event.target.value, filename: option?.filename ?? item.filename } : item));
          }} className={supplierField}><option value="">Choose an approved file</option>{row.printApprovalId && !selected && <option value={row.printApprovalId}>Saved source unavailable - choose a replacement</option>}{data.options.map((file) => <option key={file.printApprovalId} value={file.printApprovalId}>{file.title} / {file.size.width} × {file.size.height} {file.size.unit} / {file.ratio} / {file.format.toUpperCase()} / {file.byteSize.toLocaleString("en-GB")} bytes</option>)}</select></SupplierField>
          <div className="mt-4"><SupplierField label={`Buyer-facing filename for file ${index + 1}`}><input name={`filename-${index}`} maxLength={200} value={row.filename} onChange={(event) => setRows((current) => current.map((item) => item.id === row.id ? { ...item, filename: event.target.value } : item))} className={supplierField} /></SupplierField></div>
          {row.printApprovalId && !selected && <p role="status" className="mt-3 text-sm font-semibold">This saved source is unavailable. Its reference is preserved; choose a replacement or remove this file before saving.</p>}{selected && <p className="mt-3 text-sm">{selected.width} × {selected.height} pixels / {selected.size.width} × {selected.size.height} {selected.size.unit} / {selected.ratio} / {selected.format.toUpperCase()} / {selected.byteSize.toLocaleString("en-GB")} bytes</p>}
          <button type="button" className={supplierButton + " mt-4"} onClick={() => { setRows((current) => current.filter((item) => item.id !== row.id)); addButton.current?.focus(); }}>Remove file {index + 1}</button>
        </li>;
      })}</ol>
      <div className="flex flex-wrap gap-4"><button ref={addButton} type="button" disabled={!data.options.length || rows.length >= 20} className={supplierButton} onClick={() => { focusNewRow.current = true; setRows((current) => [...current, { id: crypto.randomUUID(), printApprovalId: "", filename: "" }]); }}>Add approved file</button><button type="submit" disabled={!destination.shopId || !destination.channel} aria-busy={transport.busy} className={supplierButton}>Save digital pack draft</button></div>
      {!validation.valid && <div className="rounded-lg border p-4" role="status"><h3 className="font-semibold">Still needed before release</h3><ul className="mt-3 list-disc space-y-2 pl-5 text-sm">{validation.issues.map((issue, index) => <li key={`${issue.code}:${index}`}>{issue.message} {issue.fix}</li>)}</ul><p className="mt-3 text-sm">The draft can still be saved.</p></div>}
    </fieldset><SupplierFeedback busy={transport.busy} error={transport.error} message={transport.message} /></form>
  </section>;
}

export function ReleaseDigitalPack({ data }: { data: DigitalFilePackDetail }) {
  const transport = useWorkspaceSave("The exact digital pack could not be released.");
  const [confirmed, setConfirmed] = useState(false), current = data.current;
  if (!current || current.status === "released") return null;
  return <section className="mt-6 rounded-xl border p-5 sm:p-6"><h2 className="text-xl font-semibold">Release this saved pack</h2><p className="mt-3 text-sm">Release makes version {current.number} effective for later purchases of {data.listing.title} at {data.destination.name}. It records the exact file manifest locally. Listing sign-off and uploading files to Etsy are separate steps.</p>
    {!data.permissions.canRelease ? <p className="mt-3 text-sm">{data.permissions.blockedReason ?? "The workspace owner must release this pack."}</p> : <form data-testid="digital-release-form" className="mt-4 space-y-4" onSubmit={async (event) => {
      event.preventDefault(); const body = { revisionId: current.id, fingerprint: current.fingerprint, confirmed: true };
      await transport.save(`/api/workspaces/${data.access.id}/listing-library/${data.listing.id}/digital-files/release`, "POST", { ...body, requestKey: transport.requestKey(body) }, "The exact saved digital pack is released.");
    }}><fieldset disabled={transport.busy || !current.validation.valid} className="space-y-4"><legend className="sr-only">Confirm the saved digital file pack</legend><label className="flex min-h-11 items-center gap-3 text-sm"><input required type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="size-5 shrink-0 accent-primary" />I inspected these exact files, names and destination.</label><button type="submit" disabled={!confirmed} aria-busy={transport.busy} className={supplierButton}>Release saved pack</button></fieldset>{!current.validation.valid && <p className="text-sm">Resolve the saved manifest&apos;s blocking issues before release.</p>}<SupplierFeedback busy={transport.busy} error={transport.error} message={transport.message} /></form>}
  </section>;
}
