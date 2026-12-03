"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useWorkspaceSave } from "@/components/seller/use-workspace-save";
import { SupplierFeedback, supplierButton } from "@/components/suppliers/shared";
import type { EtsyReceiptJobDetail } from "@/lib/etsy-receipts/policy";

export function ReconcileReceipts({ workspaceId, shopId, shopName, disabled = false }: { workspaceId: string; shopId: string; shopName: string; disabled?: boolean }) {
  const transport = useWorkspaceSave("Receipt reconciliation could not be queued."), intent = useRef(0), router = useRouter();
  const [fullScan, setFullScan] = useState(false);
  return <div className="space-y-3"><label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" checked={fullScan} disabled={transport.busy || disabled} onChange={(event) => setFullScan(event.target.checked)} className="mt-1 size-5 shrink-0" />Check the complete receipt history for older missing orders</label><button type="button" className={supplierButton} disabled={transport.busy || disabled} onClick={async () => {
    const body = { fullScan, requestKey: transport.requestKey({ fullScan, intent: intent.current }) };
    await transport.save<EtsyReceiptJobDetail>(`/api/workspaces/${workspaceId}/orders/shops/${shopId}/reconcile`, "POST", body, "Reconciliation queued. It will continue when you leave this page.", (result) => { intent.current += 1; router.push(`/workspaces/${workspaceId}/orders/jobs/${result.job.id}`); });
  }}>{transport.busy ? "Queuing receipt check..." : `Reconcile ${shopName}`}</button><SupplierFeedback error={transport.error} message={transport.message} /></div>;
}

export function RetryReceiptJob({ workspaceId, jobId, nextAttemptAt }: { workspaceId: string; jobId: string; nextAttemptAt: Date | string }) {
  const transport = useWorkspaceSave("Receipt reconciliation could not be resumed."), intent = useRef(0);
  return <div className="space-y-3"><button type="button" className={supplierButton} disabled={transport.busy} onClick={async () => {
    await transport.save(`/api/workspaces/${workspaceId}/orders/jobs/${jobId}/retry`, "POST", { requestKey: transport.requestKey({ intent: intent.current }) }, "Retry queued from the saved checkpoint. Any Etsy retry delay still applies.", () => { intent.current += 1; });
  }}>Resume saved reconciliation</button><SupplierFeedback error={transport.error} message={transport.message} /><p className="text-xs text-muted-foreground">Earliest next attempt: {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" }).format(new Date(nextAttemptAt))}. Confirmed receipts remain saved.</p></div>;
}

export function RefreshReceipt({ workspaceId, orderId }: { workspaceId: string; orderId: string }) {
  const transport = useWorkspaceSave("The current Etsy receipt could not be queued for checking."), intent = useRef(0), router = useRouter();
  return <div className="space-y-3"><button type="button" className={supplierButton} disabled={transport.busy} onClick={async () => {
    await transport.save<EtsyReceiptJobDetail>(`/api/workspaces/${workspaceId}/orders/${orderId}/refresh`, "POST", { requestKey: transport.requestKey({ intent: intent.current }) }, "Current receipt check queued.", (result) => { intent.current += 1; router.push(`/workspaces/${workspaceId}/orders/jobs/${result.job.id}`); });
  }}>Check current receipt on Etsy</button><SupplierFeedback error={transport.error} message={transport.message} /><p className="text-xs text-muted-foreground">The worker reads the current receipt from this authorised shop before updating the local record.</p></div>;
}
