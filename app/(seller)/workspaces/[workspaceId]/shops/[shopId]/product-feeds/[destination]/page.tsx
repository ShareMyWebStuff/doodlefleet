import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ProductFeedPage } from "@/components/product-feeds/presentation";
import { getProductFeedService } from "@/lib/product-feeds/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Product feed eligibility and health | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; shopId: string; destination: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, shopId, destination } = await params;
  const data = await (async () => {
    try { return await getProductFeedService().get(user, workspaceId, shopId, destination); }
    catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; }
  })();
  return <ProductFeedPage data={data} now={new Date().toISOString()} />;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading feed eligibility and health...</p>}><Content {...props} /></Suspense>; }
