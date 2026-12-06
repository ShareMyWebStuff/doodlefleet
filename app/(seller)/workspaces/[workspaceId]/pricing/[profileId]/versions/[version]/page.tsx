import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtworkTime, artworkLink } from "@/components/artwork/presentation";
import { PricingSnapshotView } from "@/components/pricing/presentation";
import { getPricingService } from "@/lib/pricing/runtime";
import { collectionPageData } from "@/lib/collections/pages";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Approved pricing version | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; profileId: string; version: string }> };
async function Version({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, profileId, version } = await params;
  const data = await collectionPageData(() => getPricingService().get(user, workspaceId, profileId));
  const approved = /^\d+$/u.test(version) ? data.versions.find((item) => item.number === Number(version)) : null; if (!approved) notFound();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/pricing/${profileId}`} prefetch={false} className={artworkLink}>Back to SKU pricing</Link><h1 className="mt-4 text-3xl font-semibold">Approved price version {approved.number}</h1><p className="mt-3 font-medium">Active workspace: {data.access.name} · {approved.snapshot.market}</p><p className="mt-3 text-sm">Approved by {approved.actor.name} · Effective <ArtworkTime value={approved.effectiveAt} /></p><p className="mt-3 text-sm">These retained prices, fee assumptions and supplier costs stay unchanged by later proposals.</p><PricingSnapshotView workspaceId={workspaceId} snapshot={approved.snapshot} />{approved.exceptionReason && <p className="mt-5 whitespace-pre-wrap rounded-lg border p-4 [overflow-wrap:anywhere]">Exact pricing exception: {approved.exceptionReason}</p>}<Link href={`/workspaces/${workspaceId}/approvals/${approved.approvalRequestId}`} prefetch={false} className={artworkLink + " mt-5"}>Open original approval decision</Link></main>;
}
export default function ApprovedPricingPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading retained approved price…</p>}><Version {...props} /></Suspense>; }
