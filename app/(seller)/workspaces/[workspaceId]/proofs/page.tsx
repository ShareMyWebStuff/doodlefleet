import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { JobsRefresh } from "@/components/render-jobs/progress";
import { getDatabase } from "@/lib/db";
import { getBuyerProofService } from "@/lib/buyer-proofs/runtime";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Proof queue | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Proofs({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const { data, workspaces } = await (async () => { try { return { data: await getBuyerProofService().list(user, workspaceId), workspaces: await listAccessibleWorkspaces(getDatabase(), user) }; } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><h1 className="text-3xl font-semibold">Proof queue</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><p className="mt-3 text-sm">Prepare an exact production file, share its preview and retain the buyer&apos;s decision before release.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="proofs" /><Link href={`/workspaces/${workspaceId}/orders`} prefetch={false} className={artworkLink}>All orders</Link><JobsRefresh enabled={data.records.some((row) => ["queued", "running", "rendering"].includes(row.status))} /><section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">{data.total} order line{data.total === 1 ? "" : "s"}</h2>{data.records.length ? <ul className="mt-4 divide-y">{data.records.map((row) => <li key={row.lineId} className="grid min-w-0 gap-4 py-5 sm:grid-cols-3"><div className="min-w-0"><Link href={`/workspaces/${workspaceId}/proofs/${row.lineId}`} prefetch={false} className={artworkLink + " [overflow-wrap:anywhere]"}>{row.sku ?? "Unmatched SKU"}</Link><p className="mt-2 text-sm [overflow-wrap:anywhere]">{row.shopName} - Receipt {row.receiptId}</p><Link href={`/workspaces/${workspaceId}/orders/${row.orderId}#line-${row.lineId}`} prefetch={false} className={artworkLink + " mt-2"}>Order line</Link></div><div className="text-sm"><p className="font-semibold capitalize">{row.status.replaceAll("_", " ")}</p><p className="mt-2">{row.currentVersion ? `Proof version ${row.currentVersion}` : "No proof generated"}</p><p className="mt-2">Quantity {row.quantity}</p></div><p className="text-sm">{row.nextAction}</p></li>)}</ul> : <p className="mt-4 text-sm">No personalised order line needs a proof yet. Import an order and confirm its purchase-time design and buyer wording.</p>}</section></main>;
}
export default function ProofsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening Proof queue...</p>}><Proofs {...props} /></Suspense>; }
