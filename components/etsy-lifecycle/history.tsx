"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { LifecycleJobRecord } from "@/lib/etsy-lifecycle/policy";

export function ReconcileEtsyListingAction({ job }: { job: LifecycleJobRecord }) {
  const router = useRouter(), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [message, setMessage] = useState<string | null>(null);
  async function reconcile() {
    if (busy) return; setBusy(true); setError(null);
    try {
      const response = await fetch(`/api/workspaces/${job.workspaceId}/shops/${job.shopId}/etsy-listings/${job.externalListingId}/lifecycle/${job.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reconcile" }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "The saved action could not be checked.");
      setMessage(body.job.status === "completed" ? "Etsy confirmed the saved action." : body.job.lastError ?? "The saved result was checked."); router.refresh();
    } catch (error) { setError(error instanceof Error ? error.message : "The saved result could not be checked."); }
    finally { setBusy(false); }
  }
  return <div className="mt-4 space-y-3"><Button type="button" variant="outline" disabled={busy} onClick={reconcile}>{busy ? "Checking Etsy…" : "Check saved result with Etsy"}</Button><p className="text-xs text-muted-foreground">This reads the current listing. It never repeats the saved write.</p>{message && <p role="status" className="text-sm">{message}</p>}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</div>;
}
