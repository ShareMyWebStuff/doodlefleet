"use client";

import { useActionState, useState } from "react";
import { updateServiceEnquiry } from "@/app/(service)/service/enquiries/actions";
import { Button } from "@/components/ui/button";
import type { EnquiryCommand } from "@/lib/service-desk/commands";

export function EnquiryActionForm({ enquiryId, version, command, label, children, destructive = false }: {
  enquiryId: string; version: number; command: EnquiryCommand; label: string; children?: React.ReactNode; destructive?: boolean;
}) {
  const [state, action, pending] = useActionState(updateServiceEnquiry, {});
  return <form action={action} className="mt-4 space-y-4">
    <input type="hidden" name="enquiryId" value={enquiryId} /><input type="hidden" name="version" value={version} /><input type="hidden" name="action" value={command} />
    <fieldset disabled={pending} className="min-w-0 space-y-4 disabled:opacity-60">{children}
      <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending} aria-busy={pending} className="min-h-11 max-w-full whitespace-normal">{pending ? "Saving…" : label}</Button>
    </fieldset>
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    {state.success && <p role="status" className="text-sm text-muted-foreground">{state.success}</p>}
  </form>;
}

const field = "mt-2 block min-h-12 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base";

// Controlled values survive a resolved Server Action that returns an error.
export function EnquiryTextField({ name, label, defaultValue = "", rows, maxLength = 4000, type = "text" }: {
  name: string; label: string; defaultValue?: string; rows?: number; maxLength?: number; type?: "text" | "email";
}) {
  const [value, setValue] = useState(defaultValue);
  return <label className="block text-sm font-medium">{label}{rows
    ? <textarea name={name} value={value} onChange={(event) => setValue(event.target.value)} required maxLength={maxLength} rows={rows} className={field} />
    : <input name={name} type={type} value={value} onChange={(event) => setValue(event.target.value)} required maxLength={maxLength} autoComplete="off" className={field} />}
  </label>;
}

export function EnquiryAssigneeField({ current, assignees }: {
  current: { id: string; name: string } | null; assignees: { id: string; name: string; email: string }[];
}) {
  const [value, setValue] = useState(current?.id ?? "");
  return <label className="block text-sm font-medium">Coordinator<select name="assigneeId" value={value} onChange={(event) => setValue(event.target.value)} className={field}>
    <option value="">Unassigned</option>{current && !assignees.some((person) => person.id === current.id) && <option value={current.id} disabled>{current.name} (intake access inactive)</option>}{assignees.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.email}</option>)}
  </select></label>;
}
