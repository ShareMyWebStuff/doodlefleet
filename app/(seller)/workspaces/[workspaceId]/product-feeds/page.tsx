import { Suspense } from "react";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { FeedShopList } from "@/components/product-feeds/presentation";
import { getDatabase } from "@/lib/db";
import { getProductFeedService } from "@/lib/product-feeds/runtime";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Product feeds | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const data = await (async () => {
    try { return await getProductFeedService().list(user, workspaceId); }
    catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; }
  })();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><h1 className="text-3xl font-semibold">Product feeds</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Check the destination&apos;s account, domain and checkout requirements, preview approved catalogue items, and track delivery separately from item approval.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="product-feeds" /><FeedShopList data={data} /></main>;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading product feeds...</p>}><Content {...props} /></Suspense>; }
