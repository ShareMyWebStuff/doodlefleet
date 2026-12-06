import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { GrantDispatcher, RevokeDispatcher } from "@/components/supplier-tracking/actions";
import { getSupplierTrackingService } from "@/lib/supplier-tracking/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Authorised tracking updates | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; shopId: string }> };
async function Access({ params }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId, shopId } = await params;
  const data = await (async () => {
    try { return await getSupplierTrackingService().grants(user, workspaceId, shopId); }
    catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; }
  })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
    <Link href={`/workspaces/${workspaceId}/shops/${shopId}/connections`} prefetch={false} className={artworkLink}>Back to shop connections</Link>
    <h1 className="mt-4 text-3xl font-semibold">Authorised tracking updates</h1>
    <p className="mt-3 font-medium">{data.shop.name} - Active workspace: {data.access.name}</p>
    <p className="mt-3 text-sm">This separate shop permission lets a named Operator confirm parcel contents and record eligible tracking on Etsy. A successful Etsy update notifies the buyer. The person also needs current shop fulfilment access.</p>
    <Link href={`/workspaces/${workspaceId}/shops/${shopId}/fulfilment-access`} prefetch={false} className={artworkLink + " mt-4"}>Manage shop fulfilment access</Link>
    <section className={artworkCard + " mt-5"}><h2 className="mb-4 text-xl font-semibold">Authorise a named Operator</h2>{!data.people.length && <p className="mb-4 text-sm">Grant an active Operator shop fulfilment access first.</p>}<GrantDispatcher data={data} /></section>
    <section className="mt-7" aria-labelledby="dispatch-grants-heading"><h2 id="dispatch-grants-heading" className="text-2xl font-semibold">Grant history</h2>
      {data.grants.length ? <ul className="mt-4 space-y-4">{data.grants.map((grant) => <li key={grant.id} className={artworkCard}><h3 className="text-lg font-semibold">{grant.userName}</h3><p className="mt-2 text-sm">{grant.revokedAt ? "Revoked" : grant.active ? "Active" : "Expired or current authority unavailable"}</p><p className="mt-3 text-sm">Expires <ArtworkTime value={grant.expiresAt} /></p><p className="mt-2 text-sm">Granted by {grant.grantedByName}, <ArtworkTime value={grant.createdAt} /></p><p className="mt-3 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{grant.reason}</p>{grant.revokedAt ? <p className="mt-3 text-sm">Revoked <ArtworkTime value={grant.revokedAt} /></p> : <div className="mt-4"><RevokeDispatcher data={data} grantId={grant.id} /></div>}</li>)}</ul> : <p className={artworkCard + " mt-4"}>No Operator has a tracking-update grant for this shop.</p>}
    </section>
  </main>;
}
export default function DispatchAccessPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Checking tracking-update grants...</p>}><Access {...props} /></Suspense>; }
