"use client";

import { useActionState, useLayoutEffect, useState } from "react";
import { updateEtsyConnection } from "@/app/(seller)/workspaces/[workspaceId]/shops/[shopId]/connections/actions";
import { Button } from "@/components/ui/button";
import type { EtsyConnectionCommand } from "@/lib/etsy/commands";

type Props = { workspaceId: string; shopId: string; action: EtsyConnectionCommand; attemptId?: string; label: string; disabled?: boolean; destructive?: boolean; secondary?: boolean };
export function EtsyActionForm(props: Props) {
  const [visit, setVisit] = useState(props.shopId + ":" + props.action + ":" + (props.attemptId ?? ""));
  useLayoutEffect(() => () => setVisit(crypto.randomUUID()), []);
  return <ActionFields key={visit} {...props} />;
}
function ActionFields({ workspaceId, shopId, action, attemptId, label, disabled, destructive, secondary }: Props) {
  const [state, formAction, pending] = useActionState(updateEtsyConnection, {});
  return <form action={formAction} data-etsy-action={action} className="space-y-3"><input type="hidden" name="workspaceId" value={workspaceId} /><input type="hidden" name="shopId" value={shopId} /><input type="hidden" name="action" value={action} />{attemptId && <input type="hidden" name="attemptId" value={attemptId} />}<Button type="submit" variant={destructive ? "destructive" : secondary ? "outline" : "default"} disabled={pending || disabled} aria-busy={pending} className="min-h-12 max-w-full whitespace-normal">{pending ? action === "check" || action === "confirm" ? "Checking with Etsy…" : action === "disconnect" ? "Disconnecting…" : "Opening Etsy…" : label}</Button>{state.error && <p role="alert" className="max-w-prose text-sm text-destructive [overflow-wrap:anywhere]">{state.error}</p>}{state.success && <p role="status" className="max-w-prose text-sm text-muted-foreground [overflow-wrap:anywhere]">{state.success}</p>}</form>;
}
