import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { WorkspaceDraftForm } from "@/components/seller/workspace-draft-form";
import { ApprovalDraftPanel } from "@/components/seller/approval-draft-panel";
import { getDatabase } from "@/lib/db";
import { getWorkspaceAccess, WorkspaceAccessError } from "@/lib/workspaces/access";
import { createDraftRepository } from "@/lib/workspaces/drafts";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { safeWorkReturnTo } from "@/lib/workspaces/work-links";
import { workspaceHomeHref } from "@/lib/workspaces/home-links";

export const metadata = { title: "Draft listing | PeppyPress", robots: { index: false, follow: false } };

type DraftPageProps = {
  params: Promise<{ workspaceId: string; listingId: string }>;
  searchParams: Promise<{ returnTo?: string | string[] }>;
};

async function DraftListing({ params, searchParams }: DraftPageProps) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId, listingId } = await params;
  const database = getDatabase();
  const data = await (async () => {
    try {
      const access = await getWorkspaceAccess(database, user, workspaceId);
      const draft = await createDraftRepository(database).get(user, workspaceId, listingId);
      return { access, draft };
    } catch (error) {
      if (error instanceof WorkspaceAccessError) notFound();
      throw error;
    }
  })();
  const { access, draft } = data;
  const canEdit = access.role !== "reviewer";
  const homeHref = workspaceHomeHref(workspaceId, access.ownerId, user.id);
  const returnTo = safeWorkReturnTo((await searchParams).returnTo, workspaceId);
  const returningToTask = returnTo.split("?")[0] !== `/workspaces/${workspaceId}/work`;

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
      <p className="text-sm font-medium text-primary [overflow-wrap:anywhere]">{access.name} · Draft listing</p>
      <h1 className="mt-3 text-3xl font-semibold [overflow-wrap:anywhere]">{draft.title}</h1>
      <div className="mt-5 flex flex-wrap gap-4">
        <Link prefetch={false} href={homeHref} className="font-medium text-primary underline underline-offset-4">Return to Home</Link>
        {canEdit && <Link prefetch={false} href={returnTo} className="font-medium text-primary underline underline-offset-4">{returningToTask ? "Return to task" : "Work → My work"}</Link>}
        {canEdit && <Link prefetch={false} href={`/workspaces/${workspaceId}/media-packs?listingId=${encodeURIComponent(listingId)}`} className="font-medium text-primary underline underline-offset-4">Prepare listing media pack</Link>}
        {canEdit && <Link prefetch={false} href={`/workspaces/${workspaceId}/personalisation-templates?listingId=${encodeURIComponent(listingId)}`} className="font-medium text-primary underline underline-offset-4">Configure personalisation and proof policy</Link>}
        <Link prefetch={false} href={`/workspaces/${workspaceId}/approvals`} className="font-medium text-primary underline underline-offset-4">Work → Approvals</Link>
        <Link prefetch={false} href={`${homeHref}#your-listings`} className="font-medium text-primary underline underline-offset-4">All workspace drafts</Link>
      </div>
      <section className="mt-6 rounded-xl border bg-card p-6" aria-labelledby="draft-heading">
        <h2 id="draft-heading" className="text-xl font-semibold">{canEdit ? "Edit this draft" : "Draft details"}</h2>
        {canEdit ? <WorkspaceDraftForm workspaceId={workspaceId} workspaceName={access.name} draft={draft} />
          : <p className="mt-3 text-muted-foreground">Your Reviewer access allows you to view this draft.</p>}
      </section>
      <div id="draft-approvals" tabIndex={-1} className="mt-6 scroll-mt-6"><ApprovalDraftPanel workspaceId={workspaceId} listingId={listingId} /></div>
    </main>
  );
}

export default function DraftListingPage(props: DraftPageProps) {
  return <Suspense fallback={<p role="status" className="p-6">Loading draft…</p>}><DraftListing {...props} /></Suspense>;
}
