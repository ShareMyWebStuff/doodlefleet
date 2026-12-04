"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { compatibleSceneRatio } from "@/lib/scenes/geometry";
import type { SceneOptions } from "@/lib/scenes/service";

export const sceneField = "mt-2 min-h-11 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
export const sceneButton = "min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50";
export type SceneChoice = { templateVersionId: string; assignments: { openingId: string; printApprovalId: string }[] };
export async function sceneResponse<T>(response: Response): Promise<T> { const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "This scene action could not be saved."); return data as T; }
export function sceneChoiceErrors(value: SceneChoice, options: SceneOptions) {
  const template = options.templates.find((entry) => entry.id === value.templateVersionId);
  if (!template) return ["Choose an available saved room template version."];
  return template.openings.flatMap((opening) => {
    const assignment = value.assignments.find((entry) => entry.openingId === opening.id);
    const print = options.prints.find((entry) => entry.id === assignment?.printApprovalId);
    if (!print) return [`${opening.name}: choose an approved print.`];
    return compatibleSceneRatio(print, opening.ratio) ? [] : [`${opening.name}: this print does not match the ${opening.ratio.family} ${opening.ratio.orientation} paper ratio. Choose a matching approved print or save a revised template.`];
  });
}
export function firstSceneChoice(options: SceneOptions, printId = ""): SceneChoice {
  const template = options.templates[0];
  return { templateVersionId: template?.id ?? "", assignments: template?.openings.map((opening) => ({ openingId: opening.id, printApprovalId: printId })) ?? [] };
}
export function SceneAssignments({ workspaceId, options, value, onChange, disabled, defaultPrintId = "" }: { workspaceId: string; options: SceneOptions; value: SceneChoice; onChange: (value: SceneChoice) => void; disabled: boolean; defaultPrintId?: string }) {
  const prefix = useId(); const template = options.templates.find((entry) => entry.id === value.templateVersionId);
  return <fieldset disabled={disabled} className="min-w-0 space-y-4">
    <label className="block min-w-0 text-sm font-medium">Saved room template version<select className={sceneField} value={value.templateVersionId} onChange={(event) => { const next = options.templates.find((entry) => entry.id === event.target.value); onChange({ templateVersionId: event.target.value, assignments: next?.openings.map((opening) => ({ openingId: opening.id, printApprovalId: defaultPrintId })) ?? [] }); }}><option value="">Choose a saved template</option>{options.templates.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · version {entry.number} · {entry.openings.length} openings</option>)}</select></label>
    {template && <><Image unoptimized src={`/api/workspaces/${workspaceId}/mockup-templates/${template.templateId}/preview?version=${template.number}`} width={480} height={320} alt={`Saved room template: ${template.name}, version ${template.number}`} className="max-h-52 w-full rounded-lg border object-contain" /><p className="text-xs text-muted-foreground">The room, four-corner openings and overlay come from this saved version. Each approved print is placed as a whole sheet, retaining its crop and border.</p>
      {template.openings.map((opening) => {
        const assignment = value.assignments.find((entry) => entry.openingId === opening.id); const print = options.prints.find((entry) => entry.id === assignment?.printApprovalId); const mismatch = Boolean(print && !compatibleSceneRatio(print, opening.ratio)); const description = `${prefix}-${opening.id}`;
        return <div key={opening.id} className="min-w-0 rounded-lg border p-4"><label className="block min-w-0 text-sm font-semibold">{opening.name} · {opening.ratio.family} {opening.ratio.orientation}<select aria-describedby={description} className={sceneField} value={assignment?.printApprovalId ?? ""} onChange={(event) => onChange({ ...value, assignments: template.openings.map((entry) => ({ openingId: entry.id, printApprovalId: entry.id === opening.id ? event.target.value : value.assignments.find((existing) => existing.openingId === entry.id)?.printApprovalId ?? "" })) })}><option value="">Choose an approved print</option>{options.prints.map((entry) => <option key={entry.id} value={entry.id}>{entry.title} · {entry.size.width} × {entry.size.height} {entry.size.unit} · master v{entry.versionNumber} · print revision {entry.revision}</option>)}</select></label><p id={description} className={`mt-2 text-sm ${mismatch || !print ? "text-destructive" : "text-muted-foreground"}`}>{mismatch ? "Incompatible paper ratio. Choose a matching approved print or revise the template." : print ? `Approved paper: ${print.size.width} × ${print.size.height} ${print.size.unit}; border ${print.border.size} ${print.border.unit}.` : "Assign a print to this opening before queuing."}</p></div>;
      })}</>}
  </fieldset>;
}

export function SceneQueueForm({ workspaceId, options }: { workspaceId: string; options: SceneOptions }) {
  const router = useRouter(); const [name, setName] = useState("Listing scenes"); const [printId, setPrintId] = useState(options.prints[0]?.id ?? ""); const [choices, setChoices] = useState<(SceneChoice & { key: string })[]>([]); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const pending = useRef(false); const request = useRef<{ fingerprint: string; key: string } | null>(null);
  useLayoutEffect(() => () => { pending.current = false; request.current = null; setBusy(false); setError(""); }, []);
  const errors = choices.flatMap((choice, index) => sceneChoiceErrors(choice, options).map((message) => `Scene ${index + 1}: ${message}`)); const available = options.templates.length > 0 && options.prints.length > 0;
  function replace(index: number, value: SceneChoice) { setChoices((current) => current.map((entry, position) => position === index ? { ...value, key: entry.key } : entry)); setError(""); }
  function move(index: number, delta: number) { setChoices((current) => { const next = [...current]; [next[index], next[index + delta]] = [next[index + delta], next[index]]; return next; }); }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (pending.current || !choices.length || errors.length) return;
    const scenes = choices.map(({ templateVersionId, assignments }) => ({ templateVersionId, assignments })); const fingerprint = JSON.stringify({ name, scenes });
    if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key: crypto.randomUUID() };
    pending.current = true; setBusy(true); setError("");
    try { const result = await sceneResponse<{ batch: { id: string } }>(await fetch(`/api/workspaces/${workspaceId}/scene-images`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestKey: request.current.key, name, scenes }), cache: "no-store" })); router.push(`/workspaces/${workspaceId}/scene-images/${result.batch.id}`); }
    catch (error) { pending.current = false; setBusy(false); setError(error instanceof Error ? error.message : "The scenes could not be queued."); }
  }
  return <section id="new-scene-images" tabIndex={-1} className={artworkCard + " mt-6 scroll-mt-6"}><h2 className="text-2xl font-semibold">Generate listing scene images</h2><p className="mt-3 text-sm text-muted-foreground">Choose approved print files and saved room versions, then put the scenes in display order. Rendering continues in the worker when you leave this page.</p>
    {!available ? <div className="mt-4 space-y-3"><p>You need an approved print file and a saved, tested room template.</p><div className="flex flex-wrap gap-5"><Link href={`/workspaces/${workspaceId}/artwork`} prefetch={false} className={artworkLink}>Prepare and approve a print</Link><Link href={`/workspaces/${workspaceId}/mockup-templates`} prefetch={false} className={artworkLink}>Create a room template</Link></div></div> : <form className="mt-5 space-y-5" onSubmit={submit}>
      <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2"><label className="block min-w-0 text-sm font-medium">Scene batch name<input required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} className={sceneField} /></label><label className="block min-w-0 text-sm font-medium">Default approved print for new scenes<select value={printId} onChange={(event) => setPrintId(event.target.value)} className={sceneField}>{options.prints.map((entry) => <option key={entry.id} value={entry.id}>{entry.title} · {entry.size.width} × {entry.size.height} {entry.size.unit}</option>)}</select></label></fieldset>
      <ol className="space-y-5">{choices.map((choice, index) => <li key={choice.key} className="min-w-0 rounded-xl border p-4"><h3 className="mb-4 text-lg font-semibold">Display position {index + 1}</h3><SceneAssignments workspaceId={workspaceId} options={options} value={choice} onChange={(value) => replace(index, value)} disabled={busy} defaultPrintId={printId} /><div className="mt-4 flex flex-wrap gap-3"><button type="button" className={sceneButton} disabled={busy || index === 0} onClick={() => move(index, -1)} aria-label={`Move scene ${index + 1} earlier`}>Move earlier</button><button type="button" className={sceneButton} disabled={busy || index === choices.length - 1} onClick={() => move(index, 1)} aria-label={`Move scene ${index + 1} later`}>Move later</button><button type="button" className={sceneButton} disabled={busy} onClick={() => setChoices((current) => current.filter((entry) => entry.key !== choice.key))} aria-label={`Remove scene ${index + 1}`}>Remove scene</button></div></li>)}</ol>
      <button type="button" className={sceneButton} disabled={busy || choices.length >= 20} onClick={() => setChoices((current) => [...current, { ...firstSceneChoice(options, printId), key: crypto.randomUUID() }])}>Add room scene</button>
      {errors.length > 0 && <div role="status" className="rounded-lg border border-destructive p-4 text-sm text-destructive"><p className="font-semibold">Resolve these assignments before queuing:</p><ul className="mt-2 list-disc space-y-2 pl-5">{errors.map((message, index) => <li key={index}>{message}</li>)}</ul></div>}
      <p className="text-sm text-muted-foreground">{choices.length} of 20 scenes selected. Saved display positions stay fixed when outputs finish or a rejected scene is revised.</p><button type="submit" className={sceneButton + " bg-primary text-primary-foreground"} disabled={busy || !choices.length || errors.length > 0}>{busy ? "Queuing scenes…" : "Queue scene images"}</button>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>}
  </section>;
}
