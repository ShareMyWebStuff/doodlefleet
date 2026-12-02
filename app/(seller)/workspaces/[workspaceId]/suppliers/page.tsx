import { Suspense } from "react";
import Link from "next/link";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { getSupplierService } from "@/lib/suppliers/runtime";
import { supplierPageData } from "@/lib/suppliers/pages";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Suppliers and samples | PeppyPress", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Suppliers({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const data = await supplierPageData(() => getSupplierService().listOptions(user, workspaceId)); const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><h1 className="text-3xl font-semibold">Suppliers and samples</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Record supplier capabilities, approve sample spend, inspect the sample and map an exact physical SKU for each destination.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="suppliers" /><div className="mb-6 flex flex-wrap gap-5"><Link href={`/workspaces/${workspaceId}/suppliers/new`} prefetch={false} className={artworkLink}>Add supplier option</Link><Link href={`/workspaces/${workspaceId}/products`} prefetch={false} className={artworkLink}>Open Products and SKU mappings</Link><Link href={`/workspaces/${workspaceId}/approvals`} prefetch={false} className={artworkLink}>Work → Approvals</Link></div><h2 className="text-2xl font-semibold">Recorded options</h2><p className="mt-2 text-sm text-muted-foreground">{data.total} supplier {data.total === 1 ? "option" : "options"} in this workspace</p>{!data.records.length ? <p className={artworkCard + " mt-4"}>No supplier options yet. Add PrintShrimp&apos;s recorded terms or clearly labelled fixture data to start a local sample journey.</p> : <ul className="mt-5 grid min-w-0 gap-5 sm:grid-cols-2">{data.records.map((option) => <li key={option.id} className={artworkCard + " min-w-0"}><h3 className="text-xl font-semibold"><Link href={`/workspaces/${workspaceId}/suppliers/options/${option.id}`} prefetch={false} className={artworkLink + " text-xl"}>{option.name}</Link></h3><p className="mt-3 text-sm [overflow-wrap:anywhere]">{option.supplier.name} · {option.reference}</p><p className="mt-2 text-sm">{option.variant.size} · {option.variant.frame || "Unframed"} · {option.variant.finish || "Finish not specified"}</p><p className="mt-2 text-sm">{option.markets.join(", ")} · {option.withdrawnAt ? "Withdrawn" : "Available for assessment"}</p><p className="mt-3 text-xs text-muted-foreground">{option.provenance.kind === "manual" ? "Operator-entered" : "Recorded supplier verification"} · <ArtworkTime value={option.createdAt} /></p></li>)}</ul>}</main>;
}
export default function SupplierListPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading suppliers and samples…</p>}><Suppliers {...props} /></Suspense>; }
