import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ListingBuyerPreview } from "@/components/listings/presentation";
import { artworkLink } from "@/components/artwork/presentation";
import { getListingLibraryService } from "@/lib/listings/runtime";
import { safeListingReturnTo } from "@/lib/listings/links";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Saved listing preview | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; listingId: string }>; searchParams: Promise<{ returnTo?: string | string[] }> };
async function Preview({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, listingId } = await params;
  const data = await (async () => { try { return await getListingLibraryService().preview(user, workspaceId, listingId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const returnTo = safeListingReturnTo((await searchParams).returnTo, workspaceId);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><div className="flex flex-wrap gap-5"><Link href={`/workspaces/${workspaceId}/listings/${listingId}?${new URLSearchParams({ returnTo })}`} prefetch={false} className={artworkLink}>{data.permissions.canEdit ? "Back to the listing editor" : "Back to saved listing details"}</Link><Link href={returnTo} prefetch={false} className={artworkLink}>Return to the library or work view</Link></div><h1 className="mt-4 text-3xl font-semibold">Saved listing preview</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-sm text-muted-foreground">Copy, gallery and retail prices come from this saved draft. This local preview is private to authorised workspace members.</p><ListingBuyerPreview data={data} /></main>;
}
export default function ListingPreviewPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading the saved buyer-facing preview…</p>}><Preview {...props} /></Suspense>; }
