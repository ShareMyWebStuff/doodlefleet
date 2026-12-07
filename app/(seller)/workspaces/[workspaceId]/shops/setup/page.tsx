import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShopSetupForm } from "@/components/seller/shop-setup-form";
import { getDatabase } from "@/lib/db";
import { getWorkspaceAccess, WorkspaceAccessError } from "@/lib/workspaces/access";
import { workspaceHomeHref } from "@/lib/workspaces/home-links";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { createShopRepository } from "@/lib/workspaces/shops";

export const metadata = { title: "Set up my shop | DoodleFleet", robots: { index: false, follow: false } };

async function ShopSetup({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId } = await params;
  const database = getDatabase();
  const data = await (async () => {
    try {
      const access = await getWorkspaceAccess(database, user, workspaceId);
      const shops = await createShopRepository(database).list(user, workspaceId);
      return { access, shops };
    } catch (error) {
      if (error instanceof WorkspaceAccessError) notFound();
      throw error;
    }
  })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
    <Link href={workspaceHomeHref(workspaceId, data.access.ownerId, user.id)} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">Return to Home</Link>
    <h1 className="mt-4 text-3xl font-semibold">Set up my shop</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p>
    <section className="mt-6 rounded-xl border bg-card p-6" aria-labelledby="shop-name-heading"><h2 id="shop-name-heading" className="text-xl font-semibold">Start with a local name</h2>
      <p className="mt-3 text-muted-foreground">This prepares a local shop in DoodleFleet. Opening a new Etsy storefront is a separate step on Etsy.</p>
      <p className="mt-3 text-sm text-muted-foreground">Already have an Etsy shop? <Link href={`/workspaces/${workspaceId}/shops/connect`} prefetch={false} className="text-primary underline underline-offset-4">Connect it and let Etsy supply the name.</Link></p>
      <ShopSetupForm workspaceId={workspaceId} />
    </section>
    {data.shops.length > 0 && <section className="mt-6 rounded-xl border bg-card p-6"><h2 className="text-xl font-semibold">Saved local shops</h2><ul className="mt-4 space-y-3">{data.shops.map((shop) => <li key={shop.id} className="[overflow-wrap:anywhere]"><Link href={`/workspaces/${workspaceId}/shops/${shop.id}/setup`} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">{shop.name} — open shop setup</Link></li>)}</ul><Link href={`/workspaces/${workspaceId}/shops`} prefetch={false} className="mt-4 inline-flex min-h-11 items-center text-primary underline underline-offset-4">View all shops</Link></section>}
  </main>;
}

export default function ShopSetupPage(props: { params: Promise<{ workspaceId: string }> }) {
  return <Suspense fallback={<p role="status" className="p-6">Loading shop setup…</p>}><ShopSetup {...props} /></Suspense>;
}
