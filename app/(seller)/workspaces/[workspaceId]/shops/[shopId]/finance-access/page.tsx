import { Suspense } from "react";
import { notFound } from "next/navigation";
import { FinanceAccessView } from "@/components/transactions/presentation";
import { getTransactionService } from "@/lib/transactions/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Financial reconciliation access | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; shopId: string }> };
async function Access({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, shopId } = await params;
  const data = await (async () => { try { return await getTransactionService().grants(user, workspaceId, shopId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <FinanceAccessView data={data} />;
}
export default function FinanceAccessPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Checking financial access...</p>}><Access {...props} /></Suspense>; }
