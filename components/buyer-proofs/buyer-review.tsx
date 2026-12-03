"use client";
/* eslint-disable @next/next/no-img-element -- The preview is a private POST response, displayed through a temporary object URL. */
import { useEffect, useRef, useState } from "react";
import type { BuyerProofPublic } from "@/lib/buyer-proofs/policy";
import { ArtworkTime, artworkCard } from "@/components/artwork/presentation";
import { SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";

export function BuyerProofReview({ lineId, versionId }: { lineId: string; versionId: string }) {
  const [proof, setProof] = useState<BuyerProofPublic | null>(null), [preview, setPreview] = useState(""), [error, setError] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
  const token = useRef(""), attempt = useRef<{ input: string; key: string } | null>(null), locked = useRef(false);
  const api = `/api/buyer-proofs/${encodeURIComponent(lineId)}/${encodeURIComponent(versionId)}`;
  useEffect(() => {
    const controller = new AbortController(); let objectUrl = "";
    async function open() {
      try {
        token.current = new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
        if (!token.current) throw new Error("This proof link is incomplete. Ask the seller for a fresh link.");
        const response = await fetch(api + "/view", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: token.current }), cache: "no-store", signal: controller.signal });
        const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "This proof is unavailable.");
        if (controller.signal.aborted) return; setProof(data);
        const image = await fetch(api + "/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: token.current }), cache: "no-store", signal: controller.signal });
        if (!image.ok) { const problem = await image.json(); throw new Error(problem.error ?? "The private preview is unavailable."); }
        const bytes = await image.blob(); if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(bytes); setPreview(objectUrl);
      } catch (problem) { if (!controller.signal.aborted) setError(problem instanceof Error ? problem.message : "This proof could not be opened."); }
    }
    void open();
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [api]);
  return <div className="space-y-6">{!proof && !error && <p role="status">Opening your private proof...</p>}{error && <p role="alert" className="rounded-lg border p-4 text-sm text-destructive">{error}</p>}{proof && <><section className={artworkCard}><h2 className="text-2xl font-semibold">Proof version {proof.version}</h2><p className="mt-3 text-sm [overflow-wrap:anywhere]">Item: {proof.sku ?? "Your personalised print"}</p><p className="mt-2 whitespace-pre-wrap text-lg font-semibold [overflow-wrap:anywhere]">{proof.wording}</p><p className="mt-3 text-sm">Link expires <ArtworkTime value={proof.expiresAt} />.</p><p className="mt-2 text-sm">{proof.revisionCount} of {proof.revisionAllowance} included revisions used.</p><p className="mt-4 text-sm">Check the wording, accents, placement and complete design. This preview comes from the production file for this exact version.</p>{preview && <a href={preview} target="_blank" rel="noopener noreferrer" className="mt-5 block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4"><img src={preview} alt={`Production proof version ${proof.version}: ${proof.wording}`} className="mx-auto max-h-[75vh] max-w-full object-contain" /><span className="mt-3 block text-center text-sm underline">Open the preview at full review size</span></a>}</section>{proof.decision ? <section className={artworkCard}><h2 className="text-xl font-semibold">{proof.decision.decision === "approved" ? "This version is approved" : "Changes requested"}</h2><p className="mt-3"><ArtworkTime value={proof.decision.createdAt} /></p>{proof.decision.comment && <p className="mt-3 whitespace-pre-wrap [overflow-wrap:anywhere]">{proof.decision.comment}</p>}</section> : <form className={artworkCard + " space-y-4"} onSubmit={async (event) => {
      event.preventDefault(); if (locked.current) return; locked.current = true; setBusy(true); setError(""); setNotice("");
      try {
        const form = new FormData(event.currentTarget), input = { decision: String(form.get("decision")), comment: String(form.get("comment") ?? ""), confirmed: form.get("confirmed") === "on" }, serialized = JSON.stringify(input);
        if (!attempt.current || attempt.current.input !== serialized) attempt.current = { input: serialized, key: crypto.randomUUID() };
        const response = await fetch(api + "/decision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: token.current, ...input, requestKey: attempt.current.key }), cache: "no-store" });
        const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "The proof decision could not be saved.");
        setNotice("Your decision was recorded for this exact proof version."); setProof(data);
      } catch (problem) { setError(problem instanceof Error ? problem.message : "The proof decision could not be saved. Retry the same choice."); }
      finally { locked.current = false; setBusy(false); }
    }}><h2 className="text-xl font-semibold">Your decision</h2><fieldset disabled={busy || !preview} className="min-w-0 space-y-4"><SupplierField label="Decision"><select name="decision" className={supplierField} defaultValue="approved"><option value="approved">Approve this exact version</option><option value="changes_requested">Request changes</option></select></SupplierField><SupplierField label="Comment (required when requesting changes)"><textarea name="comment" rows={4} maxLength={4000} className={supplierField} /></SupplierField><label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirmed" required className="mt-1 size-5 shrink-0" />I inspected this proof and confirm the decision above for this version.</label><button className={supplierButton} type="submit">{busy ? "Recording..." : "Confirm my decision"}</button></fieldset></form>}</>}{notice && <p role="status" className="rounded-lg border p-4">{notice}</p>}</div>;
}
