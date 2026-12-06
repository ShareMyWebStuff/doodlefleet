import { Suspense } from "react";
import Link from "next/link";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { SupplierOptionForm } from "@/components/suppliers/option-form";
import { getSupplierService } from "@/lib/suppliers/runtime";
import { supplierPageData } from "@/lib/suppliers/pages";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Add supplier option | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function NewOption({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const data = await supplierPageData(() => getSupplierService().listOptions(user, workspaceId));
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/suppliers`} prefetch={false} className={artworkLink}>Back to Suppliers and samples</Link><h1 className="mt-4 text-3xl font-semibold">Add supplier option</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><div className={artworkCard + " mt-6"}><SupplierOptionForm key={workspaceId} workspaceId={workspaceId} /></div></main>;
}
export default function NewSupplierOptionPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Opening supplier form…</p>}><NewOption {...props} /></Suspense>; }
