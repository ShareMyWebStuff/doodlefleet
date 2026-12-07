"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { EtsyCatalogueRecord } from "@/lib/etsy-imports/catalogue";

type Props = { workspaceId: string; shopId: string; initial: EtsyCatalogueRecord };
type Command = "ensure" | "refresh" | "retry" | "run";
const button = "min-h-11 rounded-lg border px-4 py-2 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50";

export function EtsyCatalogueControls({ workspaceId, shopId, initial }: Props) {
  const router = useRouter(), [data, setData] = useState(initial), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const started = useRef(false), active = useRef(false);
  const endpoint = `/api/workspaces/${workspaceId}/shops/${shopId}/etsy-catalogue`;

  useEffect(() => { if (!active.current) setData(initial); }, [initial]);

  async function command(action: Command) {
    if (active.current) return;
    active.current = true; setBusy(true); setError("");
    try {
      async function post(next: Command) {
        const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: next, ...(next === "refresh" ? { requestKey: crypto.randomUUID() } : {}) }) });
        const body = await response.json();
        if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "The Etsy catalogue could not be refreshed.");
        const result = body as EtsyCatalogueRecord; setData(result); return result;
      }
      const result = await post(action);
      if (action !== "run" && result.sync.status === "queued") await post("run");
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The Etsy catalogue could not be refreshed. Retry from this shop.");
    } finally { active.current = false; setBusy(false); }
  }

  useEffect(() => {
    if (started.current || !initial.permissions.canRead) return;
    if (initial.sync.autoStart || initial.sync.status === "queued") {
      const timer = setTimeout(() => {
        if (started.current) return;
        started.current = true;
        void command(initial.sync.autoStart ? "ensure" : "run");
      }, 0);
      return () => clearTimeout(timer);
    }
    // A shop visit starts at most one automatic request. Durable server leases
    // also combine concurrent tabs and React's development effect replay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.sync.autoStart, initial.sync.status, initial.permissions.canRead]);

  useEffect(() => {
    if (!data.permissions.canRead) return;
    if (!busy && data.sync.status !== "queued" && data.sync.status !== "running") return;
    if (data.sync.interrupted) return;
    let stopped = false;
    const timer = setInterval(async () => {
      try {
        const response = await fetch(endpoint, { cache: "no-store" });
        if (!response.ok) return;
        const result = await response.json() as EtsyCatalogueRecord;
        if (stopped) return;
        setData(result);
        if (result.sync.status === "succeeded" || result.sync.status === "failed" || result.sync.interrupted) router.refresh();
      } catch { /* The retained catalogue remains usable while polling retries. */ }
    }, 1500);
    return () => { stopped = true; clearInterval(timer); };
  }, [busy, data.sync.status, data.sync.interrupted, data.permissions.canRead, endpoint, router]);

  const running = data.permissions.canRead && (busy || data.sync.status === "queued" || data.sync.status === "running" && !data.sync.interrupted);
  const progress = data.sync.progress;
  const message = !data.permissions.canRead ? "Authorise Etsy listing reads to load or refresh this shop's catalogue." : data.sync.interrupted ? "The previous import was interrupted. Retry to continue loading this shop." : running
    ? progress?.phase === "inventory" ? `Checking inventory and SKUs: ${progress.checked} of ${progress.total ?? progress.fetched} listings.` : `Reading Etsy listing pages: ${progress?.fetched ?? 0} listings found.`
    : data.sync.status === "failed" ? "The last refresh did not finish. Your saved catalogue remains available." : data.sync.lastSuccessfulRefresh ? "The saved Etsy catalogue is ready." : "The Etsy catalogue has not been loaded yet.";
  return <div className="space-y-3">
    <p role="status" aria-live="polite" aria-atomic="true" className="text-sm">{message}</p>
    {running && progress?.phase === "inventory" && progress.total !== null && progress.total > 0 && <progress aria-label="Etsy listings checked" max={progress.total} value={progress.checked} className="h-3 w-full" />}
    {(error || data.sync.lastError) && <p role="alert" className="text-sm text-destructive [overflow-wrap:anywhere]">{error || data.sync.lastError}</p>}
    {data.permissions.canRead && <button type="button" className={button} disabled={running} aria-busy={running} onClick={() => void command(data.sync.status === "failed" || data.sync.interrupted ? "retry" : "refresh")}>{running ? "Refreshing Etsy listings…" : data.sync.status === "failed" || data.sync.interrupted ? "Retry Etsy import" : "Refresh from Etsy"}</button>}
  </div>;
}
