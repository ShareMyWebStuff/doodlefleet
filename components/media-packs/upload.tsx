"use client";

import { useRef, useState } from "react";
import { mediaButton, mediaField, mediaKinds, mediaResponse, type MediaKind } from "@/components/media-packs/shared";
import type { MediaAssetRecord } from "@/lib/media-packs/assets";

export function MediaImageUpload({ workspaceId, packId, disabled, onComplete, onRefresh, onBusyChange }: { workspaceId: string; packId: string; disabled: boolean; onComplete: (asset: MediaAssetRecord, kind: Exclude<MediaKind, "scene">) => void; onRefresh: () => void; onBusyChange: (busy: boolean) => void }) {
  const [kind, setKind] = useState<Exclude<MediaKind, "scene">>("detail"); const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const [error, setError] = useState(""); const input = useRef<HTMLInputElement | null>(null); const pending = useRef(false); const abort = useRef<AbortController | null>(null);
  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (pending.current) return; const file = input.current?.files?.[0]; if (!file) { setError("Choose a PNG or JPEG image."); return; }
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size < 1 || file.size > 100 * 1024 * 1024) { setError("Choose a complete PNG or JPEG up to 100 MiB."); return; }
    const selectedKind = kind; const controller = new AbortController(); abort.current = controller; pending.current = true; setBusy(true); onBusyChange(true); setError(""); setMessage("Preparing private image upload…");
    const path = `/api/workspaces/${workspaceId}/media-packs/${packId}/assets`;
    try {
      const claim = await mediaResponse<{ assetId: string; upload: { url: string; headers: Record<string, string> } }>(await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestKey: crypto.randomUUID(), filename: file.name, contentType: file.type, byteSize: file.size }), signal: controller.signal, cache: "no-store" }));
      setMessage("Uploading the private image…"); let transferred: Response;
      try { transferred = await fetch(claim.upload.url, { method: "PUT", headers: claim.upload.headers, body: file, credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal }); }
      catch { throw new Error("The image transfer was interrupted. Retry the stored upload if its bytes arrived, or choose the file again."); }
      if (!transferred.ok) throw new Error("The private image transfer failed. Check upload CORS and retry the image.");
      setMessage("Checking the retained image…"); const asset = await mediaResponse<MediaAssetRecord>(await fetch(`${path}/${claim.assetId}/complete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", signal: controller.signal, cache: "no-store" })); onComplete(asset, selectedKind); if (input.current) input.current.value = ""; setMessage("Image added to the gallery. Save the draft to retain its placement and alt text.");
    } catch (error) { setError(error instanceof Error ? error.message : "The private upload could not be completed."); setMessage(""); }
    finally { pending.current = false; setBusy(false); abort.current = null; onRefresh(); onBusyChange(false); }
  }
  return <form className="mt-4 space-y-4" onSubmit={upload}><fieldset disabled={disabled || busy} className="grid min-w-0 gap-4 sm:grid-cols-2"><label className="block min-w-0 text-sm font-medium">Image purpose<select value={kind} onChange={(event) => setKind(event.target.value as Exclude<MediaKind, "scene">)} className={mediaField}>{Object.entries(mediaKinds).filter(([value]) => value !== "scene").map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="block min-w-0 text-sm font-medium">Private PNG or JPEG image<input ref={input} type="file" accept="image/png,image/jpeg" className={mediaField} /></label></fieldset><div className="flex flex-wrap gap-3"><button type="submit" disabled={disabled || busy} className={mediaButton}>{busy ? "Uploading image…" : "Upload and add image"}</button>{busy && <button type="button" className={mediaButton} onClick={() => abort.current?.abort()}>Stop upload</button>}</div>{message && <p role="status" className="text-sm">{message}</p>}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<p className="text-xs text-muted-foreground">PNG/JPEG up to 100 MiB and 100 million pixels. Source files stay private; their original bytes are retained.</p></form>;
}
