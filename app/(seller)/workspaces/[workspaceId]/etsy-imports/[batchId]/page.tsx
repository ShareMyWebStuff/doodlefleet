import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EtsyImportItems } from "@/components/etsy-imports/presentation";
import { RefreshEtsyPreview } from "@/components/etsy-imports/forms";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getEtsyImportService } from "@/lib/etsy-imports/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Review Etsy import | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; batchId: string }> };
async function Preview({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, batchId } = await params;
  const data = await (async () => { try { return await getEtsyImportService().get(user,workspaceId,batchId); } catch(error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><div className="flex flex-wrap gap-5"><Link href={`/workspaces/${workspaceId}/etsy-imports`} prefetch={false} className={artworkLink}>Back to Import from Etsy</Link><Link href={`/workspaces/${workspaceId}/listings`} prefetch={false} className={artworkLink}>Your listings</Link></div><h1 className="mt-4 text-3xl font-semibold">Review Etsy import</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">Source shop: {data.batch.shopName}</h2><p className="mt-3 font-semibold [overflow-wrap:anywhere]">Etsy {data.batch.externalShopName} · Shop ID {data.batch.externalShopId}</p><p className="mt-2 text-sm">Snapshot recorded <ArtworkTime value={data.batch.createdAt} /></p><p role="status" className="mt-3 font-semibold">{data.batch.applied} applied · {data.batch.skipped} skipped · {data.batch.pending} pending / {data.batch.total} listings</p><p className="mt-3 text-sm text-muted-foreground">Review and confirm each row independently. A conflict requires an explicit choice. Completed rows stay saved if another row fails or you leave the page.</p><p className="mt-2 text-sm text-muted-foreground">This flow reads Etsy and stores local catalogue links. It does not publish, alter Etsy inventory, approve supplier mappings or submit orders.</p><div className="mt-4"><RefreshEtsyPreview /></div></section><EtsyImportItems data={data} workspaceId={workspaceId} /></main>;
}
export default function EtsyImportPreviewPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading the saved Etsy preview…</p>}><Preview {...props} /></Suspense>; }
