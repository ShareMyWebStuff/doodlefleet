"use client";

import { useActionState } from "react";
import { acceptWorkspaceInvitation } from "@/app/(public)/invitations/[token]/actions";
import { Button } from "@/components/ui/button";

export function AcceptInvitationForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(acceptWorkspaceInvitation, {});
  return <form action={action} className="space-y-4">
    <input type="hidden" name="token" value={token} />
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-12 w-full">{pending ? "Accepting…" : "Accept invitation"}</Button>
  </form>;
}
