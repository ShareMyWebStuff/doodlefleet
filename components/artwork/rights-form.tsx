"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { rightsLabels } from "@/components/artwork/presentation";

type Rights = { revision: number; holder: string | null; basis: string | null; permittedUses: string | null; exclusivity: string | null; merchantInvolvement: string | null; aiDisclosure: string | null; productionDisclosure: string | null; reference: string | null; referenceUrl: string | null; briefId: string | null };
const keys = ["holder", "basis", "permittedUses", "exclusivity", "merchantInvolvement", "aiDisclosure", "productionDisclosure", "reference"] as const;
const field = "mt-2 min-h-11 w-full rounded-lg border bg-background px-3 py-2 text-base";
export function ArtworkRightsForm({ workspaceId, artworkId, versionId, rights, briefs, canReview, guideVersionId = null }: { workspaceId: string; artworkId: string; versionId: string; rights: Rights | null; briefs: { id: string; title: string }[]; canReview: boolean; guideVersionId?: string | null }) {
  const router = useRouter(); const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const [error, setError] = useState(""); const pending = useRef(false);
  return <form className="mt-5 space-y-4" onSubmit={async (event) => {
    event.preventDefault(); if (pending.current) return;
    const form = new FormData(event.currentTarget); pending.current = true; setBusy(true); setMessage(""); setError("");
    try {
      const values = Object.fromEntries([...keys, "referenceUrl", "briefId"].map((key) => [key, String(form.get(key) ?? "")]));
      const response = await fetch(`/api/workspaces/${workspaceId}/artworks/${artworkId}/versions/${versionId}/rights`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision: rights?.revision ?? 0, rights: values, review: form.get("review") === "on", guideVersionId }), cache: "no-store" });
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Rights could not be saved.");
      setMessage(form.get("review") === "on" ? "This rights revision was reviewed and retained in history." : "Rights saved. Upload completion and rights review are separate."); router.refresh();
    } catch (error) { setError(error instanceof Error ? error.message : "Rights could not be saved. Refresh and retry."); }
    finally { pending.current = false; setBusy(false); }
  }} aria-busy={busy}>
    <p className="text-sm text-muted-foreground">Save an incomplete record while rights are being confirmed. To mark rights reviewed, the owner must complete all seven rights and disclosure fields. Use “None” where a disclosure does not apply.</p>
    <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">{keys.map((key) => <label key={key} className="block min-w-0 text-sm font-medium">{rightsLabels[key]}<textarea name={key} defaultValue={rights?.[key] ?? ""} maxLength={2000} rows={3} className={field} /></label>)}
      <label className="block min-w-0 text-sm font-medium">Supporting reference URL<input name="referenceUrl" type="url" defaultValue={rights?.referenceUrl ?? ""} maxLength={2000} className={field} placeholder="https://…" /></label>
      <label className="block min-w-0 text-sm font-medium">Related brand and range brief<select name="briefId" defaultValue={rights?.briefId ?? ""} className={field}><option value="">No linked brief</option>{briefs.map((brief) => <option value={brief.id} key={brief.id}>{brief.title}</option>)}</select></label>
    </fieldset>
    {canReview && <label className="flex min-h-11 items-start gap-3 text-sm font-medium"><input type="checkbox" name="review" disabled={busy} className="mt-1 size-4 shrink-0" />Mark this version’s rights record reviewed as the workspace owner</label>}
    <p className="text-xs text-muted-foreground">Supporting references are private notes or links, not additional file uploads. Earlier rights revisions and reviews remain in history.</p>
    <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">{busy ? "Saving rights…" : "Save rights record"}</button>
    {message && <p role="status" className="text-sm">{message}</p>}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </form>;
}
