"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { MockupAssetRecord, MockupDetail } from "@/lib/mockups/service";

export const mockupField = "mt-2 min-h-11 w-full rounded-lg border bg-background px-3 py-2 text-base";
export const mockupButton = "min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50";
export async function mockupResult(response: Response) {
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "The template action could not be completed. Retry from the saved template.");
  return data;
}
export function CreateMockupForm({ workspaceId }: { workspaceId: string }) {
  const router = useRouter(); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const pending = useRef(false); const request = useRef<{ name: string; key: string } | null>(null);
  useLayoutEffect(() => () => { pending.current = false; request.current = null; setBusy(false); setError(""); }, []);
  return <form className="mt-4 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); if (pending.current) return; const name = String(new FormData(event.currentTarget).get("name") ?? "");
    if (request.current?.name !== name) request.current = { name, key: crypto.randomUUID() };
    pending.current = true; setBusy(true); setError("");
    try { const data = await mockupResult(await fetch(`/api/workspaces/${workspaceId}/mockup-templates`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestKey: request.current.key, name }), cache: "no-store" })); router.push(`/workspaces/${workspaceId}/mockup-templates/${data.template.id}`); }
    catch (error) { pending.current = false; setBusy(false); setError(error instanceof Error ? error.message : "The template could not be created."); }
  }}><label className="block text-sm font-medium">Template name<input name="name" required maxLength={200} disabled={busy} className={mockupField} /></label><button type="submit" disabled={busy} className={mockupButton + " bg-primary text-primary-foreground"}>{busy ? "Creating…" : "Create template"}</button>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</form>;
}
export function ArchiveMockupButton({ workspaceId, templateId, revision }: { workspaceId: string; templateId: string; revision: number }) {
  const router = useRouter(); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const pending = useRef(false);
  return <form onSubmit={async (event) => { event.preventDefault(); if (pending.current) return; pending.current = true; setBusy(true); setError(""); try {
    const current = await mockupResult(await fetch(`/api/workspaces/${workspaceId}/mockup-templates/${templateId}`, { cache: "no-store" })) as MockupDetail;
    if (current.versions.length) { router.push(`/workspaces/${workspaceId}/catalogue-impact/new?${new URLSearchParams({ sourceKind: "template_version", sourceId: current.versions[0].id, operation: "archive" })}`); return; }
    await mockupResult(await fetch(`/api/workspaces/${workspaceId}/mockup-templates/${templateId}/archive`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision }), cache: "no-store" })); router.refresh();
  } catch (error) { setError(error instanceof Error ? error.message : "This template could not be archived."); } finally { pending.current = false; setBusy(false); } }}><button type="submit" disabled={busy} className={mockupButton}>{busy ? "Checking impact…" : "Archive"}</button>{error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}</form>;
}
export function MockupSourceUpload({ workspaceId, templateId, kind, baseAssetId, disabled, onComplete, onRefresh, onBusyChange }: { workspaceId: string; templateId: string; kind: "base" | "overlay"; baseAssetId: string | null; disabled: boolean; onComplete: (asset: MockupAssetRecord) => void; onRefresh: () => void; onBusyChange: (busy: boolean) => void }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const pending = useRef(false); const abort = useRef<AbortController | null>(null); const input = useRef<HTMLInputElement | null>(null);
  return <form className="mt-4 space-y-3" aria-busy={busy} onSubmit={async (event) => {
    event.preventDefault(); if (pending.current) return; const file = input.current?.files?.[0];
    if (!file || file.size < 1 || file.size > 100 * 1024 * 1024 || !(kind === "overlay" ? ["image/png"] : ["image/png", "image/jpeg"]).includes(file.type)) { setError(kind === "overlay" ? "Choose a transparent PNG overlay, up to 100 MiB." : "Choose a PNG or JPEG room photograph, up to 100 MiB."); return; }
    if (kind === "overlay" && !baseAssetId) { setError("Upload and select the room photograph before its overlay."); return; }
    pending.current = true; setBusy(true); onBusyChange(true); setError(""); setMessage("Preparing private upload…"); const controller = new AbortController(); abort.current = controller;
    const api = `/api/workspaces/${workspaceId}/mockup-templates/${templateId}`;
    try {
      const prepared = await mockupResult(await fetch(`${api}/uploads`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestKey: crypto.randomUUID(), kind, filename: file.name, contentType: file.type, byteSize: file.size, ...(kind === "overlay" ? { baseAssetId } : {}) }), signal: controller.signal, cache: "no-store" }));
      setMessage("Uploading original bytes to private storage…");
      try { const response = await fetch(prepared.upload.url, { method: "PUT", headers: prepared.upload.headers, body: file, credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal }); if (!response.ok) throw new Error(); }
      catch { throw new Error("The private upload did not finish. Select the file again to retry, or complete the stored attempt below."); }
      setMessage("Checking file type, orientation and image dimensions…");
      const asset = await mockupResult(await fetch(`${api}/uploads/${prepared.assetId}/complete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", signal: controller.signal, cache: "no-store" }));
      onComplete(asset); setMessage("Source ready and selected locally. Save the draft and test placement before saving a version."); if (input.current) input.current.value = "";
    } catch (error) { setMessage(""); setError(controller.signal.aborted ? "Upload interrupted. The incomplete attempt remains available to retry." : error instanceof Error ? error.message : "The source could not be uploaded. Retry from this template."); }
    finally { pending.current = false; setBusy(false); abort.current = null; onRefresh(); onBusyChange(false); }
  }}><label className="block text-sm font-medium">{kind === "base" ? "Room photograph" : "Optional transparent PNG overlay"}<input ref={input} type="file" name={kind} accept={kind === "overlay" ? "image/png,.png" : "image/png,image/jpeg,.png,.jpg,.jpeg"} required disabled={disabled || busy || (kind === "overlay" && !baseAssetId)} className={mockupField + " max-w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-2"} /></label><div className="flex flex-wrap gap-3"><button disabled={disabled || busy || (kind === "overlay" && !baseAssetId)} className={mockupButton}>{busy ? "Upload in progress…" : kind === "base" ? "Upload room photo" : "Upload overlay"}</button>{busy && <button type="button" onClick={() => abort.current?.abort()} className={mockupButton}>Interrupt upload</button>}</div>{message && <p role="status" className="text-sm">{message}</p>}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</form>;
}
