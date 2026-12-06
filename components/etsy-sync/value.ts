import type { EtsySyncFieldRecord, EtsySyncValue } from "@/lib/etsy-sync/policy";

export function syncDisplay(value: EtsySyncValue): string {
  if (value === null) return "Not recorded";
  if (typeof value === "object" && !Array.isArray(value)) return `${new Intl.NumberFormat("en-GB", { style: "currency", currency: value.currency }).format(value.minor / 100)} ${value.currency}`;
  return Array.isArray(value) ? value.length ? value.join("\n") : "No tags" : String(value);
}
export function syncInput(value: EtsySyncValue): string { return value === null ? "" : typeof value === "object" && !Array.isArray(value) ? (value.minor / 100).toFixed(2) : Array.isArray(value) ? value.join("\n") : String(value); }
export function syncCurrency(field: EtsySyncFieldRecord) { const value = field.local ?? field.remote; return typeof value === "object" && value !== null && !Array.isArray(value) ? value.currency : "GBP"; }
export function parseSyncInput(field: EtsySyncFieldRecord, input: string): EtsySyncValue {
  if (field.field === "price") { if (!/^\d+(?:\.\d{1,2})?$/u.test(input.trim())) throw new Error("Enter a price with at most two decimal places."); const [whole, fraction = ""] = input.trim().split("."); const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0")); if (!Number.isSafeInteger(minor)) throw new Error("Enter a valid price."); return { minor, currency: syncCurrency(field) }; }
  if (field.field === "stock") { if (!/^\d+$/u.test(input.trim())) throw new Error("Stock must be a whole number."); return Number(input); }
  if (field.field === "tags") return input.split(/\r?\n/u).map((tag) => tag.trim()).filter(Boolean);
  return input;
}
export const syncLabels: Record<string, string> = { no_baseline: "Needs initial review", unchanged: "Unchanged", local_changed: "Changed in DoodleFleet", remote_changed: "Changed on Etsy", both_same: "Identical edits on both sides", conflict: "Conflicting edits", unavailable: "Etsy variant unavailable", local_saved: "Saved locally - review before Etsy", queued: "Queued", running: "Running", confirmed: "Confirmed", completed: "Completed", unknown: "Remote outcome needs checking", outcome_unknown: "Remote outcome needs checking", unavailable_variant: "Etsy variant unavailable", failed: "Needs attention", needs_attention: "Needs attention" };
