import Link from "next/link";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { ReconcileReceipts, RetryReceiptJob } from "@/components/orders/forms";
import type { EtsyOrderMoney, EtsyOrderShop, EtsyReceiptJobRecord } from "@/lib/etsy-receipts/policy";

export function OrderMoney({ value }: { value: EtsyOrderMoney | null | undefined }) {
  if (!value) return <span>Not provided</span>;
  const precision = new Intl.NumberFormat("en-GB", { style: "currency", currency: value.currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const parts = value.decimal.split(".");
  const amount = value.decimal.includes("/") ? value.decimal : parts[0] + (precision || parts[1] ? "." + (parts[1] ?? "").padEnd(precision, "0") : "");
  return <span className="tabular-nums [overflow-wrap:anywhere]">{value.currency} {amount}</span>;
}
export function OrderStatus({ status }: { status: string }) { return <span className="font-semibold capitalize">{status.replaceAll("_", " ")}</span>; }

export function ReceiptJobSummary({ workspaceId, job }: { workspaceId: string; job: EtsyReceiptJobRecord }) {
  return <article className={artworkCard + " min-w-0"}><Link href={`/workspaces/${workspaceId}/orders/jobs/${job.id}`} prefetch={false} className={artworkLink}>{job.shopName} · {job.mode === "receipt" ? `Receipt ${job.receiptId}` : "Receipt reconciliation"}</Link><p className="mt-2 text-sm"><OrderStatus status={job.status} /> · {job.phase.replaceAll("_", " ")}</p><p className="mt-2 text-sm">{job.processedCount} receipts stored · {job.skippedUnpaidCount} unpaid receipts skipped · {job.pageCount} pages saved</p>{job.lastError && <p role="status" className="mt-3 whitespace-pre-wrap text-sm text-destructive [overflow-wrap:anywhere]">{job.lastError}</p>}<p className="mt-2 text-xs text-muted-foreground">Requested by {job.requesterName} · <ArtworkTime value={job.createdAt} /></p>{job.canRetry && <div className="mt-4"><RetryReceiptJob workspaceId={workspaceId} jobId={job.id} nextAttemptAt={job.nextAttemptAt} /></div>}</article>;
}

export function OrderShopStatus({ workspaceId, shop }: { workspaceId: string; shop: EtsyOrderShop }) {
  return <article className={artworkCard + " min-w-0"}><h3 className="text-lg font-semibold [overflow-wrap:anywhere]">{shop.name}</h3><p className="mt-2 text-sm">Etsy connection: <OrderStatus status={shop.connectionStatus} />{shop.externalShopId ? ` · Shop ${shop.externalShopId}` : ""}</p><dl className="mt-4 space-y-3 text-sm"><div><dt className="font-semibold">Last successful reconciliation</dt><dd className="mt-1">{shop.lastSuccessfulReconciliation ? <ArtworkTime value={shop.lastSuccessfulReconciliation} /> : "No completed reconciliation yet"}</dd></div><div><dt className="font-semibold">Updates checked through</dt><dd className="mt-1">{shop.coveredThrough ? <ArtworkTime value={shop.coveredThrough} /> : "Not checked yet"}</dd></div></dl>{shop.issue && <p className="mt-3 text-sm">{shop.issue}</p>}{shop.lastError && <p role="status" className="mt-3 whitespace-pre-wrap text-sm text-destructive [overflow-wrap:anywhere]">Current sync failure: {shop.lastError}</p>}<Link href={`/workspaces/${workspaceId}/shops/${shop.id}/connections`} prefetch={false} className={artworkLink + " mt-3"}>Manage Etsy connection and order-read consent</Link><div className="mt-4"><ReconcileReceipts workspaceId={workspaceId} shopId={shop.id} shopName={shop.name} disabled={!shop.canReconcile} /></div>{shop.activeJobId && <Link href={`/workspaces/${workspaceId}/orders/jobs/${shop.activeJobId}`} prefetch={false} className={artworkLink + " mt-3"}>Open saved reconciliation progress</Link>}</article>;
}

export const receiptMoneyLabels: Record<string, string> = {
  grandtotal: "Grand total", grandTotal: "Grand total", subtotal: "Subtotal", totalPrice: "Items total", total_price: "Items total", totalShippingCost: "Shipping", total_shipping_cost: "Shipping", totalTaxCost: "Tax", total_tax_cost: "Tax", totalVatCost: "VAT", total_vat_cost: "VAT", discountAmount: "Discount", discount_amt: "Discount", giftWrapPrice: "Gift wrap", gift_wrap_price: "Gift wrap",
};
