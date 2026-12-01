"use client";

import { useActionState, useState } from "react";
import { createWorkspaceBrief, updateWorkspaceBrief } from "@/app/(seller)/workspaces/[workspaceId]/brand-range/actions";
import { Button } from "@/components/ui/button";
import type { BriefCommand } from "@/lib/workspaces/brief-commands";

export type BriefField = {
  name: string; label: string; value?: string | number | null; required?: boolean;
  type?: "text" | "url" | "number" | "textarea" | "select"; maxLength?: number; rows?: number;
  options?: { value: string; label: string }[]; help?: string;
};
export type BriefFieldGroup = { title: string; fields: BriefField[] };
const fieldClass = "mt-2 block min-h-12 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base";

export function BriefActionForm({ workspaceId, briefId, action, meta = {}, fields = [], groups, label, decisions = false }: {
  workspaceId: string; briefId?: string; action: BriefCommand | "create";
  meta?: Record<string, string | number | null>; fields?: BriefField[]; groups?: BriefFieldGroup[];
  label: string; decisions?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action === "create" ? createWorkspaceBrief : updateWorkspaceBrief, {});
  const allFields = groups ? groups.flatMap((group) => group.fields) : fields;
  const [values, setValues] = useState(() => Object.fromEntries(allFields.map((field) => [field.name, field.value === undefined || field.value === null ? "" : String(field.value)])));
  const renderField = (field: BriefField) => <label key={field.name} className="block text-sm font-medium">{field.label}
    {field.type === "select" ? <select name={field.name} value={values[field.name]} onChange={(event) => setValues((previous) => ({ ...previous, [field.name]: event.target.value }))} required={field.required} className={fieldClass}>{field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      : field.type === "textarea" ? <textarea name={field.name} value={values[field.name]} onChange={(event) => setValues((previous) => ({ ...previous, [field.name]: event.target.value }))} required={field.required} rows={field.rows ?? 3} maxLength={field.maxLength ?? 4000} className={fieldClass} />
        : <input name={field.name} value={values[field.name]} onChange={(event) => setValues((previous) => ({ ...previous, [field.name]: event.target.value }))} type={field.type ?? "text"} min={field.type === "number" ? 1 : undefined} step={field.type === "number" ? 1 : undefined} required={field.required} maxLength={field.maxLength ?? 4000} autoComplete="off" className={fieldClass} />}
    {field.help && <span className="mt-1 block text-xs font-normal text-muted-foreground">{field.help}</span>}
  </label>;
  return <form action={formAction} data-brief-action={action} className="mt-4 space-y-4">
    <input type="hidden" name="workspaceId" value={workspaceId} />{briefId && <input type="hidden" name="briefId" value={briefId} />}<input type="hidden" name="action" value={action} />
    {Object.entries(meta).map(([name, value]) => <input key={name} type="hidden" name={name} value={value ?? ""} />)}
    <fieldset disabled={pending} className="min-w-0 space-y-4 disabled:opacity-60">
      {groups ? groups.map((group) => <fieldset key={group.title} className="min-w-0 space-y-4 rounded-lg border p-4"><legend className="px-1 font-semibold">{group.title}</legend>{group.fields.map(renderField)}</fieldset>) : fields.map(renderField)}
      {decisions ? <div className="flex flex-wrap gap-3"><Button name="decision" value="accepted" type="submit" disabled={pending} aria-busy={pending} className="min-h-12">Accept this version</Button><Button name="decision" value="changes_requested" type="submit" variant="outline" disabled={pending} className="min-h-12">Request changes</Button></div>
        : <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-12 max-w-full whitespace-normal">{pending ? "Saving…" : label}</Button>}
    </fieldset>
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}{state.success && <p role="status" className="text-sm text-muted-foreground">{state.success}</p>}
  </form>;
}
