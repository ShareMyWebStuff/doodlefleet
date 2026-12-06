import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CreateLibraryDraftForm } from "@/components/listings/forms";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getListingProfileService } from "@/lib/listing-profiles/runtime";
import { getListingLibraryService } from "@/lib/listings/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Start a listing draft | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<{ productId?: string | string[]; profileId?: string | string[] }> };
async function NewListing({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const { productId, profileId } = await searchParams;
  const { options, selectedProfile } = await (async () => { try { if (Array.isArray(productId) || Array.isArray(profileId)) throw new WorkspaceAccessError(400, "Choose one source product."); const options = await getListingLibraryService().options(user, workspaceId, { productId }); if (options.access.role === "reviewer") notFound(); const selectedProfile = profileId ? await getListingProfileService().get(user, workspaceId, profileId) : null; return { options, selectedProfile }; } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/listings`} prefetch={false} className={artworkLink}>Back to Your listings</Link><h1 className="mt-4 text-3xl font-semibold">Start a listing draft</h1><p className="mt-3 font-medium">Active workspace: {options.access.name}</p><section className={artworkCard + " mt-6"}>{selectedProfile && <p className="text-sm">After creating the draft, compare {selectedProfile.profile.name} and choose the individual fields to apply.</p>}<CreateLibraryDraftForm key={`${workspaceId}:${productId ?? "none"}:${profileId ?? "none"}`} workspaceId={workspaceId} options={options} productId={typeof productId === "string" ? productId : undefined} profileId={typeof profileId === "string" ? profileId : undefined} /></section></main>;
}
export default function NewListingPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading draft sources…</p>}><NewListing {...props} /></Suspense>; }
