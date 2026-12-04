"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import { artworkLink } from "@/components/artwork/presentation";
import { ImpactEvidence } from "@/components/catalogue-impact/references";
import type { CatalogueImpactDetail, ImpactOperation, ImpactSource } from "@/lib/catalogue-impact/policy";

export function CreateImpactForm({ workspaceId, source, operations, replacements, operation: initialOperation, replacementId: initialReplacement }: { workspaceId: string; source: ImpactSource; operations: readonly ImpactOperation[]; replacements: ImpactSource[]; operation?: string; replacementId?: string }) {
  const router = useRouter(), transport = useWorkspaceSave("The change impact could not be prepared.");
  const [operation, setOperation] = useState<ImpactOperation>(operations.includes(initialOperation as ImpactOperation) ? initialOperation as ImpactOperation : operations[0]);
  const [reason, setReason] = useState("");
  const [replacementId, setReplacementId] = useState(replacements.some((item) => item.id === initialReplacement) ? initialReplacement! : "");
  return <form data-testid="impact-preview-form" className="mt-5 space-y-5" onSubmit={async (event) => {
    event.preventDefault(); const body = { sourceKind: source.kind, sourceId: source.id, operation, ...(reason.trim() ? { reason } : {}), ...(operation === "replace" ? { replacementId } : {}) };
    await transport.save<CatalogueImpactDetail>(`/api/workspaces/${workspaceId}/catalogue-impact`, "POST", { ...body, requestKey: transport.requestKey(body) }, "Impact preview prepared.", (result) => router.push(`/workspaces/${workspaceId}/catalogue-impact/${result.preview.id}`), false);
  }}><fieldset disabled={transport.busy} className="min-w-0 space-y-5"><legend className="sr-only">Choose this exact lifecycle change</legend>
    <SupplierField label="Action"><select name="operation" value={operation} onChange={(event) => setOperation(event.target.value as ImpactOperation)} className={supplierField}>{operations.map((value) => <option key={value} value={value}>{value === "withdraw" ? "Withdraw supplier option" : value === "retire" ? "Retire from new work" : value === "replace" ? "Replace with a saved version" : value === "delete" ? "Inspect deletion protection" : "Archive from new selections"}</option>)}</select></SupplierField>
    {operation === "replace" && <><SupplierField label="Exact replacement version"><select name="replacementId" required value={replacementId} onChange={(event) => setReplacementId(event.target.value)} className={supplierField}><option value="">Choose a saved replacement</option>{replacements.map((item) => <option key={item.id} value={item.id}>{item.title}{item.version !== null ? ` / version ${item.version}` : ""}</option>)}</select></SupplierField>{!replacements.length && <p className="text-sm">Create or upload a replacement on the source record, then return to choose its exact version.</p>}</>}
    <SupplierField label={operation === "withdraw" ? "Reason for withdrawal" : "Change note (optional)"}><textarea name="reason" required={operation === "withdraw"} rows={3} maxLength={2000} value={reason} onChange={(event) => setReason(event.target.value)} className={supplierField} /></SupplierField>
    <p className="text-sm">Preview lists the current dependencies. It changes no listing, approval, file or supplier mapping.</p><button type="submit" disabled={operation === "replace" && !replacementId} aria-busy={transport.busy} className={supplierButton}>Preview impact</button>
  </fieldset><SupplierFeedback busy={transport.busy} error={transport.error} message={transport.message} /></form>;
}

export function ReviewImpact({ initial }: { initial: CatalogueImpactDetail }) {
  const router = useRouter(), pending = useRef(false), requestKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const [data, setData] = useState(initial), [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const heading = useRef<HTMLHeadingElement>(null), cancellation = useWorkspaceSave("This impact preview could not be cancelled.");
  const { preview, access } = data;
  return <>
    <ImpactEvidence preview={preview} />
    <section className="mt-6 rounded-xl border p-5 sm:p-6"><h2 ref={heading} tabIndex={-1} className="text-xl font-semibold focus:outline-2 focus:outline-offset-4 focus:outline-ring">{preview.status === "confirmed" ? "Change confirmed" : preview.status === "cancelled" ? "Preview cancelled" : "Review and confirm this change"}</h2>
      {preview.status === "confirmed" ? <p role="status" className="mt-3 text-sm">The saved results below belong to this exact confirmation. New outputs require their existing inspection and approval steps.</p> : preview.status === "cancelled" ? <p role="status" className="mt-3 text-sm">This preview made no lifecycle change. Return to the source to prepare another preview.</p> : <form data-testid="impact-confirm-form" className="mt-5 space-y-4" onSubmit={async (event) => {
        event.preventDefault(); if (pending.current || !confirmed) return; pending.current = true; setBusy(true); setError(""); setMessage("");
        if (requestKey.current?.fingerprint !== preview.fingerprint) requestKey.current = { fingerprint: preview.fingerprint, key: crypto.randomUUID() };
        try {
          const response = await fetch(`/api/workspaces/${access.id}/catalogue-impact/${preview.id}/confirm`, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fingerprint: preview.fingerprint, requestKey: requestKey.current.key, confirmed: true }) });
          const result = await response.json() as CatalogueImpactDetail & { error?: string; currentImpact?: CatalogueImpactDetail };
          if (!response.ok) { setError(result.error ?? "The change could not be confirmed."); if (result.currentImpact) { setData(result.currentImpact); setConfirmed(false); setMessage("The impact changed. Review the updated records and explicitly confirm again."); heading.current?.focus(); } return; }
          setData(result); setConfirmed(false); setMessage("Lifecycle change confirmed. Existing live media and historical files remain pinned."); router.refresh();
        } catch { setError("The result could not be read. Retry the same confirmation to recover its persisted result."); }
        finally { pending.current = false; setBusy(false); }
      }}><fieldset disabled={busy || cancellation.busy || !preview.canConfirm} className="space-y-4"><legend className="sr-only">Confirm the exact reviewed source and affected work</legend><label className="flex min-h-11 items-center gap-3 text-sm"><input required type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="size-5 shrink-0 accent-primary" />I reviewed this exact source version, affected records and retained history.</label><button type="submit" disabled={!confirmed} aria-busy={busy} className={supplierButton}>Confirm reviewed change</button></fieldset></form>}
      {!["confirmed", "cancelled"].includes(preview.status) && <button type="button" className={supplierButton + " mt-4"} disabled={busy || cancellation.busy} onClick={async () => {
        const body = { previewId: preview.id }; await cancellation.save<CatalogueImpactDetail>(`/api/workspaces/${access.id}/catalogue-impact/${preview.id}/cancel`, "POST", { requestKey: cancellation.requestKey(body) }, "Preview cancelled.", setData, false);
      }}>Cancel preview</button>}
      <div className="mt-4"><SupplierFeedback busy={busy} error={error || cancellation.error} message={message || cancellation.message} /></div>
      <Link href={preview.source.href} prefetch={false} className={artworkLink + " mt-4 inline-block"}>Return to the source record</Link>
    </section>
    {preview.effects.length > 0 && <section className="mt-6 rounded-xl border p-5 sm:p-6"><h2 className="text-xl font-semibold">Regeneration and follow-up work</h2><ul className="mt-4 space-y-5">{preview.effects.map((effect) => <li key={effect.id} className="min-w-0 rounded-lg border p-4"><p className="font-semibold">{effect.kind.replaceAll("_", " ")} / {effect.status.replaceAll("_", " ")}</p>{effect.reason && <p className="mt-2 text-sm [overflow-wrap:anywhere]">{effect.reason}</p>}{effect.href && <Link href={effect.href} prefetch={false} className={artworkLink + " mt-3 inline-block"}>{effect.jobId ? "Open generated version and review progress" : "Open the next action"}</Link>}</li>)}</ul></section>}
  </>;
}
