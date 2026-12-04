"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

export function AdoptBrandGuide({ workspaceId, subjectKind, subjectId, guideVersionId, expectedGuideVersionId, number }: { workspaceId: string; subjectKind: string; subjectId: string; guideVersionId: string; expectedGuideVersionId: string | null; number: number }) {
  const router = useRouter(); const pending = useRef(false); const requestKey = useRef<string | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  return <form className="mt-4" onSubmit={async (event) => {
    event.preventDefault(); if (pending.current) return;
    pending.current = true; setBusy(true); setError(""); setMessage(""); requestKey.current ??= crypto.randomUUID();
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/brand-guides/adopt`, { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ subjectKind, subjectId, guideVersionId, expectedGuideVersionId, requestKey: requestKey.current }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error ?? "The brand guide could not be selected.");
      setMessage(`Guide version ${number} selected for this work. Content and earlier approvals are preserved.`); router.refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The brand guide could not be selected."); }
    finally { pending.current = false; setBusy(false); }
  }} aria-busy={busy}>
    <button disabled={busy} type="submit" className="min-h-11 scroll-m-6 rounded-lg border px-4 py-2 text-sm font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-4 disabled:opacity-60">{busy ? "Selecting guide..." : `Use current guide version ${number} for this work`}</button>
    {message && <p role="status" className="mt-3 text-sm">{message}</p>}{error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
  </form>;
}
