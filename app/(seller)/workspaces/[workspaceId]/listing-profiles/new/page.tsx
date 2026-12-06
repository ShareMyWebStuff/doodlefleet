import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ListingProfileForm } from "@/components/listing-profiles/forms";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getListingProfileService } from "@/lib/listing-profiles/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Create listing profile | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function NewProfile({ params }: Props) {
 const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
 const data = await (async () => { try { return await getListingProfileService().list(user, workspaceId); } catch(error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
 return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/listing-profiles`} prefetch={false} className={artworkLink}>Back to listing profiles</Link><h1 className="mt-4 text-3xl font-semibold">Create listing profile</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><section className={artworkCard + " mt-5"}><ListingProfileForm key={workspaceId} workspaceId={workspaceId} /></section></main>;
}
export default function NewListingProfilePage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading profile form...</p>}><NewProfile {...props} /></Suspense>; }
