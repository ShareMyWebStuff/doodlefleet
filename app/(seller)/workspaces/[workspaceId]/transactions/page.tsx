import { Suspense } from "react";
import { notFound } from "next/navigation";
import { TransactionListView } from "@/components/transactions/presentation";
import { getTransactionService } from "@/lib/transactions/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Transactions and reconciliation | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Transactions({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId } = await params, filters = await searchParams;
  const data = await (async () => { try { return await getTransactionService().list(user, workspaceId, filters); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <TransactionListView data={data} />;
}
export default function TransactionsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Reconciling financial records...</p>}><Transactions {...props} /></Suspense>; }
