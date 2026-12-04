"use client";

import { useEffect, useRef, useState } from "react";
import { SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";
import type { EmailPurpose, PublicEmailAudience } from "@/lib/marketing-email/policy";

const field = supplierField + " scroll-m-6";
const button = supplierButton + " scroll-m-6";
type LinkView = { merchantName: string; audienceName: string; purposes?: { value: EmailPurpose; label: string; wording: string }[]; purpose?: EmailPurpose; purposeLabel?: string; expiresAt?: string; status: string; message?: string };

async function post(path: string, body: unknown) {
  const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store", referrerPolicy: "no-referrer" });
  const result = await response.json();
  if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "This email preference could not be saved.");
  return result;
}

export function PublicEmailSignup({ audience }: { audience: PublicEmailAudience }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  return <form data-testid="email-public-signup" className="mt-5 space-y-5" onSubmit={async (event) => {
    event.preventDefault(); if (busy) return;
    const form = new FormData(event.currentTarget), purposes = form.getAll("purposes").map(String);
    if (!purposes.length) { setError("Choose at least one kind of email you want to receive."); return; }
    setBusy(true); setError(""); setMessage("");
    try { await post(`/api/email/audiences/${audience.id}/subscribe`, { email: String(form.get("email") ?? ""), purposes, wordingVersion: audience.wordingVersion, confirmed: true }); setMessage("Check your email to confirm your choices. You are not subscribed until you explicitly confirm. If it does not arrive, check spam and request a fresh link."); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Your confirmation email could not be requested."); }
    finally { setBusy(false); }
  }}><fieldset disabled={busy} className="space-y-5"><legend className="sr-only">Choose optional emails from {audience.merchantName}</legend>
    <SupplierField label="Your email address"><input name="email" type="email" autoComplete="email" required maxLength={254} className={field} /></SupplierField>
    <fieldset className="space-y-4 rounded-lg border p-4"><legend className="px-1 font-semibold">What would you like to receive?</legend>{audience.purposes.map((purpose) => <label key={purpose.value} className="flex min-h-11 items-start gap-3 text-sm"><input name="purposes" type="checkbox" value={purpose.value} className="mt-1 size-5 shrink-0 accent-primary" /><span className="[overflow-wrap:anywhere]"><strong className="block">{purpose.label}</strong><span className="mt-1 block">{purpose.wording}</span></span></label>)}</fieldset>
    <p className="text-sm">These choices are optional. You can unsubscribe without an account. Buying an item does not subscribe you, and marketing choices do not change order or proof messages.</p>
    <button type="submit" className={button}>{busy ? "Requesting confirmation..." : "Email me a confirmation link"}</button>
  </fieldset><p role="status" aria-live="polite" className="text-sm">{busy ? "Requesting your confirmation email..." : message}</p>{error && <p role="alert" className="rounded-lg border border-destructive p-4 text-sm">{error}</p>}</form>;
}

export function PublicEmailPreference({ action }: { action: "confirm" | "unsubscribe" }) {
  const token = useRef("");
  const [view, setView] = useState<LinkView | null>(null), [busy, setBusy] = useState(false), [checked, setChecked] = useState(false), [done, setDone] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    async function open() {
      try {
        const capability = new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
        if (!capability) throw new Error("Open the complete link from your email to review this preference.");
        token.current = capability;
        const result: LinkView = await post(`/api/email/${action}/view`, { token: capability });
        if (active) setView(result);
      } catch (caught) { if (active) setError(caught instanceof Error ? caught.message : "This email preference link is unavailable."); }
    }
    void open();
    return () => { active = false; };
  }, [action]);
  const confirmation = action === "confirm";
  const usable = view && (!confirmation || view.status === "pending");
  return <div data-testid={"email-public-" + action} className="mt-5 space-y-5">
    {!view && !error && <p role="status">Loading the merchant and email preference...</p>}
    {view && <><p className="text-xl font-semibold [overflow-wrap:anywhere]">{view.merchantName}</p><p className="text-sm [overflow-wrap:anywhere]">Audience: {view.audienceName}</p>{confirmation ? <><p className="text-sm">Confirm only the email choices you requested:</p><ul className="list-disc space-y-3 pl-5 text-sm">{view.purposes?.map((purpose) => <li key={purpose.value}><strong>{purpose.label}</strong><p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{purpose.wording}</p></li>)}</ul>{view.expiresAt && <p className="text-sm">Confirmation expires <time dateTime={view.expiresAt}>{new Date(view.expiresAt).toLocaleString("en-GB", { timeZone: "Europe/London" })} UK time</time>.</p>}{view.status === "confirmed" && <p role="status">These choices were already confirmed. Opening the link does not create another subscription.</p>}{view.status === "expired" && <p role="status">This confirmation expired. Use the merchant&apos;s opt-in page for a fresh request.</p>}{view.status === "withdrawn" && <p role="status">Some or all of these original email choices were withdrawn or removed. This old link cannot restore them. Use the merchant&apos;s opt-in page if you want to make a fresh request.</p>}</> : <><h2 className="text-xl font-semibold">Stop {view.purposeLabel?.toLowerCase() ?? "these marketing emails"}</h2><p className="text-sm">This withdraws this marketing permission from {view.merchantName}, including across their audiences. Order messages and buyer proof links remain unchanged.</p>{view.status === "not_subscribed" && <p className="text-sm">There is no active permission for this email purpose. You can still confirm withdrawal to suppress pending requests.</p>}</>}</>}
    {usable && !done && <form className="space-y-4" onSubmit={async (event) => {
      event.preventDefault(); if (busy || !checked) return; setBusy(true); setError("");
      try { await post(`/api/email/${action}`, { token: token.current, confirmed: true }); setDone(true); }
      catch (caught) { setError(caught instanceof Error ? caught.message : "This email preference could not be saved."); }
      finally { setBusy(false); }
    }}><fieldset disabled={busy} className="space-y-4"><legend className="sr-only">{confirmation ? "Explicitly confirm the requested merchant emails" : "Withdraw only this merchant marketing permission"}</legend><label className="flex min-h-11 items-start gap-3 text-sm"><input name="confirmed" type="checkbox" required checked={checked} onChange={(event) => setChecked(event.target.checked)} className="mt-1 size-5 shrink-0 accent-primary" /><span>{confirmation ? "I want the selected emails from this merchant and accept the wording shown above." : "Stop this merchant's emails for the permission shown above."}</span></label><button disabled={!checked} type="submit" className={button}>{busy ? "Saving preference..." : confirmation ? "Confirm my email choices" : "Unsubscribe from these emails"}</button></fieldset></form>}
    <p role="status" aria-live="polite" className="text-sm">{busy ? "Saving your email preference..." : done ? confirmation ? "Your email choices are confirmed. You can unsubscribe using the link in your email at any time." : "You are unsubscribed from this marketing permission. Order and proof messages remain unchanged." : ""}</p>
    {error && <p role="alert" className="rounded-lg border border-destructive p-4 text-sm">{error}</p>}
  </div>;
}
