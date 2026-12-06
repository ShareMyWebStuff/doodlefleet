import { Suspense } from "react";
import { notFound } from "next/navigation";
import { BulkListingDetailView } from "@/components/bulk-listings/presentation";
import { getBulkListingService } from "@/lib/bulk-listings/runtime";
import { BulkListingError } from "@/lib/bulk-listings/policy";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Bulk listing preview | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; batchId: string }> };
async function Batch({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, batchId } = await params;
  const data = await (async () => { try { return await getBulkListingService().get(user, workspaceId, batchId); } catch (error) { if ((error instanceof WorkspaceAccessError || error instanceof BulkListingError) && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <BulkListingDetailView data={data} />;
}
export default function BulkListingPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading saved batch and item outcomes...</p>}><Batch {...props} /></Suspense>; }
