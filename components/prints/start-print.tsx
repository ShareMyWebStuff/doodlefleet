"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export function StartPrint({ workspaceId, artworkId, versionId }: { workspaceId: string; artworkId: string; versionId: string }) {
  const router = useRouter(); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const pending = useRef(false); const requestKey = useRef<string | null>(null);
  useLayoutEffect(() => () => { pending.current = false; requestKey.current = null; setBusy(false); setError(""); }, []);
  return <form className="mt-4" onSubmit={async (event) => {
    event.preventDefault(); if (pending.current) return; pending.current = true; setBusy(true); setError(""); requestKey.current ??= crypto.randomUUID();
    try { const response = await fetch(`/api/workspaces/${workspaceId}/prints`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestKey: requestKey.current, artworkId, versionId }), cache: "no-store" }); const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "The print preparation could not be started."); router.push(`/workspaces/${workspaceId}/artwork/${artworkId}/prints/${data.preparation.id}`); }
    catch (error) { pending.current = false; setBusy(false); setError(error instanceof Error ? error.message : "The print preparation could not be started."); }
  }}><button type="submit" disabled={busy} className="min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-60">{busy ? "Preparing print settings…" : "Prepare print file"}</button>{error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}</form>;
}
