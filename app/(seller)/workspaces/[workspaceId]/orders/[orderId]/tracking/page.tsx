import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkLink } from "@/components/artwork/presentation";
import { SupplierTrackingView } from "@/components/supplier-tracking/presentation";
import { canOpenShopCustomerCase } from "@/lib/customer-cases/links";
import { getSupplierTrackingService } from "@/lib/supplier-tracking/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Production and tracking | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; orderId: string }> };
async function Tracking({ params }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId, orderId } = await params;
  const data = await (async () => {
    try { return await getSupplierTrackingService().detail(user, workspaceId, orderId); }
    catch (error) {
      if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound();
      if (error instanceof WorkspaceAccessError && error.status === 409) return null;
      throw error;
    }
  })();
  if (!data) return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8"><h1 className="text-3xl font-semibold">Production and tracking</h1><p className="mt-4">Confirm the original PrintShrimp supplier order before tracking its production.</p><Link href={`/workspaces/${workspaceId}/orders/${orderId}/submit`} prefetch={false} className={artworkLink + " mt-4"}>Open the supplier submission</Link></main>;
  const canOpenCase = await canOpenShopCustomerCase(user, workspaceId, data.shopId);
  return <SupplierTrackingView data={data} canOpenCase={canOpenCase} />;
}
export default function OrderTrackingPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening production and tracking...</p>}><Tracking {...props} /></Suspense>; }
