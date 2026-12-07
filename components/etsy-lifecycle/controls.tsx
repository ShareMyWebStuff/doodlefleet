"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { LifecycleJobRecord } from "@/lib/etsy-lifecycle/policy";
import type { EtsyLifecycleAction } from "@/lib/etsy/lifecycle-provider";

type Props = { workspaceId: string; shopId: string; externalListingId: string; title: string; shopName: string; state: string; canState: boolean; canDelete: boolean };
const labels = { deactivate: "Deactivate on Etsy", activate: "Reactivate on Etsy", delete: "Delete permanently from Etsy" };
export function EtsyListingLifecycleControls({ workspaceId, shopId, externalListingId, title, shopName, state, canState, canDelete }: Props) {
  const router = useRouter(), dialog = useRef<HTMLDialogElement>(null);
  const [job, setJob] = useState<LifecycleJobRecord | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [message, setMessage] = useState<string | null>(null), [confirmed, setConfirmed] = useState(false);
  const api = `/api/workspaces/${encodeURIComponent(workspaceId)}/shops/${encodeURIComponent(shopId)}/etsy-listings/${encodeURIComponent(externalListingId)}/lifecycle`;
  const history = `/workspaces/${encodeURIComponent(workspaceId)}/shops/${encodeURIComponent(shopId)}/listings/${encodeURIComponent(externalListingId)}/lifecycle`;
  async function request(path: string, input: Record<string, unknown>) {
    const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
    const body = await response.json(); if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "The Etsy action could not be checked.");
    return body.job as LifecycleJobRecord;
  }
  async function preview(action: EtsyLifecycleAction) {
    if (busy) return; setBusy(true); setError(null); setMessage(null); setConfirmed(false);
    try { const next = await request(api, { action, requestKey: crypto.randomUUID() }); setJob(next); dialog.current?.showModal(); }
    catch (error) { setError(error instanceof Error ? error.message : "The listing preview could not be loaded."); }
    finally { setBusy(false); }
  }
  function cancel() { dialog.current?.close(); setJob(null); setConfirmed(false); }
  async function apply() {
    if (!job || busy || !confirmed) return; setBusy(true); setError(null);
    try {
      const next = await request(`${api}/${job.id}`, { action: "confirm", fingerprint: job.fingerprint, confirmed: true, ...(job.action === "delete" ? { confirmationTitle: job.title, confirmationShop: job.externalShopName } : {}) });
      setJob(next); dialog.current?.close();
      setMessage(next.status === "completed" ? `${labels[next.action]} confirmed by Etsy. Local records and history are retained.` : next.lastError ?? "The saved action needs a check before another attempt."); router.refresh();
    } catch (error) { setError(error instanceof Error ? error.message : "The Etsy action could not be confirmed."); }
    finally { setBusy(false); }
  }
  async function reconcile() {
    if (!job || busy) return; setBusy(true); setError(null);
    try { const next = await request(`${api}/${job.id}`, { action: "reconcile" }); setJob(next); setMessage(next.status === "completed" ? "Etsy confirmed the saved action. Local history is retained." : next.lastError); router.refresh(); }
    catch (error) { setError(error instanceof Error ? error.message : "The saved action could not be checked."); }
    finally { setBusy(false); }
  }
  return <div className="mt-4 min-w-0 space-y-3">
    <div className="flex flex-wrap items-start gap-3">
      {canState && state === "active" && <Button type="button" variant="outline" disabled={busy} onClick={() => preview("deactivate")}>Deactivate on Etsy</Button>}
      {canState && state === "inactive" && <Button type="button" variant="outline" disabled={busy} onClick={() => preview("activate")}>Reactivate on Etsy</Button>}
      {state !== "deleted" && <details className="min-w-0"><summary className="min-h-11 cursor-pointer rounded px-3 py-2 text-sm font-medium underline underline-offset-4 focus-visible:outline-2">More listing actions</summary><div className="py-2">{canDelete ? <Button type="button" variant="destructive" className="h-auto min-h-11 whitespace-normal" disabled={busy} onClick={() => preview("delete")}>Delete permanently from Etsy</Button> : <Link href={`/workspaces/${workspaceId}/shops/${shopId}/connections`} prefetch={false} className="inline-flex min-h-11 items-center text-sm underline">Authorise separate Etsy deletion permission</Link>}</div></details>}
    </div>
    {!canState && ["active", "inactive"].includes(state) && <p className="text-sm text-muted-foreground">State changes need approved listing-write access and your shop&apos;s consent. <Link href={`/workspaces/${workspaceId}/shops/${shopId}/connections`} prefetch={false} className="underline">Review connection permissions</Link></p>}
    {message && <p role="status" className="text-sm [overflow-wrap:anywhere]">{message}</p>}
    {error && <p role="alert" className="text-sm text-destructive [overflow-wrap:anywhere]">{error}</p>}
    {job?.canReconcile && <Button type="button" variant="outline" disabled={busy} onClick={reconcile}>Check saved result with Etsy</Button>}
    <Link href={history} prefetch={false} className="inline-flex min-h-11 items-center text-sm underline underline-offset-4">Review Etsy action history</Link>
    <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); if (!busy) cancel(); }} className="m-auto w-[calc(100%_-_2rem)] max-w-xl rounded-xl border bg-card p-5 text-card-foreground backdrop:bg-black/50 sm:p-6" aria-labelledby={`lifecycle-title-${externalListingId}`}>
      <h2 id={`lifecycle-title-${externalListingId}`} className="text-xl font-semibold">{job ? labels[job.action] : "Review Etsy listing action"}</h2>
      <p className="mt-4 break-words font-semibold">{job?.title ?? title}</p><p className="mt-2 break-words text-sm">Shop: {job?.externalShopName ?? shopName} · Etsy listing {externalListingId}</p>
      <p className="mt-4 text-sm">{job?.action === "delete" ? "Etsy deletion is permanent and cannot be undone. Your local order history, financial records, mappings and audit trail will remain." : job?.action === "activate" ? "This makes the existing listing available to buyers. Only unexpired inactive listings are eligible here. Expired listings require a separate paid renewal on Etsy; this action does not renew or restock." : "Buyers will no longer be able to buy this listing. Its copy, images and inventory stay on Etsy so you can reactivate it later."}</p>
      <label className="mt-5 flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 size-5 shrink-0" disabled={busy} />I confirm this action for the named listing and shop.</label>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      <div className="mt-5 flex flex-wrap gap-3"><Button type="button" variant="outline" disabled={busy} onClick={cancel}>Cancel</Button><Button type="button" variant={job?.action === "delete" ? "destructive" : "default"} className="h-auto min-h-11 whitespace-normal" disabled={busy || !confirmed} onClick={apply}>{busy ? "Checking Etsy…" : job ? labels[job.action] : "Confirm"}</Button></div>
    </dialog>
  </div>;
}
