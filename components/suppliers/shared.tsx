"use client";

import type { ReactNode } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";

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

export function useSupplierSave() { return useWorkspaceSave("The supplier record could not be saved."); }
