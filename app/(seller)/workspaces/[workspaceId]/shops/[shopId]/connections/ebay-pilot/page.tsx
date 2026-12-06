import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EbayPilotEditor } from "@/components/ebay-pilot/editor";
import { getEbayPilotService } from "@/lib/ebay-pilot/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "eBay pilot checklist | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; shopId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, shopId } = await params;
  const data = await (async () => { try { return await getEbayPilotService().get(user, workspaceId, shopId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6"><nav aria-label="Pilot context" className="mb-5 flex flex-wrap gap-4"><Link className="inline-flex min-h-11 items-center underline" href={`/workspaces/${workspaceId}/ebay-pilots`}>All pilot shops</Link>{data.permissions.canConfigure && <><Link className="inline-flex min-h-11 items-center underline" href={`/workspaces/${workspaceId}/connections`}>Connections</Link><Link className="inline-flex min-h-11 items-center underline" href={`/workspaces/${workspaceId}/launch-checklists`}>Launch checklist</Link></>}</nav><h1 className="text-3xl font-semibold">eBay pilot checklist</h1><p className="mt-3 text-lg font-medium [overflow-wrap:anywhere]">{data.access.name} · {data.shop.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Rehearse listing, a paid order with tracking and a separate cancellation. Each test needs its own owner authorisation. Completion applies to this shop and approved range only.</p><EbayPilotEditor initial={data} workspaceId={workspaceId} shopId={shopId} /></main>;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading pilot checklist...</p>}><Content {...props} /></Suspense>; }
