"use client";

import { useRef, type ReactNode } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, supplierButton } from "@/components/suppliers/shared";

/** Retries keep their request identity; a later intentional record gets a new one. */
export function LaunchRecordForm({ endpoint, button, success, children, build, done }: {
  endpoint: string; button: string; success: string; children: ReactNode;
  build: (form: FormData) => Record<string, unknown>; done?: (result: unknown) => void;
}) {
  const transport = useWorkspaceSave("The launch record could not be saved.");
  const intent = useRef(0);
  return <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault();
    try {
      const body = build(new FormData(event.currentTarget));
      const requestKey = transport.requestKey({ ...body, intent: intent.current });
      await transport.save(endpoint, "POST", { ...body, requestKey }, success, (result) => { intent.current += 1; done?.(result); });
    } catch (error) { transport.setError(error instanceof Error ? error.message : "Check the launch evidence."); }
  }}>
    <fieldset disabled={transport.busy} className="min-w-0 space-y-4">{children}<button className={supplierButton} type="submit">{transport.busy ? "Saving record..." : button}</button></fieldset>
    <SupplierFeedback error={transport.error} message={transport.message} />
  </form>;
}

export const launchText = (form: FormData, field: string) => String(form.get(field) ?? "").trim();
