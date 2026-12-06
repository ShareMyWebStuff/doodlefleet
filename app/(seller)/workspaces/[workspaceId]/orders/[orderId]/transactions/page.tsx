import { Suspense } from "react";
import { notFound } from "next/navigation";
import { OrderTransactionsView } from "@/components/transactions/presentation";
import { getTransactionService } from "@/lib/transactions/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Order income, charges and contribution | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; orderId: string }> };
async function Transactions({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, orderId } = await params;
  const data = await (async () => { try { return await getTransactionService().order(user, workspaceId, orderId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <OrderTransactionsView data={data} />;
}
export default function OrderTransactionsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Calculating order contribution...</p>}><Transactions {...props} /></Suspense>; }
