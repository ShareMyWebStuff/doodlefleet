import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { getDatabase } from "@/lib/db";
import { getEbayPilotService } from "@/lib/ebay-pilot/runtime";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "eBay pilot | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const data = await (async () => { try { return await getEbayPilotService().list(user, workspaceId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6"><h1 className="text-3xl font-semibold">eBay pilot</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Prepare a restricted range for one shop. Fixture rehearsals, sandbox tests and authorised live evidence remain separate. Other shops stay disabled.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="ebay-pilots" /><ul className="grid gap-4 sm:grid-cols-2">{data.shops.map(shop => <li key={shop.id} className="rounded-xl border bg-card p-5"><h2 className="text-xl font-semibold">{shop.name}</h2><p className="my-3">{shop.enabled ? "Restricted pilot enabled" : "eBay disabled"}</p><Link href={shop.href} className="inline-flex min-h-11 items-center rounded-lg border px-3 py-2">Open pilot checklist<span className="sr-only"> for {shop.name}</span></Link></li>)}</ul>{!data.shops.length && <p className="rounded-xl border p-5">No assigned eBay pilot shops. The workspace owner can prepare a saved shop and name its responsible operator.</p>}</main>;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading eBay pilots...</p>}><Content {...props} /></Suspense>; }
