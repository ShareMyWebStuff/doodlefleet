import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { CreateCaseForm } from "@/components/customer-cases/forms";
import { getCustomerCaseService } from "@/lib/customer-cases/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Open a customer case | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<{ shopId?: string; orderId?: string; lineId?: string; parcelId?: string }> };
async function NewCase({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(), { workspaceId } = await params, initial = await searchParams;
  const { options, shopId } = await (async () => { try { const service = getCustomerCaseService(), first = await service.options(user, workspaceId, initial), selected = initial.shopId ?? first.shops[0]?.id; return { shopId: selected, options: selected && selected !== initial.shopId ? await service.options(user, workspaceId, { ...initial, shopId: selected }) : first }; } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const href = `/workspaces/${workspaceId}/customer-cases`;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6"><Link href={href} prefetch={false} className={artworkLink}>Back to Customer cases</Link><h1 className="mt-4 text-3xl font-semibold">Open a customer case</h1><p className="mt-3 font-medium">Active workspace: {options.access.name}</p>{!shopId ? <p className={artworkCard + " mt-5"}>Save a shop before opening a customer case. {options.access.role === "owner" && <Link href={`/workspaces/${workspaceId}/shops/setup`} className={artworkLink}>Set up a shop</Link>}</p> : <><form action={`${href}/new`} className={artworkCard + " mt-5 flex flex-wrap items-end gap-4"}><label className="min-w-0 flex-1 text-sm font-semibold">Selected shop<select name="shopId" defaultValue={shopId} className="mt-2 min-h-11 w-full rounded-lg border bg-background px-3 py-2">{options.shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></label><button type="submit" className="min-h-11 rounded-lg border px-4 py-2 font-semibold">Switch shop</button></form><p className="mt-4 text-sm font-medium">Case for {options.shops.find((shop) => shop.id === shopId)?.name}</p><section className={artworkCard + " mt-4"}><CreateCaseForm key={[shopId, initial.orderId, initial.lineId, initial.parcelId].join(":")} workspaceId={workspaceId} shopId={shopId} options={options} initial={initial} /></section></>}</main>;
}
export default function NewCustomerCasePage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Preparing the customer case...</p>}><NewCase {...props} /></Suspense>; }
