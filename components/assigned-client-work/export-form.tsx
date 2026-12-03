"use client";

import { useRef, useState } from "react";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, supplierButton } from "@/components/suppliers/shared";
import type { AssignedWorkExport, AssignedWorkFilters } from "@/lib/assigned-client-work/policy";

export function CreateAssignedWorkExport({ filters, count }: { filters: AssignedWorkFilters; count: number }) {
  const transport = useWorkspaceSave("The assigned-work export could not be created.");
  const [created, setCreated] = useState<AssignedWorkExport | null>(null);
  const intent = useRef(0);
  return <form className="mt-4 space-y-3" onSubmit={async (event) => {
    event.preventDefault();
    await transport.save<AssignedWorkExport>("/api/assigned-client-work/exports", "POST", { filters, requestKey: transport.requestKey({ filters, intent: intent.current }) }, "Private export prepared. Its source permissions will be checked again when downloaded.", (result) => { intent.current += 1; setCreated(result); });
  }}>
    <button type="submit" disabled={transport.busy || !count} aria-busy={transport.busy} className={supplierButton + " max-w-full whitespace-normal"}>{transport.busy ? "Preparing private CSV..." : `Prepare CSV for all ${count} matching rows`}</button>
    <SupplierFeedback error={transport.error} message={transport.message} busy={transport.busy} />
    {created && <a href={created.downloadHref} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Download prepared CSV ({created.rowCount} rows)</a>}
    <p className="text-sm text-muted-foreground">Includes matching rows beyond this page. Download requires your current account and access to every included item. Regenerate the export after any client access changes.</p>
  </form>;
}
