"use client";

import { useRef, type ReactNode } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, supplierButton } from "@/components/suppliers/shared";

export const invoiceField = "mt-2 block min-h-12 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base";
export const invoiceCard = "min-w-0 rounded-xl border bg-card p-5 text-card-foreground sm:p-6";
export const invoiceLink = "inline-flex min-h-11 items-center text-primary underline underline-offset-4 [overflow-wrap:anywhere]";
export function invoiceText(form: FormData, field: string) { return String(form.get(field) ?? "").trim(); }

/** Preserve the intent on a failed send; an intentional later record gets a new identity. */
export function InvoiceRecordForm({ endpoint, method = "POST", button, success, children, build, done, refreshPage = true }: {
  endpoint: string; method?: "POST" | "PATCH"; button: string; success: string; children: ReactNode;
  build: (form: FormData) => Record<string, unknown>; done?: (result: unknown) => void; refreshPage?: boolean;
}) {
  const transport = useWorkspaceSave("The service invoice record could not be saved.");
  const intent = useRef(0);
  return <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault();
    try {
      const body = build(new FormData(event.currentTarget));
      const requestKey = transport.requestKey({ ...body, intent: intent.current });
      await transport.save(endpoint, method, { ...body, requestKey }, success, (result) => { intent.current += 1; done?.(result); }, refreshPage);
    } catch (error) { transport.setError(error instanceof Error ? error.message : "Check the invoice fields."); }
  }}>
    <fieldset disabled={transport.busy} aria-busy={transport.busy} className="min-w-0 space-y-4 disabled:opacity-60">{children}<button type="submit" className={supplierButton + " max-w-full whitespace-normal"}>{transport.busy ? "Saving invoice record..." : button}</button></fieldset>
    <SupplierFeedback error={transport.error} message={transport.message} busy={transport.busy} />
  </form>;
}
