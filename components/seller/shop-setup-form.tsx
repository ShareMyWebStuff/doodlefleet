"use client";

import { useActionState, useState } from "react";
import { saveLocalShop } from "@/app/(seller)/workspaces/[workspaceId]/shops/setup/actions";
import { Button } from "@/components/ui/button";

export function ShopSetupForm({ workspaceId }: { workspaceId: string }) {
  const [state, action, pending] = useActionState(saveLocalShop, {});
  const [name, setName] = useState("");
  return <form action={action} className="mt-6 space-y-4">
    <input type="hidden" name="workspaceId" value={workspaceId} />
    <label className="block text-sm font-medium" htmlFor="local-shop-name">Local shop name<input id="local-shop-name" name="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} autoComplete="organization" disabled={pending} className="mt-2 min-h-12 w-full rounded-lg border border-input bg-background px-3 py-2 text-base" /></label>
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    <Button type="submit" disabled={pending} aria-busy={pending} className="min-h-11">{pending ? "Saving…" : "Save local shop"}</Button>
  </form>;
}
