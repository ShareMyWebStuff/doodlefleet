"use client";

import { useActionState } from "react";
import { connectShopFromHome } from "@/app/(seller)/workspaces/[workspaceId]/shops/connect/actions";
import { Button } from "@/components/ui/button";

export function ConnectShopForm({ workspaceId, shops, disabled }: { workspaceId: string; shops: { id: string; name: string }[]; disabled: boolean }) {
  const [state, action, pending] = useActionState(connectShopFromHome, {});
  return <form action={action} className="mt-5 space-y-4" data-shop-connect-form>
    <input type="hidden" name="workspaceId" value={workspaceId} />
    {shops.length > 0 && <label className="block text-sm font-medium">DoodleFleet shop<select name="shopId" defaultValue="" disabled={pending || disabled} className="mt-2 min-h-12 w-full rounded-lg border border-input bg-background px-3 py-2 text-base"><option value="">Use the shop Etsy returns</option>{shops.map((shop) => <option key={shop.id} value={shop.id}>Connect to {shop.name}</option>)}</select></label>}
    <p className="text-sm text-muted-foreground">Etsy supplies your shop’s name. After authorising, check the shop Etsy returns and confirm it before the connection is saved.</p>
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
    <Button type="submit" disabled={pending || disabled} aria-busy={pending} className="min-h-11">{pending ? "Opening Etsy…" : "Continue to Etsy"}</Button>
  </form>;
}
