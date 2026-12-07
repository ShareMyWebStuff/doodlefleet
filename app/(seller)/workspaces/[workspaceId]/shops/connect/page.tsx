import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConnectShopForm } from "@/components/seller/connect-shop-form";
import { getDatabase } from "@/lib/db";
import { etsyDeploymentSummary, readEtsyConfiguration } from "@/lib/etsy/config";
import { getWorkspaceAccess, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { listSellerShopChoices } from "@/lib/shops/navigation";

export const metadata = { title: "Connect my Etsy shop | DoodleFleet", robots: { index: false, follow: false } };
async function ConnectShop({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { user } = await requireWorkspacePageSession(), { workspaceId } = await params;
  const { access, shops } = await (async () => {
    try { const access = await getWorkspaceAccess(getDatabase(), user, workspaceId); if (access.role !== "owner") throw new WorkspaceAccessError(403, "Only the shop owner can connect Etsy."); return { access, shops: (await listSellerShopChoices(getDatabase(), user)).filter((shop) => shop.workspaceId === workspaceId) }; }
    catch (error) { if (error instanceof WorkspaceAccessError) notFound(); throw error; }
  })();
  const deployment = etsyDeploymentSummary(readEtsyConfiguration(), user.id);
  return <main id="main-content" tabIndex={-1} className="mr-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 lg:px-8"><Link href="/dashboard" prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Return to Home</Link><h1 className="mt-4 text-3xl font-semibold">Connect my Etsy shop</h1><p className="mt-3 font-medium">Active workspace: {access.name}</p><p className="mt-3 text-muted-foreground">Connect your existing Etsy shop to browse its listings. Connecting and importing listings do not change your Etsy shop.</p><section className="mt-6 rounded-xl border bg-card p-6"><h2 className="text-xl font-semibold">Authorise your Etsy shop</h2>{deployment.issue && <p role="status" className="mt-4 rounded-lg border p-4 text-sm">{deployment.issue}</p>}<ConnectShopForm workspaceId={workspaceId} shops={shops} disabled={!deployment.canInitiate} /></section><Link href={`/workspaces/${workspaceId}/shops/setup`} prefetch={false} className="mt-5 inline-flex min-h-11 items-center text-primary underline underline-offset-4">Set up a new local shop instead</Link></main>;
}
export default function ConnectShopPage(props: { params: Promise<{ workspaceId: string }> }) { return <Suspense fallback={<p role="status" className="p-6">Loading Etsy connection…</p>}><ConnectShop {...props} /></Suspense>; }
