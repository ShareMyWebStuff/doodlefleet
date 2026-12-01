"use client";

import { useActionState, useId } from "react";
import { saveWorkspaceDraft } from "@/app/(seller)/workspaces/[workspaceId]/actions";
import { Button } from "@/components/ui/button";

export function WorkspaceDraftForm({ workspaceId, workspaceName, draft }: {
  workspaceId: string; workspaceName: string; draft?: { id: string; title: string };
}) {
  const [state, action, pending] = useActionState(saveWorkspaceDraft, {});
  const inputId = useId();
  return (
    <form action={action} className="mt-4 space-y-3">
      <p className="text-sm text-muted-foreground">Saving in {workspaceName}</p>
      <input type="hidden" name="workspaceId" value={workspaceId} />
      {draft && <input type="hidden" name="id" value={draft.id} />}
      <label htmlFor={inputId} className="block text-sm font-medium">Listing title</label>
      <input id={inputId} name="title" required maxLength={200} defaultValue={draft?.title} disabled={pending} className="h-12 w-full rounded-lg border border-input bg-background px-3 text-base disabled:opacity-60" />
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-success-foreground">{state.success}</p>}
      <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-11">{pending ? "Saving…" : draft ? "Save draft" : "Create draft"}</Button>
    </form>
  );
}
