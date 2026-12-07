"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SellerShopChoice } from "@/lib/shops/navigation";

async function remember(shop: SellerShopChoice) {
  const response = await fetch("/api/seller/selected-shop", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspaceId: shop.workspaceId, shopId: shop.id }) });
  const result = await response.json();
  if (!response.ok || result.href !== shop.href) throw new Error("Your shop selection could not be saved. Please try again.");
  return result.href as string;
}

export function ShopSwitcher({ choices, activeShopId, rememberActive = false, className = "", label = "Switch shop" }: { choices: SellerShopChoice[]; activeShopId?: string; rememberActive?: boolean; className?: string; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const remembered = useRef("");
  const activeShop = choices.find((shop) => shop.id === activeShopId);
  useEffect(() => {
    if (!rememberActive || !activeShop || remembered.current === activeShop.id) return;
    remembered.current = activeShop.id;
    void remember(activeShop).catch(() => { remembered.current = ""; setError("Your last shop could not be remembered. Use the shop switcher to select it again."); });
  }, [activeShop, rememberActive]);
  if (!choices.length) return null;
  async function select(id: string) {
    const shop = choices.find((choice) => choice.id === id);
    if (!shop) return;
    setBusy(true); setError("");
    try { const href = await remember(shop); remembered.current = shop.id; router.push(href); }
    catch { setError("Your shop selection could not be saved. Please try again."); }
    finally { setBusy(false); }
  }
  return <div className={`min-w-0 ${className}`} data-shop-switcher>
    <label className="flex min-w-0 items-center gap-2 text-sm font-medium">Shop<select aria-label={label} value={activeShopId ?? ""} disabled={busy} aria-busy={busy} onChange={(event) => void select(event.target.value)} className="h-11 w-full min-w-0 rounded-lg border border-input bg-background px-2 text-sm text-foreground sm:px-3"><option value="" disabled>Choose a shop</option>{choices.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}{shop.connected ? " · Etsy" : " · Local shop"}</option>)}</select></label>
    {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
  </div>;
}

export function ShopChooser({ choices }: { choices: SellerShopChoice[] }) {
  return <ShopSwitcher choices={choices} className="mt-6 max-w-xl" label="Choose shop" />;
}
