import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { getDatabase } from "@/lib/db";
import { getStorefrontPilotService } from "@/lib/storefront-pilot/runtime";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Owned storefront pilots | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }> };
async function Content({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params;
  const records = await (async () => { try { return await getStorefrontPilotService().list(user, workspaceId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user), workspace = workspaces.find(row => row.id === workspaceId); if (!workspace) notFound();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6"><h1 className="text-3xl font-semibold">Owned storefront pilots</h1><p className="mt-3 font-medium">Active workspace: {workspace.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Agree one shop and product range, check the real buyer route and record merchant handover. Fixture and development-store rehearsals leave live launch checks visible.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="storefront-pilots" /><ul className="grid gap-4 sm:grid-cols-2">{records.map(shop => <li key={shop.shopId} className="rounded-xl border bg-card p-5"><h2 className="text-xl font-semibold">{shop.shopName}</h2><p className="mt-3 text-sm">{shop.pilotId ? `Responsible: ${shop.responsibleName} · agreed version ${shop.agreedRevision ?? "not yet agreed"}` : "No pilot scope agreed"}</p><Link href={shop.href} className="mt-3 inline-flex min-h-11 items-center rounded-lg border px-3 py-2">Open storefront pilot<span className="sr-only"> for {shop.shopName}</span></Link></li>)}</ul>{!records.length && <p className="rounded-xl border p-5">No assigned storefront pilots. The merchant owner can start one from a saved shop.</p>}</main>;
}
export default function Page(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading storefront pilots...</p>}><Content {...props} /></Suspense>; }
