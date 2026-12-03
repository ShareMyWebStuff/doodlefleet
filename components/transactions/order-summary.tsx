import Link from "next/link";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getTransactionService } from "@/lib/transactions/runtime";
import { WorkspaceAccessError, type WorkspaceActor } from "@/lib/workspaces/access";
import { categoryName, FinanceMoney } from "./presentation";

export async function OrderTransactionSummary({ actor, workspaceId, orderId }: { actor: WorkspaceActor; workspaceId: string; orderId: string }) {
  const data = await (async () => { try { return await getTransactionService().order(actor, workspaceId, orderId); } catch (error) { if (error instanceof WorkspaceAccessError && [403, 404].includes(error.status)) return null; throw error; } })();
  if (!data) return null;
  const href = `/workspaces/${workspaceId}/orders/${orderId}/transactions`;
  return <section className={artworkCard + " mt-5"} aria-labelledby="order-transactions-summary"><h2 id="order-transactions-summary" className="text-xl font-semibold">Income, charges and contribution</h2>{data.contribution.currencies.map((row) => <p key={`${row.currency}:${row.divisor}`} className="mt-3 text-sm"><strong>{row.complete ? "Confirmed contribution" : "Incomplete - confirmed entries so far"}: </strong><FinanceMoney amount={row.confirmedMinor} currency={row.currency} divisor={row.divisor} /></p>)}{!data.contribution.currencies.length && <p className="mt-3 text-sm">Incomplete. Reconcile the receipt and expected costs.</p>}<p className="mt-3 text-sm">Estimates remain separate from confirmed charges. Each currency is calculated independently.</p><Link href={href} prefetch={false} className={artworkLink + " mt-4"}>Open transactions and reconciliation for this order</Link>{data.entries.length > 0 && <ul className="mt-4 space-y-3 text-sm">{data.entries.slice(0, 5).map((entry) => <li key={entry.id} className="[overflow-wrap:anywhere]"><Link href={entry.href} prefetch={false} className={artworkLink}>{categoryName(entry.category)} - {entry.reference}</Link> - <FinanceMoney amount={entry.amountMinor} currency={entry.currency} divisor={entry.divisor} /> ({entry.status})</li>)}</ul>}</section>;
}
