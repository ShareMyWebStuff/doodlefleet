"use client";

import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";

export const productField = "mt-2 min-h-11 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
export const productButton = "min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50";
type Problem = { error: string; field?: string };

function useCatalogueRequestKey() {
  const previous = useRef<{ input: string; key: string } | null>(null);
  return {
    forInput(input: unknown) {
      const fingerprint = JSON.stringify(input) ?? "";
      if (!previous.current || previous.current.input !== fingerprint) previous.current = { input: fingerprint, key: crypto.randomUUID() };
      return previous.current.key;
    },
    reset() { previous.current = null; },
  };
}

function useProductSave() {
  const router = useRouter();
  const pending = useRef(false);
  const generation = useRef(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [message, setMessage] = useState("");
  useLayoutEffect(() => {
    const activeGeneration = generation.current + 1;
    generation.current = activeGeneration;
    return () => { generation.current = activeGeneration + 1; pending.current = false; setBusy(false); };
  }, []);
  async function save(url: string, method: string, body: unknown, success: string, done?: (data: Record<string, unknown>) => void) {
    if (pending.current) return;
    const attempt = generation.current;
    pending.current = true; setBusy(true); setProblem(null); setMessage("");
    try {
      const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
      const data = await response.json();
      if (attempt !== generation.current) return;
      if (!response.ok) { setProblem({ error: data.error ?? "The catalogue change could not be saved.", field: data.field }); return; }
      setMessage(success); done?.(data); router.refresh();
    } catch { if (attempt === generation.current) setProblem({ error: "The catalogue change could not be saved. Check your connection and retry." }); }
    finally { if (attempt === generation.current) { pending.current = false; setBusy(false); } }
  }
  return { busy, problem, message, save };
}

function Feedback({ problem, message }: { problem: Problem | null; message: string }) {
  return <>{problem && <p role="alert" className="text-sm text-destructive">{problem.error}</p>}{message && <p role="status" className="text-sm">{message}</p>}</>;
}
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="block min-w-0 text-sm font-medium">{label}{children}</label>; }

export function CreateProductForm({ workspaceId, artworks, initialArtworkId = "" }: { workspaceId: string; artworks: { id: string; title: string }[]; initialArtworkId?: string }) {
  const router = useRouter(); const state = useProductSave(); const requestKey = useCatalogueRequestKey();
  const [artworkId, setArtworkId] = useState(initialArtworkId || artworks[0]?.id || "");
  const [name, setName] = useState(artworks.find((artwork) => artwork.id === initialArtworkId)?.title ?? "");
  const [type, setType] = useState("physical");
  return <form className="mt-5 space-y-5" onSubmit={(event) => {
    event.preventDefault(); const input = { name, type, artworkId }; void state.save(`/api/workspaces/${workspaceId}/products`, "POST", { ...input, requestKey: requestKey.forInput(input) }, "Product created.", (data) => {
      const product = data.product as { id: string }; router.push(`/workspaces/${workspaceId}/products/${product.id}`);
    });
  }}><fieldset disabled={state.busy} className="grid min-w-0 gap-5 sm:grid-cols-2">
    <Field label="Product name"><input value={name} required maxLength={200} onChange={(event) => setName(event.target.value)} aria-invalid={state.problem?.field === "name" || undefined} className={productField} /></Field>
    <Field label="Product type"><select value={type} onChange={(event) => setType(event.target.value)} className={productField}><option value="physical">Physical</option><option value="digital">Digital</option></select></Field>
    <Field label="Source artwork"><select value={artworkId} required onChange={(event) => setArtworkId(event.target.value)} aria-invalid={state.problem?.field === "artworkId" || undefined} className={productField}><option value="">Choose completed artwork</option>{artworks.map((artwork) => <option key={artwork.id} value={artwork.id}>{artwork.title}</option>)}</select></Field>
  </fieldset><p className="text-sm text-muted-foreground">Add only the exact combinations you offer on the next screen. Product type and source artwork remain fixed after creation.</p><button type="submit" disabled={state.busy || !artworks.length} className={productButton + " bg-primary text-primary-foreground"}>{state.busy ? "Creating product…" : "Create product"}</button><Feedback {...state} /></form>;
}

export function RenameProductForm({ workspaceId, productId, name: savedName }: { workspaceId: string; productId: string; name: string }) {
  const [name, setName] = useState(savedName); const state = useProductSave();
  return <form className="mt-4 space-y-4" onSubmit={(event) => { event.preventDefault(); void state.save(`/api/workspaces/${workspaceId}/products/${productId}`, "PATCH", { name }, "Product name saved. Existing SKUs are unchanged."); }}><fieldset disabled={state.busy}><Field label="Product name"><input value={name} required maxLength={200} onChange={(event) => setName(event.target.value)} aria-invalid={state.problem?.field === "name" || undefined} className={productField} /></Field></fieldset><button type="submit" disabled={state.busy} className={productButton}>{state.busy ? "Saving name…" : "Save name"}</button><Feedback {...state} /></form>;
}

export function AddVariantForm({ workspaceId, productId, type }: { workspaceId: string; productId: string; type: string }) {
  const state = useProductSave(); const requestKey = useCatalogueRequestKey(); const physical = type === "physical";
  const [size, setSize] = useState(""); const [frame, setFrame] = useState("Unframed"); const [finish, setFinish] = useState(""); const [sku, setSku] = useState(""); const [status, setStatus] = useState("draft");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = { size, ...(physical ? { frame, finish } : {}), ...(sku.trim() ? { sku } : {}), status };
    void state.save(`/api/workspaces/${workspaceId}/products/${productId}/variants`, "POST", { ...input, requestKey: requestKey.forInput(input) }, "Variant saved. Add another combination if needed.", () => { requestKey.reset(); setSize(""); setFrame("Unframed"); setFinish(""); setSku(""); });
  }
  return <form className="mt-5 space-y-5" onSubmit={submit}><p className="text-sm text-muted-foreground">One save adds one offered combination. SKUs are fixed once created, including after retirement. Leave SKU blank to generate one.</p><fieldset disabled={state.busy} className="grid min-w-0 gap-5 sm:grid-cols-2">
    <Field label={physical ? "Size" : "Size or digital format (optional)"}><input value={size} required={physical} maxLength={100} placeholder={physical ? "A4 or 8 × 10 inches" : "A4 PDF or digital download"} onChange={(event) => setSize(event.target.value)} aria-invalid={state.problem?.field === "size" || undefined} className={productField} /></Field>
    {physical && <><Field label="Frame"><input value={frame} maxLength={100} list="product-frame-options" onChange={(event) => setFrame(event.target.value)} aria-invalid={state.problem?.field === "frame" || undefined} className={productField} /><datalist id="product-frame-options"><option value="Unframed" /><option value="Light oak" /><option value="Black" /><option value="White" /></datalist></Field><Field label="Finish (optional)"><input value={finish} maxLength={100} placeholder="For example, matte" onChange={(event) => setFinish(event.target.value)} aria-invalid={state.problem?.field === "finish" || undefined} className={productField} /></Field></>}
    <Field label="SKU (optional)"><input value={sku} maxLength={64} autoCapitalize="characters" spellCheck={false} onChange={(event) => setSku(event.target.value)} aria-invalid={state.problem?.field === "sku" || undefined} className={productField} /></Field>
    <Field label="Lifecycle"><select value={status} onChange={(event) => setStatus(event.target.value)} className={productField}><option value="draft">Draft</option><option value="active">Active</option></select></Field>
  </fieldset><p className="text-sm text-muted-foreground">Active is a local catalogue state. Channel publication is separate.</p><button type="submit" disabled={state.busy} className={productButton + " bg-primary text-primary-foreground"}>{state.busy ? "Saving variant…" : "Add variant"}</button><Feedback {...state} /></form>;
}

export function VariantStateForm({ workspaceId, productId, variantId, status }: { workspaceId: string; productId: string; variantId: string; status: string }) {
  const state = useProductSave(); const router = useRouter(); const [nextStatus, setNextStatus] = useState(status);
  if (status === "archived") return <p className="mt-3 text-sm">Retired. The SKU remains reserved and existing listing links are retained.</p>;
  return <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); if (nextStatus === "archived") { router.push(`/workspaces/${workspaceId}/catalogue-impact/new?${new URLSearchParams({ sourceKind: "variant", sourceId: variantId, operation: "retire" })}`); return; } void state.save(`/api/workspaces/${workspaceId}/products/${productId}/variants/${variantId}`, "PATCH", { status: nextStatus }, nextStatus === "archived" ? "Variant retired. SKU and listing links retained." : "Variant lifecycle saved."); }}><label className="min-w-0 text-sm font-medium">Lifecycle<select disabled={state.busy} value={nextStatus} onChange={(event) => setNextStatus(event.target.value)} className={productField}><option value="draft">Draft</option><option value="active">Active</option><option value="archived">Retired</option></select></label><button type="submit" disabled={state.busy || nextStatus === status} className={productButton}>{state.busy ? "Saving…" : "Save lifecycle"}</button><div className="w-full"><Feedback {...state} /></div></form>;
}

export function LinkProductListingForm({ workspaceId, productId, variants, listings, shops }: { workspaceId: string; productId: string; variants: { id: string; sku: string; status: string }[]; listings: { id: string; title: string }[]; shops: { id: string; name: string }[] }) {
  const state = useProductSave(); const available = variants.filter((variant) => variant.status !== "archived");
  const [variantId, setVariantId] = useState(available[0]?.id ?? ""); const [listingId, setListingId] = useState(listings[0]?.id ?? ""); const [shopId, setShopId] = useState(shops[0]?.id ?? "");
  if (!available.length || !listings.length || !shops.length) return <p className="mt-4 text-sm text-muted-foreground">To link a channel listing, add an active or draft variant and create a workspace listing and shop.</p>;
  return <form className="mt-4 space-y-4" onSubmit={(event) => { event.preventDefault(); void state.save(`/api/workspaces/${workspaceId}/products/${productId}/listings`, "POST", { listingId, shopId, variantId, channel: "etsy" }, "Listing linked. No changes have been sent to Etsy."); }}><fieldset disabled={state.busy} className="grid min-w-0 gap-5 sm:grid-cols-2"><Field label="Variant"><select value={variantId} onChange={(event) => setVariantId(event.target.value)} className={productField}>{available.map((variant) => <option key={variant.id} value={variant.id}>{variant.sku}</option>)}</select></Field><Field label="Listing"><select value={listingId} onChange={(event) => setListingId(event.target.value)} className={productField}>{listings.map((listing) => <option key={listing.id} value={listing.id}>{listing.title}</option>)}</select></Field><Field label="Destination shop"><select value={shopId} onChange={(event) => setShopId(event.target.value)} className={productField}>{shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name} · Etsy</option>)}</select></Field></fieldset><button type="submit" disabled={state.busy} className={productButton}>{state.busy ? "Linking…" : "Link existing listing"}</button><Feedback {...state} /></form>;
}
