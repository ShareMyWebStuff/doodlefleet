"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";

type Counts = { total: number; queued: number; running: number; completed: number; failed: number };
type Job = { id: string; requester: { id: string; name: string }; createdAt: Date | string; status: string; counts: Counts };
type Item = {
  scene?: { id: string; batchId: string; revision: number };
  kind?: string; printPreparation?: { id: string; revision: number; artworkId: string } | null;
  id: string; artwork: { id: string; title: string }; inputVersion: { id: string; number: number; filename: string };
  settings: { maxEdge: number }; rendererVersion: string; status: string; attempts: number;
  lastError: string | null; nextAttemptAt: Date | string | null; completedAt: Date | string | null;
  result: { contentType: string; byteSize: number; width: number; height: number; sha256: string } | null; canRetry: boolean;
};
type Detail = { access: { id: string; name: string }; job: Job; items: Item[]; permissions: { canQueue: boolean } };
const labels: Record<string, string> = { queued: "Queued", running: "Running", completed: "Completed", failed: "Failed" };
function active(job: Job) { return job.counts.queued + job.counts.running > 0; }
export function JobsRefresh({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 5000);
    return () => clearInterval(timer);
  }, [enabled, router]);
  return enabled ? <p className="mt-3 text-xs text-muted-foreground">Active job counts refresh every five seconds while this page is visible. Processing continues when you leave.</p> : null;
}
export function RenderJobProgress({ workspaceId, initial }: { workspaceId: string; initial: Detail }) {
  const [data, setData] = useState(initial); const [message, setMessage] = useState(""); const [retrying, setRetrying] = useState<string | null>(null);
  const inFlightRetry = useRef(false);
  const retryGeneration = useRef(0);
  const isActive = active(data.job); const path = `/api/workspaces/${workspaceId}/jobs/${data.job.id}`;
  useEffect(() => {
    if (!isActive) return;
    const abort = new AbortController(); let inFlight = false; let stopped = false;
    async function refresh() {
      if (inFlight || stopped || inFlightRetry.current || document.visibilityState !== "visible") return;
      inFlight = true;
      const generation = retryGeneration.current;
      try {
        const response = await fetch(path, { cache: "no-store", signal: abort.signal });
        if (!response.ok) { if (response.status === 403 || response.status === 401) stopped = true; setMessage(response.status === 403 || response.status === 401 ? "Your access to this job is no longer available. Protected file requests are also denied." : "Progress could not be refreshed. Reload to check the saved job."); return; }
        const next = await response.json(); if (!stopped && generation === retryGeneration.current) { setData(next); setMessage(""); }
      } catch { if (!stopped) setMessage("Progress could not be refreshed. Reload to check the saved job."); }
      finally { inFlight = false; }
    }
    const timer = setInterval(() => { void refresh(); }, 2000);
    const onVisible = () => { void refresh(); }; document.addEventListener("visibilitychange", onVisible);
    return () => { stopped = true; abort.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [path, isActive]);
  async function retry(itemId: string) {
    if (inFlightRetry.current) return; inFlightRetry.current = true; retryGeneration.current++; setRetrying(itemId); setMessage("");
    try {
      const response = await fetch(`${path}/items/${itemId}/retry`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", cache: "no-store" });
      const result = await response.json(); if (!response.ok) throw new Error(result.error ?? "This failed item could not be retried.");
      setData(result);
    } catch (error) { setMessage(error instanceof Error ? error.message : "This failed item could not be retried."); }
    finally { setRetrying(null); inFlightRetry.current = false; }
  }
  const { job } = data;
  return <div className="mt-6">
    <section className={artworkCard} aria-labelledby="job-progress-heading"><h2 id="job-progress-heading" className="text-2xl font-semibold">{labels[job.status] ?? job.status}</h2><p role="status" aria-live="polite" className="mt-3 text-lg font-medium">{job.counts.completed} of {job.counts.total} completed</p><p className="mt-2 text-sm">{job.counts.queued} queued · {job.counts.running} running · {job.counts.failed} failed</p><progress aria-label="Completed render items" value={job.counts.completed} max={job.counts.total || 1} className="mt-4 h-3 w-full accent-primary" /><p className="mt-3 text-sm text-muted-foreground">Requested by {job.requester.name} · <ArtworkTime value={job.createdAt} /></p>{isActive && <p className="mt-3 text-sm text-muted-foreground">Updates every two seconds while this page is visible. You can close this page and return from Jobs and alerts.</p>}{job.counts.failed > 0 && <p className="mt-3 text-sm">Failed items need attention. Their successful neighbours remain available.</p>}{message && <p role="alert" className="mt-3 text-sm text-destructive">{message}</p>}</section>
    <ol className="mt-6 space-y-5">{data.items.map((item) => {
      const resultPath = `${path}/items/${item.id}/file`;
      return <li key={item.id} className={artworkCard}><h3 className="text-xl font-semibold [overflow-wrap:anywhere]">{item.artwork.title} · Version {item.inputVersion.number}</h3><p className="mt-2 text-sm font-medium">{labels[item.status] ?? item.status}</p><p className="mt-2 text-sm [overflow-wrap:anywhere]">Source: {item.inputVersion.filename}</p><Link href={`/workspaces/${workspaceId}/artwork/${item.artwork.id}#version-${item.inputVersion.id}`} prefetch={false} className={artworkLink}>Open this exact artwork version</Link><p className="mt-2 text-xs text-muted-foreground">{item.kind === "scene" ? "Scene image" : item.kind?.startsWith("print-") ? "Print render" : "PNG preview"} · longest edge {item.settings.maxEdge}px · {item.attempts} {item.attempts === 1 ? "attempt" : "attempts"}</p>
        {item.scene && <Link href={`/workspaces/${workspaceId}/scene-images/${item.scene.batchId}#scene-${item.scene.id}`} prefetch={false} className={artworkLink + " mt-3 inline-block"}>Open ordered scene batch and review</Link>}{item.lastError && <p className="mt-3 whitespace-pre-wrap text-sm text-destructive">{item.lastError}</p>}{item.status === "queued" && item.attempts > 0 && item.nextAttemptAt && <p className="mt-2 text-xs text-muted-foreground">Next automatic attempt no earlier than <ArtworkTime value={item.nextAttemptAt} /></p>}
        {item.result && item.status === "completed" && <div className="mt-3"><p className="text-sm">{item.result.width} × {item.result.height} pixels · {(item.result.byteSize / 1024).toFixed(1)} KiB</p>{item.completedAt && <p className="mt-2 text-xs text-muted-foreground">Completed <ArtworkTime value={item.completedAt} /></p>}<div className="mt-2 flex flex-wrap gap-5"><a href={resultPath} target="_blank" rel="noreferrer" className={artworkLink}>{item.kind === "scene" ? "Open private scene image" : item.kind === "print-full" ? "Open private print file" : "Open private preview"}</a><a href={resultPath + "?download=1"} className={artworkLink}>{item.kind === "scene" ? "Download scene image" : item.kind === "print-full" ? "Download print file" : "Download preview"}</a></div><details className="mt-3 text-xs"><summary className="min-h-8 cursor-pointer">Output checksum and renderer</summary><p className="mt-2 break-all font-mono">SHA-256: {item.result.sha256}</p><p className="mt-2 [overflow-wrap:anywhere]">Renderer: {item.rendererVersion}</p></details></div>}
        {item.canRetry && item.status === "failed" && <button type="button" disabled={retrying !== null} onClick={() => { void retry(item.id); }} className="mt-4 min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-60">{retrying === item.id ? "Queuing retry…" : "Retry failed item"}</button>}
      </li>;
    })}</ol>
  </div>;
}
