import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CustomerCaseView } from "@/components/customer-cases/presentation";
import { getCustomerCaseService } from "@/lib/customer-cases/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Customer case | PeppyPress", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; caseId: string }> };
async function Case({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, caseId } = await params;
  const result = await (async () => { try { const service = getCustomerCaseService(), data = await service.detail(user, workspaceId, caseId); return { data, options: await service.options(user, workspaceId, { shopId: data.record.shopId, ...(data.source.orderId ? { orderId: data.source.orderId } : {}) }) }; } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <CustomerCaseView data={result.data} options={result.options} />;
}
export default function CustomerCaseDetailPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening private case history...</p>}><Case {...props} /></Suspense>; }
