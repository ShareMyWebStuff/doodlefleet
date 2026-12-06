import { BrandGuideWorkContext } from "@/components/brand-guides/context";
import { DigitalPublicationFiles } from "@/components/digital-file-packs/presentation";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ListingBuyerPreview } from "@/components/listings/presentation";
import { PublicationSignoffForm, RevalidatePublicationButton } from "@/components/listing-publication/forms";
import { PublicationHistory, PublicationIssues, PublicationRuleSources, PublicationTerms } from "@/components/listing-publication/presentation";
import { artworkLink } from "@/components/artwork/presentation";
import { getDatabase } from "@/lib/db";
import { getListingPublicationService } from "@/lib/listing-publication/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Review for publication | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; listingId: string }> };
async function Review({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, listingId } = await params;
  const data = await (async () => { try { return await getListingPublicationService().get(user, workspaceId, listingId); } catch(error) { if (error instanceof WorkspaceAccessError && [400,403,404].includes(error.status)) notFound(); throw error; } })();
  const destination = data.snapshot.destination;
  const linked = data.currentApproval && data.access.role === "owner" ? await getDatabase().etsyExternalListing.findUnique({ where: { workspaceId_listingId: { workspaceId, listingId } }, select: { id: true } }) : null;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/listings/${listingId}`} prefetch={false} className={artworkLink}>Back to the draft editor</Link><h1 className="mt-4 text-3xl font-semibold">Review for publication</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><div className="mt-5 rounded-xl border p-5"><h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{data.detail.listing.title}</h2><p className="mt-3 font-semibold">Destination shop: {destination.shopName ?? "Not selected"}</p><p className="mt-2">Channel: {destination.channel ?? "Not selected"} · Market: {destination.market} · Currency: {destination.currency}</p><p className="mt-3 text-sm">Rule set {data.validation.ruleSet.id} · Version {data.validation.ruleSet.version}</p><p role="status" className="mt-3 font-semibold">{data.currentApproval ? `Current saved listing approved as revision ${data.currentApproval.revision}.` : data.history.length ? "Current saved listing needs fresh sign-off. Earlier approvals remain in history." : "This saved listing has not been signed off for this destination."}</p><p className="mt-3 text-sm text-muted-foreground">This review uses saved values, including listing-specific overrides. Unsaved form edits are excluded. Sign-off records local owner consent and does not publish or authorise a marketplace connection.</p><div className="mt-4"><RevalidatePublicationButton /></div></div>{data.currentApproval && data.access.role === "owner" && <Link href={`/workspaces/${workspaceId}/listings/${listingId}/publish`} prefetch={false} className={artworkLink + " mt-5 inline-block"}>Publish to Etsy</Link>}{linked && data.currentApproval && data.access.role === "owner" && <Link href={`/workspaces/${workspaceId}/listings/${listingId}/schedule`} prefetch={false} className={artworkLink + " mt-5 ml-5 inline-block"}>Schedule update</Link>}<BrandGuideWorkContext actor={user} workspaceId={workspaceId} subjectKind="listing" subjectId={listingId} canAdopt={data.permissions.canEdit} />
<PublicationIssues validation={data.validation} /><ListingBuyerPreview data={data.detail} showCompleteness={false} /><DigitalPublicationFiles snapshot={data.snapshot} workspaceId={workspaceId} /><PublicationTerms snapshot={data.snapshot} /><PublicationSignoffForm key={data.fingerprint} workspaceId={workspaceId} data={data} /><PublicationHistory records={data.history} workspaceId={workspaceId} listingId={listingId} /><PublicationRuleSources validation={data.validation} /></main>;
}
export default function ListingPublicationPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Validating the saved listing…</p>}><Review {...props} /></Suspense>; }
