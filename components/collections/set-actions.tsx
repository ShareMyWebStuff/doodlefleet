"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { artworkLink } from "@/components/artwork/presentation";
import { CollectionField as Field, CollectionFeedback, collectionButton, collectionField, useCollectionSave } from "@/components/collections/shared";
import type { SetEligibility, SetPurchaseRecord } from "@/lib/collections/service";

export function SetEligibilityResult({ data }: { data: SetEligibility }) {
  return <div role="status" className="mt-4 rounded-lg border p-4"><p className="font-semibold">Version {data.version} · {data.market} · {data.productionReady ? "Ready for a new sale or release" : "New sale or release blocked"}</p>{data.blockers.length > 0 && <ul className="mt-3 space-y-4">{data.blockers.map((blocker, index) => <li key={blocker.code + ":" + index} className="text-sm [overflow-wrap:anywhere]">{blocker.sku && <p className="break-all font-mono font-semibold">{blocker.sku}</p>}<p className="mt-1">{blocker.message}</p><Link href={blocker.href} prefetch={false} className={artworkLink}>Open the record needing attention</Link></li>)}</ul>}</div>;
}

export function CheckSetEligibility({ workspaceId, setId, version }: { workspaceId: string; setId: string; version: number }) {
  const [market, setMarket] = useState("GB"); const [result, setResult] = useState<SetEligibility | null>(null); const state = useCollectionSave("The set could not be checked.");
  return <form className="mt-4 space-y-4" onSubmit={(event) => { event.preventDefault(); void state.save<SetEligibility>(`/api/workspaces/${workspaceId}/collections/sets/${setId}/eligibility?${new URLSearchParams({ version: String(version), market })}`, "GET", undefined, "", setResult, false); }}><fieldset disabled={state.busy}><Field label="Destination market"><input value={market} required maxLength={2} onChange={(event) => { setMarket(event.target.value); setResult(null); }} className={collectionField} /></Field></fieldset><button type="submit" disabled={state.busy} className={collectionButton}>{state.busy ? "Checking components…" : "Check sale or release eligibility"}</button><CollectionFeedback {...state} />{result && <SetEligibilityResult data={result} />}</form>;
}

export function RecordSetTestPurchase({ workspaceId, setId, version, shops }: { workspaceId: string; setId: string; version: number; shops: { id: string; name: string }[] }) {
  const state = useCollectionSave(); const router = useRouter();
  if (!shops.length) return <p className="mt-4 text-sm">Save a local shop first, then return to record a test purchase. <Link href={`/workspaces/${workspaceId}/shops/setup`} prefetch={false} className={artworkLink}>Set up a local shop</Link></p>;
  return <form className="mt-4 space-y-5" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); const input = { version, market: String(data.get("market")), quantity: Number(data.get("quantity")), shopId: String(data.get("shopId")) }; void state.save<SetPurchaseRecord>(`/api/workspaces/${workspaceId}/collections/sets/${setId}/purchases`, "POST", { ...input, requestKey: state.requestKey(input) }, "Test purchase recorded with immutable set contents.", (result) => router.push(`/workspaces/${workspaceId}/collections/purchases/${result.id}`)); }}><fieldset disabled={state.busy} className="grid min-w-0 gap-5 sm:grid-cols-2"><Field label="Local shop"><select name="shopId" required defaultValue={shops[0]?.id} className={collectionField}>{shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></Field><Field label="Purchase destination market"><input name="market" required defaultValue="GB" maxLength={2} className={collectionField} /></Field><Field label="Number of sets purchased"><input name="quantity" type="number" required min="1" max="999" step="1" defaultValue="1" className={collectionField} /></Field></fieldset><p className="text-sm text-muted-foreground">This records a local test order line for version {version}. Current component eligibility is rechecked before it is recorded. No payment or marketplace order is created.</p><button type="submit" disabled={state.busy} className={collectionButton + " bg-primary text-primary-foreground"}>{state.busy ? "Recording purchase…" : "Record test purchase"}</button><CollectionFeedback {...state} /></form>;
}

export function RetireSet({ workspaceId, setId }: { workspaceId: string; setId: string }) {
  const state = useCollectionSave();
  return <form className="mt-4 space-y-4" onSubmit={(event) => { event.preventDefault(); void state.save(`/api/workspaces/${workspaceId}/collections/sets/${setId}/status`, "PATCH", { status: "archived" }, "Set retired. The SKU, versions and earlier purchase contents are retained."); }}><p className="text-sm">Retirement blocks new sales and releases. Earlier contents and the stable SKU remain available.</p><button type="submit" disabled={state.busy} className={collectionButton}>{state.busy ? "Retiring…" : "Retire set"}</button><CollectionFeedback {...state} /></form>;
}
