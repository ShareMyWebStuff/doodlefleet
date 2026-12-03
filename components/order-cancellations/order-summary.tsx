import Link from "next/link";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { RefundMoney } from "@/components/order-refunds/presentation";
import { getOrderCancellationService } from "@/lib/order-cancellations/runtime";
import { getOrderRefundService } from "@/lib/order-refunds/runtime";
import { WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";

/** Remains a Server Component: private actor context never crosses to the browser. */
export async function OrderFinancialSummary({ actor, workspaceId, orderId }: { actor: WorkspaceActor; workspaceId: string; orderId: string }) {
  const result = await (async () => {
    try {
      const cancellations = await getOrderCancellationService().detail(actor, workspaceId, orderId);
      const refunds = await getOrderRefundService().detail(actor, workspaceId, orderId);
      return { cancellations, balance: refunds.balance };
    } catch (error) { if (error instanceof WorkspaceAccessError && [403, 404].includes(error.status)) return null; throw error; }
  })();
  if (!result) return null;
  const { cancellations, balance } = result, base = `/workspaces/${workspaceId}/orders/${orderId}`;
  return <section className={artworkCard + " mt-5"} aria-labelledby="cancellation-financial-summary"><h2 id="cancellation-financial-summary" className="text-xl font-semibold">Cancellation and refund decisions</h2>{cancellations.cancellations.length ? <ul className="mt-4 space-y-3 text-sm">{cancellations.cancellations.map((item) => <li key={item.id} className="rounded border p-3"><p className="font-semibold">{item.stop ? `Supplier stop: ${item.stop.responseStatus}` : item.status.replaceAll("_", " ")}</p><p className="mt-2 [overflow-wrap:anywhere]">{item.nextAction}</p><Link href={base + `/cancellations#cancellation-${item.id}`} prefetch={false} className={artworkLink + " mt-3"}>Open this cancellation record</Link></li>)}</ul> : <p className="mt-3 text-sm">No cancellation recorded.</p>}<dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3"><div><dt className="font-semibold">Amount paid</dt><dd className="mt-2"><RefundMoney amount={balance.paidMinor} currency={balance.currency} divisor={balance.divisor} /></dd></div><div><dt className="font-semibold">Already refunded (confirmed references)</dt><dd className="mt-2"><RefundMoney amount={balance.refundedMinor} currency={balance.currency} divisor={balance.divisor} /></dd></div><div><dt className="font-semibold">Remaining refundable</dt><dd className="mt-2"><RefundMoney amount={balance.remainingMinor} currency={balance.currency} divisor={balance.divisor} /></dd></div></dl>{(balance.reservedMinor > 0 || balance.blockers.length > 0) && <p role="status" className="mt-4 text-sm">Some funds are reserved or need reconciliation. Review the refund ledger before another action.</p>}<div className="mt-4 flex flex-wrap gap-5"><Link href={base + "/cancellations"} prefetch={false} className={artworkLink}>Cancellation and supplier evidence</Link><Link href={base + "/refunds"} prefetch={false} className={artworkLink}>Buyer refund ledger</Link></div></section>;
}
