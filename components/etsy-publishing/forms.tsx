"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, supplierButton } from "@/components/suppliers/shared";
import { artworkLink } from "@/components/artwork/presentation";
import type { EtsyPublishingDetail, EtsyPublishingJob } from "@/lib/etsy-publishing/policy";

export function EtsyPublishConfirmation({ workspaceId, listingId, signoffId, fingerprint }: { workspaceId: string; listingId: string; signoffId: string; fingerprint: string }) {
  const router = useRouter(), pending = useRef(false), generation = useRef(0), request = useRef<string | null>(null);
  const [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useLayoutEffect(() => { const active = ++generation.current; return () => { generation.current = active + 1; pending.current = false; setBusy(false); }; }, []);
  return <form className="mt-6 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); if (pending.current || !confirmed) return; const active = generation.current; pending.current = true; setBusy(true); setError(""); request.current ??= crypto.randomUUID();
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/listing-library/${listingId}/publish`, { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ signoffId, fingerprint, requestKey: request.current, confirmed: true }) });
      const result = await response.json(); if (active !== generation.current) return;
      if (!response.ok) { setError(result.error ?? "This listing could not be queued."); if (response.status === 409 && ["signoffId", "approval", "fingerprint"].includes(result.field)) router.push(`/workspaces/${workspaceId}/listings/${listingId}/publication?publish=review-required`); return; }
      router.push(`/workspaces/${workspaceId}/publishing/${(result as EtsyPublishingDetail).job.id}`); router.refresh();
    } catch { if (active === generation.current) setError("The publishing request could not be checked. Retry this confirmation to recover the same job."); }
    finally { if (active === generation.current) { pending.current = false; setBusy(false); } }
  }}><fieldset disabled={busy} className="space-y-4"><label className="flex min-h-11 items-start gap-3 rounded-lg border p-4"><input type="checkbox" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 size-5 shrink-0 accent-primary" /><span>I reviewed this exact revision, destination, hero and prices. Publish it to Etsy; I understand Etsy may charge a listing fee.</span></label><button type="submit" disabled={!confirmed} aria-busy={busy} className={supplierButton}>{busy ? "Queuing publication…" : "Confirm and publish to Etsy"}</button></fieldset>{error && <div role="alert" className="rounded-lg border p-4"><p>{error}</p><Link href={`/workspaces/${workspaceId}/listings/${listingId}/publication`} prefetch={false} className={artworkLink + " mt-3 inline-block"}>Return to listing sign-off</Link></div>}<p className="text-sm text-muted-foreground">Confirmation creates one durable job. Leaving this page does not stop the worker. Retrying this confirmation recovers the same job.</p></form>;
}

export function EtsyPublishingRetry({ workspaceId, job }: { workspaceId: string; job: EtsyPublishingJob }) {
  const transport = useWorkspaceSave("The saved publishing job could not be resumed.");
  const [choice, setChoice] = useState(false), intent = useRef(0);
  async function retry(reconcileListingId?: string) {
    const body = { ...(reconcileListingId ? { reconcileListingId } : {}) };
    await transport.save(`/api/workspaces/${workspaceId}/publishing/${job.id}/retry`, "POST", { ...body, requestKey: transport.requestKey({ ...body, attempt: job.attemptCount, intent: intent.current }) }, "The existing job is queued for another check. An uncertain create is never sent again.", () => { intent.current += 1; });
  }
  return <div className="mt-5 space-y-4">{job.uniqueExactCandidateId && <div className="rounded-lg border p-4"><p className="font-semibold">One exact-content Etsy draft needs your identity confirmation</p><p className="mt-2 text-sm">Etsy does not supply a create idempotency key. Inspect draft {job.uniqueExactCandidateId} in this shop before confirming that it belongs to this attempt.</p><label className="mt-3 flex min-h-11 items-center gap-3"><input type="checkbox" checked={choice} onChange={(event) => setChoice(event.target.checked)} className="size-5 shrink-0 accent-primary" /><span>I checked this Etsy draft and confirm it is the listing created by this publishing attempt.</span></label><button type="button" disabled={transport.busy || !choice} onClick={() => { void retry(job.uniqueExactCandidateId!); }} className={supplierButton}>Use this existing Etsy draft</button></div>}{job.canRetry && <button type="button" disabled={transport.busy} onClick={() => { void retry(); }} className={supplierButton}>{job.errorKind === "outcome_unknown" || job.reconciliation ? "Check remote outcome again" : "Resume existing publishing job"}</button>}<SupplierFeedback error={transport.error} message={transport.message} /></div>;
}

export function RefreshEtsyPublishing() { const router = useRouter(); return <button type="button" onClick={() => router.refresh()} className={supplierButton}>Refresh saved progress</button>; }
