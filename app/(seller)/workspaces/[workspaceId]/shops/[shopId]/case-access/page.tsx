import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { GrantCaseManager, RevokeCaseManager } from "@/components/customer-cases/forms";
import { getCustomerCaseService } from "@/lib/customer-cases/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Authorised customer-case Operators | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; shopId: string }> };
async function Access({ params }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId, shopId } = await params;
  const data = await (async () => { try { return await getCustomerCaseService().grants(user, workspaceId, shopId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6"><Link href={`/workspaces/${workspaceId}/customer-cases?shopId=${encodeURIComponent(shopId)}`} prefetch={false} className={artworkLink}>Back to customer cases for this shop</Link><h1 className="mt-4 text-3xl font-semibold">Authorised customer-case Operators</h1><p className="mt-3 font-medium">{data.shop.name} — Active workspace: {data.access.name}</p><p className="mt-3 text-sm">The workspace owner retains access. A named Operator needs this shop grant to manage customer enquiries, recorded replies and private evidence. Replacement approval needs separate authority for the exact proposal.</p><section className={artworkCard + " mt-5"}><h2 className="mb-4 text-xl font-semibold">Grant shop customer-case access</h2>{!data.people.length && <p className="mb-4 text-sm">Invite an Operator through People and permissions first.</p>}<GrantCaseManager data={data} /></section><section className="mt-7" aria-labelledby="case-grant-history-heading"><h2 id="case-grant-history-heading" className="text-2xl font-semibold">Grant history</h2>{data.grants.length ? <ul className="mt-4 space-y-4">{data.grants.map((grant) => <li key={grant.id} className={artworkCard}><h3 className="text-lg font-semibold">{grant.userName}</h3><p className="mt-2 text-sm">{grant.revokedAt ? "Revoked" : grant.active ? "Active" : "Expired or current membership unavailable"}</p><p className="mt-3 text-sm">Expires <ArtworkTime value={grant.expiresAt} /></p><p className="mt-2 text-sm">Granted by {grant.grantedByName}, <ArtworkTime value={grant.createdAt} /></p><p className="mt-3 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{grant.reason}</p>{grant.revokedAt ? <p className="mt-3 text-sm">Revoked <ArtworkTime value={grant.revokedAt} /></p> : <div className="mt-4"><RevokeCaseManager data={data} grantId={grant.id} /></div>}</li>)}</ul> : <p className={artworkCard + " mt-4"}>No Operator has a customer-case grant for this shop.</p>}</section></main>;
}
export default function CustomerCaseAccessPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Checking customer-case grants...</p>}><Access {...props} /></Suspense>; }
