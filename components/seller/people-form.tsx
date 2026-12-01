"use client";

import { useActionState } from "react";
import { managePeople } from "@/app/(seller)/settings/people/actions";
import { Button } from "@/components/ui/button";

export function PeopleForm({ workspaceId, intent, id, children, label }: {
  workspaceId: string; intent: "invite" | "resend" | "cancel" | "revoke"; id?: string; children?: React.ReactNode; label: string;
}) {
  const [state, action, pending] = useActionState(managePeople, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="intent" value={intent} />
      {id && <input type="hidden" name="id" value={id} />}
      <fieldset disabled={pending} className="space-y-3">{children}
        <Button type="submit" variant={intent === "invite" ? "default" : "outline"} disabled={pending} aria-busy={pending} className="min-h-11">{pending ? "Saving…" : label}</Button>
      </fieldset>
      {state.error && <p role="alert" className="max-w-prose text-sm text-destructive">{state.error}</p>}
      {state.success && <p role="status" className="max-w-prose text-sm text-muted-foreground">{state.success}</p>}
    </form>
  );
}
