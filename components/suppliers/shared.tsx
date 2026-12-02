"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

export const supplierField = "mt-2 min-h-11 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60";
export const supplierButton = "min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50";
export function SupplierField({ label, children }: { label: string; children: ReactNode }) { return <label className="block min-w-0 text-sm font-medium">{label}{children}</label>; }
export function SupplierFeedback({ error, message }: { error: string; message: string }) { return <>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}{message && <p role="status" className="text-sm">{message}</p>}</>; }
export function minorUnits(value: FormDataEntryValue | null): number | null {
  if (value === null || String(value).trim() === "") return null;
  const text = String(value).trim();
  if (!/^\d+(?:\.\d{1,2})?$/u.test(text)) throw new Error("Enter a non-negative amount with at most two decimal places.");
  const [whole, fraction = ""] = text.split("."); const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(result)) throw new Error("The amount is too large.");
  return result;
}

export function useSupplierSave() {
  const router = useRouter(); const pending = useRef(false); const generation = useRef(0);
  const request = useRef<{ input: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  useLayoutEffect(() => { const active = generation.current + 1; generation.current = active; return () => { generation.current = active + 1; pending.current = false; setBusy(false); }; }, []);
  function requestKey(input: unknown) { const serialized = JSON.stringify(input) ?? ""; if (!request.current || request.current.input !== serialized) request.current = { input: serialized, key: crypto.randomUUID() }; return request.current.key; }
  async function save<T>(url: string, method: string, body: unknown, success: string, done?: (result: T) => void) {
    if (pending.current) return; const attempt = generation.current; pending.current = true; setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(url, { method, ...(body instanceof FormData ? { body } : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), cache: "no-store" });
      const result = await response.json(); if (attempt !== generation.current) return;
      if (!response.ok) { setError(result.error ?? "The supplier record could not be saved."); return; }
      setMessage(success); done?.(result as T); router.refresh();
    } catch { if (attempt === generation.current) setError("The supplier record could not be saved. Check your connection and retry."); }
    finally { if (attempt === generation.current) { pending.current = false; setBusy(false); } }
  }
  return { busy, error, message, save, requestKey, setError };
}
