import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getListingProfileService } from "@/lib/listing-profiles/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Listing profiles | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Profiles({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const { data, workspaces } = await (async () => { try { return { data: await getListingProfileService().list(user, workspaceId), workspaces: await listAccessibleWorkspaces(getDatabase(), user) }; } catch (error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  const base = `/workspaces/${workspaceId}/listing-profiles`;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><h1 className="text-3xl font-semibold">Listing profiles</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Reuse selected copy and listing settings. Each application is compared with the latest saved draft and confirmed individually.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="listing-profiles" /><div className="flex flex-wrap gap-5"><Link href={`${base}/new`} prefetch={false} className={artworkLink}>Create listing profile</Link><Link href={`/workspaces/${workspaceId}/listings`} prefetch={false} className={artworkLink}>Your listings</Link></div>{!data.profiles.length ? <p className={artworkCard + " mt-5"}>No listing profiles yet. Create a named profile and choose the fields to reuse.</p> : <ul className="mt-5 grid min-w-0 gap-5 sm:grid-cols-2">{data.profiles.map((profile) => <li key={profile.id} className={artworkCard}><h2 className="text-xl font-semibold [overflow-wrap:anywhere]"><Link href={`${base}/${profile.id}`} prefetch={false} className={artworkLink}>{profile.name}</Link></h2><p className="mt-3 text-sm">Current version {profile.currentVersion}</p><p className="mt-2 text-sm text-muted-foreground">Saved <ArtworkTime value={profile.updatedAt} /></p><Link href={`/workspaces/${workspaceId}/listings/new?${new URLSearchParams({ profileId: profile.id })}`} prefetch={false} className={artworkLink + " mt-3"}>Start draft and compare this profile</Link></li>)}</ul>}</main>;
}
export default function ListingProfilesPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading listing profiles...</p>}><Profiles {...props} /></Suspense>; }
