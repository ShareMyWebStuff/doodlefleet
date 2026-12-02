"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Choice = { id: string; label: string };
export function QueuePreviewForm({ workspaceId, versions, single = false }: { workspaceId: string; versions: Choice[]; single?: boolean }) {
  const router = useRouter(); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const pending = useRef(false); const submission = useRef<{ signature: string; key: string } | null>(null);
  if (!versions.length) return null;
  return <form className={single ? "mt-4" : "mt-4 space-y-4"} aria-busy={busy} onSubmit={async (event) => {
    event.preventDefault(); if (pending.current) return;
    const data = new FormData(event.currentTarget);
    const versionIds = single ? [versions[0].id] : data.getAll("versionIds").map(String);
    if (!versionIds.length || versionIds.length > 25) { setError("Select between 1 and 25 artwork versions."); return; }
    const maxEdge = single ? 1600 : Number(data.get("maxEdge"));
    const signature = JSON.stringify({ versionIds: [...versionIds].sort(), maxEdge });
    if (submission.current?.signature !== signature) submission.current = { signature, key: crypto.randomUUID() };
    pending.current = true; setBusy(true); setError("");
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/jobs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestKey: submission.current.key, versionIds, settings: { maxEdge } }), cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The preview job could not be queued. Retry this request.");
      router.push(`/workspaces/${workspaceId}/jobs/${result.job.id}`);
    } catch (error) { setError(error instanceof Error ? error.message : "The preview job could not be queued. Retry this request."); }
    finally { pending.current = false; setBusy(false); }
  }}>
    {!single && <><fieldset disabled={busy} className="min-w-0 space-y-2"><legend className="mb-3 text-sm font-semibold">Select exact versions for this batch</legend>{versions.map((version, index) => <label key={version.id} className="flex min-h-11 items-start gap-3 text-sm [overflow-wrap:anywhere]"><input type="checkbox" name="versionIds" value={version.id} defaultChecked={versions.length === 1 && index === 0} className="mt-1 size-4 shrink-0" />{version.label}</label>)}</fieldset><label className="block text-sm font-medium">Preview longest edge<select name="maxEdge" defaultValue="1600" disabled={busy} className="mt-2 min-h-11 max-w-full rounded-lg border bg-background px-3 py-2 text-base"><option value="512">512 pixels</option><option value="1024">1024 pixels</option><option value="1600">1600 pixels</option></select></label><p className="text-sm text-muted-foreground">A PNG preview preserves proportions and transparency. Each selected version is processed independently. Original masters stay unchanged; you can leave after queuing.</p></>}
    <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">{busy ? "Queuing preview…" : single ? "Generate preview" : "Generate selected previews"}</button>
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
  </form>;
}
