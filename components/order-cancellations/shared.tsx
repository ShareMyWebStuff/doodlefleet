"use client";

import { useRef, type ReactNode } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, SupplierField, supplierButton, supplierField } from "@/components/suppliers/shared";

export const value = (form: FormData, key: string) => String(form.get(key) ?? "");
export function currencyUnits(currency: string) {
  if (!/^[A-Z]{3}$/u.test(currency)) throw new Error("Enter a three-letter currency.");
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  if (digits === undefined || digits > 4) throw new Error("This currency needs manual cost reconciliation.");
  return 10 ** digits;
}
export function utcTime(form: FormData, key: string) {
  const text = value(form, key);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/u.test(text)) throw new Error("Enter an actual date and time in UTC, including seconds when needed.");
  const timestamp = new Date(text + (text.length === 16 ? ":00Z" : "Z"));
  if (!Number.isFinite(timestamp.getTime())) throw new Error("Enter an actual date and time in UTC.");
  return timestamp.toISOString();
}
export function amountInUnits(text: string, divisor: number) {
  const digits = Math.log10(divisor);
  if (!Number.isInteger(digits) || digits < 0 || digits > 4 || !new RegExp(`^\\d+(?:\\.\\d{1,${Math.max(1, digits)}})?$`, "u").test(text.trim())) throw new Error("Enter a non-negative amount in the receipt currency.");
  const [whole, fraction = ""] = text.trim().split(".");
  if (fraction.length > digits) throw new Error(`Use at most ${digits} decimal places for this currency.`);
  const result = Number(whole) * divisor + Number(fraction.padEnd(digits, "0"));
  if (!Number.isSafeInteger(result)) throw new Error("The amount is too large.");
  return result;
}
export function Action({ endpoint, label, build, children, disabled = false, success = "Saved. The current record is shown below." }: { endpoint: string; label: string; build: (form: FormData) => Record<string, unknown>; children: ReactNode; disabled?: boolean; success?: string }) {
  const save = useWorkspaceSave("This cancellation or refund record could not be saved."), intention = useRef(0);
  return <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault();
    try { const input = build(new FormData(event.currentTarget)); await save.save(endpoint, "POST", { ...input, requestKey: save.requestKey({ ...input, intention: intention.current }) }, success, () => { intention.current += 1; }); }
    catch (error) { save.setError(error instanceof Error ? error.message : "Check this record."); }
  }}><fieldset disabled={disabled || save.busy} className="min-w-0 space-y-4">{children}<button type="submit" className={supplierButton}>{save.busy ? "Saving..." : label}</button></fieldset><SupplierFeedback error={save.error} message={save.message} /></form>;
}
export function Confirmation({ children }: { children: ReactNode }) { return <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirmed" required className="mt-1 size-5 shrink-0" />{children}</label>; }
export function Text({ name, label, required = true, initial = "" }: { name: string; label: string; required?: boolean; initial?: string }) { return <SupplierField label={label}><textarea name={name} required={required} defaultValue={initial} rows={3} maxLength={4000} className={supplierField} /></SupplierField>; }
export function UtcDate({ name, label }: { name: string; label: string }) { return <SupplierField label={label + " (UTC, with seconds)"}><input name={name} type="datetime-local" step="0.001" required className={supplierField} /></SupplierField>; }
export function LinePicker({ lines, selected = [] }: { lines: { id: string; sku: string | null; title: string; quantity: number }[]; selected?: { lineId: string; quantity: number }[] }) {
  return <fieldset className="min-w-0 space-y-4 rounded-lg border p-4"><legend className="px-1 font-semibold">Affected lines and quantities</legend><p className="text-sm">Select the affected lines. Leave other lines unselected.</p>{lines.map((line) => <div key={line.id} className="min-w-0 rounded-lg border p-3"><label className="flex min-h-11 items-start gap-3 text-sm [overflow-wrap:anywhere]"><input type="checkbox" name="lineId" value={line.id} defaultChecked={selected.some((item) => item.lineId === line.id)} className="mt-1 size-5 shrink-0" />{line.sku ?? line.title} - {line.quantity} purchased</label><SupplierField label={`Affected quantity for ${line.sku ?? line.title}`}><input name={`quantity:${line.id}`} type="number" min={1} max={line.quantity} step={1} defaultValue={selected.find((item) => item.lineId === line.id)?.quantity ?? 1} className={supplierField} /></SupplierField></div>)}</fieldset>;
}
export function selectedLines(form: FormData) { return form.getAll("lineId").map(String).map((lineId) => ({ lineId, quantity: Number(value(form, `quantity:${lineId}`)) })); }
