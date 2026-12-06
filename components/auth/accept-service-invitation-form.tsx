"use client";

import { useActionState } from "react";

import { acceptServiceInvitation } from "@/app/(public)/service-invitations/[token]/actions";
import { Button } from "@/components/ui/button";

export function AcceptServiceInvitationForm({ token, workspace }: { token: string; workspace: { id: string; name: string } | null }) {
  const [state, action, pending] = useActionState(acceptServiceInvitation, {});
  return <form action={action} className="space-y-4">
    <input type="hidden" name="token" value={token} />
    <input type="hidden" name="workspaceId" value={workspace?.id ?? ""} />
    <p className="text-sm leading-relaxed [overflow-wrap:anywhere]">{workspace ? <>Link this service engagement to your workspace: <strong>{workspace.name}</strong>.</> : "Create your personal DoodleFleet workspace and link this service engagement when you accept."}</p>
    <p className="text-sm leading-relaxed text-muted-foreground">You control workspace sharing through People and permissions.</p>
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-12 w-full">{pending ? "Linking workspace…" : workspace ? "Accept and link my workspace" : "Accept and create my workspace"}</Button>
  </form>;
}
