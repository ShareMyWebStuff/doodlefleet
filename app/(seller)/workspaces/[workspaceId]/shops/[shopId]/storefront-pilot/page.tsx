import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StorefrontPilotEditor } from "@/components/storefront-pilot/editor";
import { getStorefrontPilotService } from "@/lib/storefront-pilot/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Shopify and owned storefront pilot | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; shopId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, shopId } = await params;
  const data = await (async () => { try { return await getStorefrontPilotService().get(user, workspaceId, shopId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6"><nav aria-label="Storefront pilot context" className="mb-5 flex flex-wrap gap-4"><Link className="inline-flex min-h-11 items-center underline" href={`/workspaces/${workspaceId}/storefront-pilots`}>All storefront pilots</Link>{data.permissions.canAssign && <><Link className="inline-flex min-h-11 items-center underline" href={`/workspaces/${workspaceId}/shops/${shopId}/setup`}>Shop setup and buyer experience</Link><Link className="inline-flex min-h-11 items-center underline" href={`/workspaces/${workspaceId}/launch-checklists`}>Launch checklist</Link></>}</nav><h1 className="text-3xl font-semibold">Shopify and owned storefront pilot</h1><p className="mt-3 text-lg font-medium [overflow-wrap:anywhere]">{data.workspace.name} · {data.shop.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Agree the range and responsibilities, inspect the buyer journey and trace the exact order. Payment activation, domain changes, transfer and live purchases each require specific merchant authority.</p><StorefrontPilotEditor key={`${workspaceId}:${shopId}`} initial={data} workspaceId={workspaceId} shopId={shopId} /></main>;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading storefront pilot...</p>}><Content {...props} /></Suspense>; }
