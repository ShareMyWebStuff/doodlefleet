"use client";

import { useActionState, useId, useState } from "react";
import { initializeShopChecklist, updateShopChecklist } from "@/app/(seller)/workspaces/[workspaceId]/shops/[shopId]/checklist/actions";
import { Button } from "@/components/ui/button";
import type { ShopChecklistCommand } from "@/lib/workspaces/shop-checklist-commands";

export type ChecklistField = {
  name: string; label: string; value?: string | number | null; required?: boolean;
  type?: "text" | "textarea" | "date" | "url" | "select";
  maxLength?: number; max?: string; rows?: number; help?: string;
  options?: { value: string; label: string }[]; suggestions?: { value: string; label: string }[];
};
export type ChecklistGroup = { title: string; fields: ChecklistField[] };
const controlClass = "mt-2 block min-h-12 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base";

export function ChecklistActionForm({ workspaceId, shopId, itemId, action, meta = {}, fields = [], groups, label, decisions = false }: {
  workspaceId: string; shopId: string; itemId?: string; action: ShopChecklistCommand | "initialize";
  meta?: Record<string, string | number | null>; fields?: ChecklistField[]; groups?: ChecklistGroup[]; label: string; decisions?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action === "initialize" ? initializeShopChecklist : updateShopChecklist, {});
  const id = useId();
  const allFields = groups ? groups.flatMap((group) => group.fields) : fields;
  const [values, setValues] = useState(() => Object.fromEntries(allFields.map((field) => [field.name, field.value === undefined || field.value === null ? "" : String(field.value)])));
  const renderField = (field: ChecklistField) => <label key={field.name} className="block text-sm font-medium">{field.label}
    {field.type === "select" ? <select name={field.name} value={values[field.name]} onChange={(event) => setValues((old) => ({ ...old, [field.name]: event.target.value }))} required={field.required} className={controlClass}>{field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      : field.type === "textarea" ? <textarea name={field.name} value={values[field.name]} onChange={(event) => setValues((old) => ({ ...old, [field.name]: event.target.value }))} required={field.required} maxLength={field.maxLength ?? 4000} rows={field.rows ?? 3} className={controlClass} />
        : <input name={field.name} value={values[field.name]} onChange={(event) => setValues((old) => ({ ...old, [field.name]: event.target.value }))} type={field.type ?? "text"} required={field.required} maxLength={field.maxLength ?? 500} max={field.max} list={field.suggestions ? id + field.name : undefined} autoComplete="off" className={controlClass} />}
    {field.suggestions && <datalist id={id + field.name}>{field.suggestions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</datalist>}
    {field.help && <span className="mt-1 block text-xs font-normal text-muted-foreground">{field.help}</span>}
  </label>;
  return <form action={formAction} data-checklist-action={action} className="mt-4 space-y-4">
    <input type="hidden" name="workspaceId" value={workspaceId} /><input type="hidden" name="shopId" value={shopId} />{itemId && <input type="hidden" name="itemId" value={itemId} />}<input type="hidden" name="action" value={action} />
    {Object.entries(meta).map(([name, value]) => <input key={name} type="hidden" name={name} value={value ?? ""} />)}
    <fieldset disabled={pending} className="min-w-0 space-y-4 disabled:opacity-60">
      {groups ? groups.map((group) => <fieldset key={group.title} className="min-w-0 space-y-4 rounded-lg border p-4"><legend className="px-1 font-semibold">{group.title}</legend>{group.fields.map(renderField)}</fieldset>) : fields.map(renderField)}
      {decisions ? <div className="flex flex-wrap gap-3"><Button name="decision" value="accepted" type="submit" disabled={pending} aria-busy={pending} className="min-h-12">Accept this version</Button><Button name="decision" value="changes_requested" type="submit" variant="outline" disabled={pending} className="min-h-12">Request changes</Button></div>
        : <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-12 max-w-full whitespace-normal">{pending ? "Saving…" : label}</Button>}
    </fieldset>
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}{state.success && <p role="status" className="text-sm text-muted-foreground">{state.success}</p>}
  </form>;
}
