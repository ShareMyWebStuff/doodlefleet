import { Suspense } from "react";

import { CreateListingForm } from "@/components/auth/create-listing-form";
import { requireSellerPage } from "@/lib/auth/session";
import { listOwnedResources } from "@/lib/data/resources";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import Link from "next/link";

export const metadata = { title: "Dashboard | PeppyPress", robots: { index: false, follow: false } };

async function SellerDashboard() {
  const session = await requireSellerPage();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), session.user);
  const personal = workspaces.find((workspace) => workspace.ownerId === session.user.id)!;
  const [listings, shops, orders, connections] = await Promise.all([
    listOwnedResources(session.user, "listings"),
    listOwnedResources(session.user, "shops"),
    listOwnedResources(session.user, "orders"),
    listOwnedResources(session.user, "connections"),
  ]);
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 scroll-mt-6 px-4 py-10 sm:px-6 lg:px-8">
      <p className="mb-3 text-sm font-medium text-primary">Seller dashboard</p>
      <h1 className="text-3xl font-semibold tracking-tight [overflow-wrap:anywhere]">Welcome, {session.user.name}</h1>
      <p className="mt-3 text-muted-foreground [overflow-wrap:anywhere]">Signed in as {session.user.email}.</p>
      <p className="mt-3 font-medium">Active workspace: {personal.name} (personal)</p>
      <WorkspacePicker workspaces={workspaces} activeId={personal.id} userId={session.user.id} />
      <div className="flex flex-wrap gap-4">
        <Link href={`/workspaces/${personal.id}/work`} prefetch={false} className="font-medium text-primary underline underline-offset-4">Work → My work</Link>
        <Link href="/settings/people" className="font-medium text-primary underline underline-offset-4">Settings → People and permissions</Link>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">Your dashboard shows only your own records.</p>
      <p className="mt-1 text-sm text-muted-foreground">Each category includes up to your 100 most recent records.</p>
      <dl className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Listings", listings.length],
          ["Shops", shops.length],
          ["Orders", orders.length],
          ["Shop connections", connections.length],
        ].map(([label, count]) => (
          <div key={label} className="rounded-xl border bg-card p-5 text-card-foreground">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="mt-2 text-3xl font-semibold">{count}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-8 grid items-start gap-6 lg:grid-cols-2">
        <section id="your-listings" tabIndex={-1} className="min-w-0 scroll-mt-6 rounded-xl border bg-card p-6 text-card-foreground" aria-labelledby="listings-heading">
          <h2 id="listings-heading" className="text-xl font-semibold">Your listings</h2>
          {listings.length ? (
            <ul className="mt-5 divide-y">
              {listings.map((listing) => (
                <li key={listing.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <span className="min-w-0 [overflow-wrap:anywhere] font-medium">{listing.title}</span>
                  <span className="rounded-full bg-secondary px-3 py-1 text-sm text-secondary-foreground">{listing.status}</span>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-base text-muted-foreground">No listings yet. Create your first draft to get started.</p>}
          {listings.length === 100 && <p className="mt-3 text-sm text-muted-foreground">Showing your most recent 100 listings.</p>}
        </section>
        <section id="create-draft" tabIndex={-1} className="min-w-0 scroll-mt-6 rounded-xl border bg-card p-6 text-card-foreground" aria-labelledby="create-listing-heading">
          <h2 id="create-listing-heading" className="text-xl font-semibold">Create a draft</h2>
          <p className="mt-2 text-base leading-relaxed text-muted-foreground">Start with a title. Your new listing will be saved as a draft in your account.</p>
          <CreateListingForm />
        </section>
      </div>
    </main>
  );
}

export default function DashboardPage() {
  return <Suspense fallback={<p role="status" className="p-6 text-muted-foreground">Loading your dashboard…</p>}><SellerDashboard /></Suspense>;
}
