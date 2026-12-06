import { ServiceDeskReturn } from "@/components/assigned-client-work/return-link";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ApprovedPublicationPreview, PublicationRuleSources, PublicationTerms } from "@/components/listing-publication/presentation";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getListingPublicationService } from "@/lib/listing-publication/runtime";
import { getWorkspaceAccess, WorkspaceAccessError } from "@/lib/workspaces/access";
import { getDatabase } from "@/lib/db";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Approved listing snapshot | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; listingId: string; approvalId: string }>; searchParams: Promise<{ deskReturnTo?: string | string[] }> };
async function Approved({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, listingId, approvalId } = await params;
  const { record, access } = await (async () => { try { const record = await getListingPublicationService().history(user, workspaceId, listingId, approvalId); const access = await getWorkspaceAccess(getDatabase(), user, workspaceId); return { record, access }; } catch(error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><ServiceDeskReturn workspaceId={workspaceId} merchantName={access.name} returnTo={(await searchParams).deskReturnTo} /><div className="flex flex-wrap gap-5"><Link href={`/workspaces/${workspaceId}/listings/${listingId}/publication`} prefetch={false} className={artworkLink}>Review the current saved listing</Link><Link href={`/workspaces/${workspaceId}/approvals?view=history`} prefetch={false} className={artworkLink}>Work → Approvals</Link></div><h1 className="mt-4 text-3xl font-semibold">Approved listing revision {record.revision}</h1><p className="mt-3 font-medium">Active workspace: {access.name}</p><section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">Recorded owner sign-off</h2><p className="mt-3 font-semibold">Destination: {record.snapshot.destination.shopName} · {record.snapshot.destination.channel}</p><p className="mt-2 text-sm">{record.actorName} · <ArtworkTime value={record.createdAt} /></p><p className="mt-2 text-sm">Rule-set version {record.ruleSetVersion} · PP-005 approval {record.approvalId}</p><p role="status" className="mt-3 font-semibold">{record.isCurrent ? "This approval matches the current saved listing." : "This is a historical snapshot. It does not approve the current saved listing."}</p>{record.note && <p className="mt-4 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{record.note}</p>}<p className="mt-3 text-sm text-muted-foreground">The values and private images below come from the retained approved revision. Later draft edits cannot rewrite this evidence.</p></section><ApprovedPublicationPreview record={record} access={access} /><PublicationTerms snapshot={record.snapshot} /><PublicationRuleSources validation={record.validation} /></main>;
}
export default function ApprovedListingPublicationPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading the approved listing snapshot…</p>}><Approved {...props} /></Suspense>; }
