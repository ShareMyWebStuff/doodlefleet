"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

const field = "mt-2 min-h-11 w-full rounded-lg border bg-background px-3 py-2 text-base";
const button = "inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60";
async function result(response: Response) {
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "The artwork action could not be saved. Try again.");
  return data;
}
export function ArtworkUploadForm({ workspaceId, artworkId }: { workspaceId: string; artworkId?: string }) {
  const router = useRouter();
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = new FormData(event.currentTarget);
    const file = fileInput.current?.files?.[0];
    if (!file || file.size < 1 || file.size > 100 * 1024 * 1024 || !["image/png", "image/jpeg"].includes(file.type)) {
      setError("Choose a PNG or JPEG master between 1 byte and 100 MiB."); return;
    }
    pending.current = true; setBusy(true); setError(""); setStage("Preparing a private upload…");
    const abort = new AbortController(); controller.current = abort;
    let destination: string | undefined;
    try {
      const base = `/api/workspaces/${workspaceId}/artworks`;
      const metadata = { requestKey: crypto.randomUUID(), filename: file.name, contentType: file.type, byteSize: file.size, ...(!artworkId ? { title: String(form.get("title") ?? "") } : {}) };
      const prepared = await result(await fetch(artworkId ? `${base}/${artworkId}/uploads` : base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(metadata), signal: abort.signal, cache: "no-store" }));
      destination = `/workspaces/${workspaceId}/artwork/${prepared.artworkId}`;
      setStage("Uploading the original master to private storage…");
      let uploaded: Response;
      try { uploaded = await fetch(prepared.upload.url, { method: "PUT", headers: prepared.upload.headers, body: file, signal: abort.signal, credentials: "omit", referrerPolicy: "no-referrer" }); }
      catch { throw new Error(abort.signal.aborted ? "Upload interrupted. The incomplete attempt is recorded; choose the file again to retry." : "The file upload did not finish. Check your connection and retry. Your previous version remains available."); }
      if (!uploaded.ok) throw new Error("Private storage did not accept the upload. Choose the file again to retry; the previous version remains available.");
      setStage("Verifying the retained file and saving its immutable version…");
      await result(await fetch(`${base}/${prepared.artworkId}/uploads/${prepared.uploadId}/complete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", signal: abort.signal, cache: "no-store" }));
      setStage("Master uploaded. Record its rights below.");
      if (fileInput.current) fileInput.current.value = "";
      if (!artworkId) router.push(destination); else router.refresh();
    } catch (failure) {
      setStage("");
      setError(abort.signal.aborted ? "Upload interrupted. The incomplete attempt is recorded; choose the file again to retry." : failure instanceof Error ? failure.message : "The upload could not be completed. Retry from the artwork.");
      if (destination && !artworkId) router.push(destination);
      router.refresh();
    } finally { pending.current = false; setBusy(false); controller.current = null; }
  }
  return <form onSubmit={submit} className="mt-4 space-y-4" aria-busy={busy}>
    {!artworkId && <label className="block text-sm font-medium">Artwork title<input name="title" required maxLength={200} className={field} disabled={busy} /></label>}
    <label className="block text-sm font-medium">{artworkId ? "Replacement master" : "Master file"}<input ref={fileInput} name="master" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" required disabled={busy} className={field + " max-w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-2"} /></label>
    <p className="text-sm text-muted-foreground">PNG or JPEG, up to 100 MiB and 100 million pixels. A 7200 × 9000 master and transparent PNGs are supported. Original bytes are retained. These private master limits are separate from Etsy listing limits.</p>
    <div className="flex flex-wrap gap-4"><button type="submit" disabled={busy} className={button}>{busy ? "Upload in progress…" : artworkId ? "Upload replacement version" : "Upload master"}</button>{busy && <button type="button" onClick={() => controller.current?.abort()} className="min-h-11 rounded-lg border px-4 py-2 text-sm">Interrupt upload</button>}</div>
    {stage && <p role="status" className="text-sm">{stage}</p>}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </form>;
}
export function ArtworkRetryCompletion({ workspaceId, artworkId, uploadId }: { workspaceId: string; artworkId: string; uploadId: string }) {
  const router = useRouter(); const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const pending = useRef(false);
  return <form className="mt-3" onSubmit={async (event) => {
    event.preventDefault(); if (pending.current) return; pending.current = true; setBusy(true); setMessage("");
    try { await result(await fetch(`/api/workspaces/${workspaceId}/artworks/${artworkId}/uploads/${uploadId}/complete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", cache: "no-store" })); router.refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Completion failed. Upload the file again to retry."); }
    finally { setBusy(false); pending.current = false; }
  }}><button type="submit" disabled={busy} className="min-h-11 rounded-lg border px-3 py-2 text-sm font-medium">{busy ? "Checking stored file…" : "Retry completion of stored file"}</button>{message && <p role="alert" className="mt-2 text-sm text-destructive">{message}</p>}</form>;
}
