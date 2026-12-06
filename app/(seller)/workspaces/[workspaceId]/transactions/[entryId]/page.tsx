import { Suspense } from "react";
import { notFound } from "next/navigation";
import { TransactionEntryView } from "@/components/transactions/presentation";
import { getTransactionService } from "@/lib/transactions/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Financial entry and allocation | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; entryId: string }>; searchParams: Promise<{ orderReference?: string }> };
async function Entry({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, entryId } = await params, query = await searchParams;
  const data = await (async () => { try { return await getTransactionService().detail(user, workspaceId, entryId, { orderReference: query.orderReference }); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <TransactionEntryView data={data} orderReference={query.orderReference} />;
}
export default function TransactionEntryPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening the retained financial entry...</p>}><Entry {...props} /></Suspense>; }
