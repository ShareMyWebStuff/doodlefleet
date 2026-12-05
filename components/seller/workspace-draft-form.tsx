"use client";

import { useActionState, useEffect, useId } from "react";
import { saveWorkspaceDraft } from "@/app/(seller)/workspaces/[workspaceId]/actions";
import { Button } from "@/components/ui/button";

export function WorkspaceDraftForm({ workspaceId, workspaceName, draft, submitLabel, focusOnSuccessId }: {
  workspaceId: string; workspaceName: string; draft?: { id: string; title: string }; submitLabel?: string; focusOnSuccessId?: string;
}) {
  const [state, action, pending] = useActionState(saveWorkspaceDraft, {});
  const inputId = useId();

  useEffect(() => {
    if (!state.success || pending || !focusOnSuccessId) return;
    const target = document.getElementById(focusOnSuccessId);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start", inline: "nearest" });
  }, [state.success, pending, focusOnSuccessId]);

  return (
    <form action={action} className="mt-4 space-y-3" aria-describedby={state.error ? `${inputId}-error` : undefined}>
      <p className="text-sm text-muted-foreground">Saving in {workspaceName}</p>
      <input type="hidden" name="workspaceId" value={workspaceId} />
      {draft && <input type="hidden" name="id" value={draft.id} />}
      <label htmlFor={inputId} className="block text-sm font-medium">Listing title</label>
      <input id={inputId} name="title" required maxLength={200} defaultValue={draft?.title} disabled={pending} aria-invalid={state.error ? true : undefined} aria-describedby={state.error ? `${inputId}-error` : undefined} className="h-12 w-full rounded-lg border border-input bg-background px-3 text-base disabled:opacity-60" />
      {state.error && <p id={`${inputId}-error`} role="alert" className="text-sm text-destructive">{state.error}</p>}
      <p role="status" aria-live="polite" aria-atomic="true" className={state.success ? "text-sm text-success-foreground" : "sr-only"}>{state.success ?? ""}</p>
      <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-11">{pending ? "Saving…" : submitLabel ?? (draft ? "Save draft" : "Create draft")}</Button>
    </form>
  );
}
