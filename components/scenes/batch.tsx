"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { SceneAssignments, sceneButton, sceneChoiceErrors, sceneResponse, type SceneChoice } from "@/components/scenes/selection";
import type { SceneDetail, SceneOptions, SceneRevisionRecord } from "@/lib/scenes/service";

export function sceneStatus(revision: SceneRevisionRecord) { return revision.decision?.decision === "approved" ? "Approved" : revision.decision?.decision === "rejected" ? "Rejected" : revision.status === "completed" ? "Awaiting review" : revision.status === "running" ? "Rendering" : revision.status === "failed" ? "Failed" : "Queued"; }
export function sceneFilePath(workspaceId: string, batchId: string, imageId: string, revision: number) { return `/api/workspaces/${workspaceId}/scene-images/${batchId}/images/${imageId}/revisions/${revision}/file`; }
export function SceneSources({ revision, workspaceId }: { revision: SceneRevisionRecord; workspaceId: string }) {
  return <div className="mt-4 space-y-2 text-sm">
    <p>Room: <a href={`/api/workspaces/${workspaceId}/mockup-templates/${revision.template.templateId}/preview?version=${revision.template.number}`} target="_blank" rel="noreferrer" className={artworkLink}>{revision.template.name} · saved version {revision.template.number}</a></p>
    <ul className="space-y-3">{revision.assignments.map((assignment) => <li key={assignment.openingId} className="[overflow-wrap:anywhere]">
      <span className="font-semibold">{assignment.openingName}</span>: {assignment.print.title} · master v{assignment.print.versionNumber} · print revision {assignment.print.revision}
      <span className="mt-1 block text-muted-foreground">Paper {assignment.print.size.width} × {assignment.print.size.height} {assignment.print.size.unit} · border {assignment.print.border.size} {assignment.print.border.unit}</span>
      <a href={`/api/workspaces/${workspaceId}/prints/${assignment.print.preparationId}/revisions/${assignment.print.revision}/file?purpose=full`} target="_blank" rel="noreferrer" className={artworkLink + " mt-1 inline-block"}>Open exact approved print</a>
    </li>)}</ul>
  </div>;
}
function ReviseScene({ workspaceId, current, options, busy, onRevise }: { workspaceId: string; current: SceneRevisionRecord; options: SceneOptions; busy: boolean; onRevise: (choice: SceneChoice, key: string) => void }) {
  const [choice, setChoice] = useState<SceneChoice>({ templateVersionId: current.template.id, assignments: current.assignments.map(({ openingId, printApprovalId }) => ({ openingId, printApprovalId })) });
  const request = useRef<{ fingerprint: string; key: string } | null>(null); const errors = sceneChoiceErrors(choice, options);
  return <details className="mt-5 rounded-lg border p-4"><summary className="min-h-11 cursor-pointer font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Revise this rejected scene</summary><p className="my-4 text-sm text-muted-foreground">Choose a revised saved template or different approved print. A new render version will need review; this scene keeps its display position and sibling approvals.</p><SceneAssignments workspaceId={workspaceId} options={options} value={choice} onChange={setChoice} disabled={busy} />{errors.length > 0 && <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-destructive">{errors.map((message) => <li key={message}>{message}</li>)}</ul>}<button type="button" disabled={busy || errors.length > 0} className={sceneButton + " mt-4"} onClick={() => { const fingerprint = JSON.stringify(choice); if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key: crypto.randomUUID() }; onRevise(choice, request.current.key); }}>Render revised scene</button></details>;
}

export function SceneBatchProgress({ workspaceId, initial, options }: { workspaceId: string; initial: SceneDetail; options: SceneOptions }) {
  const [data, setData] = useState(initial); const [busy, setBusy] = useState(""); const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [stale, setStale] = useState(false); const pending = useRef(false); const generation = useRef(0);
  const api = `/api/workspaces/${workspaceId}/scene-images/${data.batch.id}`; const active = data.counts.queued + data.counts.running > 0;
  useEffect(() => {
    if (!active || stale) return;
    const abort = new AbortController(); let inFlight = false; let stopped = false;
    async function refresh() {
      if (inFlight || stopped || pending.current || document.visibilityState !== "visible") return;
      inFlight = true; const stamp = generation.current;
      try {
        const response = await fetch(api, { cache: "no-store", signal: abort.signal });
        if (!response.ok) { if ([401, 403, 404].includes(response.status)) { stopped = true; setStale(true); setError("Your access to these scene images is no longer available. Refresh before continuing."); } else setError("Progress could not be refreshed. Reload to retrieve the saved batch."); return; }
        const next = await response.json() as SceneDetail; if (!stopped && stamp === generation.current) { setData(next); setError(""); }
      } catch { if (!stopped) setError("Progress could not be refreshed. The worker retains its saved jobs."); }
      finally { inFlight = false; }
    }
    const timer = setInterval(() => { void refresh(); }, 2000); const onVisible = () => { void refresh(); }; document.addEventListener("visibilitychange", onVisible);
    return () => { stopped = true; abort.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [active, api, stale]);
  async function mutate(path: string, payload: unknown, message: string) {
    if (pending.current || stale) return; pending.current = true; generation.current++; setBusy(path); setError(""); setNotice("");
    try { const next = await sceneResponse<SceneDetail>(await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), cache: "no-store" })); setData(next); setNotice(message); }
    catch (error) { setError(error instanceof Error ? error.message : "This scene could not be updated."); }
    finally { pending.current = false; setBusy(""); }
  }
  return <div className="mt-6 space-y-6"><section className={artworkCard}><h2 className="text-2xl font-semibold">Scene progress</h2><p role="status" aria-live="polite" className="mt-3 font-medium">{data.counts.completed} of {data.counts.total} rendered · {data.counts.approved} approved · {data.counts.awaitingReview} awaiting review</p><p className="mt-2 text-sm">{data.counts.queued} queued · {data.counts.running} rendering · {data.counts.failed} failed · {data.counts.rejected} rejected</p><progress value={data.counts.completed} max={data.counts.total || 1} aria-label="Rendered scene images" className="mt-4 h-3 w-full accent-primary" />{active && <p className="mt-3 text-sm text-muted-foreground">Progress refreshes every two seconds. You can close this page; the separate render worker continues processing.</p>}<p className="mt-3 text-sm text-muted-foreground">Display positions stay fixed when scenes finish out of order. Each image has its own review decision.</p>{!data.permissions.canApprove && <p className="mt-3 text-sm">You can render and inspect these images. The workspace owner records final approval or rejection.</p>}{error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}{notice && <p role="status" className="mt-3 text-sm">{notice}</p>}</section>
    <ol className="space-y-6">{data.images.map((image) => { const current = image.current; const reviewPath = `/workspaces/${workspaceId}/scene-images/${data.batch.id}/review/${current.id}`; const file = sceneFilePath(workspaceId, data.batch.id, image.id, current.number); return <li id={`scene-${image.id}`} key={image.id} className={artworkCard + " min-w-0"}><h2 className="text-xl font-semibold [overflow-wrap:anywhere]">Display position {image.displayOrder} · {current.template.name}</h2><p className="mt-2 font-semibold">{sceneStatus(current)} · scene version {current.number}</p>
      {current.status === "completed" && current.result && <div className="mt-4"><Link href={reviewPath} prefetch={false} className="block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"><Image unoptimized src={file} width={current.result.width} height={current.result.height} alt={`Rendered scene at display position ${image.displayOrder}: ${current.template.name}`} className="max-h-96 w-full rounded-lg border object-contain" /></Link><p className="mt-3 text-sm">{current.result.width} × {current.result.height}px · {(current.result.byteSize / 1024).toFixed(1)} KiB</p><div className="mt-3 flex flex-wrap gap-5"><Link href={reviewPath} prefetch={false} className={artworkLink}>Review full scene image</Link><a href={file + "?download=1"} className={artworkLink}>Download this scene version</a></div></div>}
      <SceneSources revision={current} workspaceId={workspaceId} /><Link href={`/workspaces/${workspaceId}/jobs/${current.jobId}`} prefetch={false} className={artworkLink + " mt-3 inline-block"}>Open render job</Link>{current.decision?.decision === "approved" && <Link href={`/workspaces/${workspaceId}/media-packs?sceneRevisionId=${current.id}`} prefetch={false} className={artworkLink + " mt-3 ml-5 inline-block"}>Use approved scene in a media pack</Link>}{current.lastError && <p className="mt-3 whitespace-pre-wrap text-sm text-destructive">{current.lastError}</p>}{current.status === "failed" && data.permissions.canRender && <button type="button" disabled={Boolean(busy) || stale} className={sceneButton + " mt-4 block"} onClick={() => { void mutate(`${api}/images/${image.id}/revisions/${current.number}/retry`, {}, "Only this failed scene was queued again. Successful sibling images remain available."); }}>Retry failed scene</button>}
      {current.decision && <div className="mt-4 rounded-lg border p-4 text-sm"><p>{current.decision.decision === "approved" ? "Approved" : "Rejected"} by {current.decision.actorName} · <ArtworkTime value={current.decision.createdAt} /></p>{current.decision.reason && <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{current.decision.reason}</p>}</div>}
      {current.decision?.decision === "rejected" && data.permissions.canRender && <ReviseScene key={current.id} workspaceId={workspaceId} current={current} options={options} busy={Boolean(busy) || stale} onRevise={(choice, requestKey) => { void mutate(`${api}/images/${image.id}/revise`, { ...choice, requestKey, revision: current.number }, "A new scene version was queued for review. Display positions and sibling approvals are retained."); }} />}
      {image.history.some((revision) => revision.id !== current.id) && <details className="mt-5 rounded-lg border p-4"><summary className="min-h-11 cursor-pointer font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Earlier scene versions and decisions</summary><ul className="mt-3 space-y-4">{image.history.filter((revision) => revision.id !== current.id).map((revision) => <li key={revision.id} className="border-t pt-3"><p className="text-sm font-semibold">Version {revision.number} · {sceneStatus(revision)}</p><p className="mt-2 text-xs">Created by {revision.actorName} · <ArtworkTime value={revision.createdAt} /></p>{revision.decision && <p className="mt-2 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{revision.decision.actorName}: {revision.decision.reason ?? "Approved this exact image."}</p>}{revision.result && <Link href={`/workspaces/${workspaceId}/scene-images/${data.batch.id}/review/${revision.id}`} prefetch={false} className={artworkLink + " mt-2 inline-block"}>Inspect retained version {revision.number}</Link>}</li>)}</ul></details>}
    </li>; })}</ol>
  </div>;
}
