import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDatabase } from "@/lib/db";
import { getWorkspaceAccess, listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { createDraftRepository } from "@/lib/workspaces/drafts";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { WorkspaceDraftForm } from "@/components/seller/workspace-draft-form";

export const metadata = { title: "Workspace drafts | PeppyPress", robots: { index: false, follow: false } };

async function WorkspaceDrafts({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId } = await params;
  const database = getDatabase();
  const data = await (async () => {
    try {
      const access = await getWorkspaceAccess(database, user, workspaceId);
      const drafts = await createDraftRepository(database).list(user, workspaceId);
      return { access, drafts };
    } catch (error) {
      if (error instanceof WorkspaceAccessError) notFound();
      throw error;
    }
  })();
  const workspaces = await listAccessibleWorkspaces(database, user);
  const { access, drafts } = data;
  const canEdit = access.role !== "reviewer";
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:px-8">
      <p className="text-sm font-medium text-primary">Workspace drafts · {access.role}</p>
      <h1 className="mt-3 text-3xl font-semibold [overflow-wrap:anywhere]">{access.name}</h1>
      <p className="mt-3 text-muted-foreground">{canEdit ? "You can view, create and edit draft listings." : "You can view draft listings."}</p>
      <WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} />
      <div className="flex flex-wrap gap-4">
        {canEdit && <Link href={`/workspaces/${workspaceId}/work`} prefetch={false} className="font-medium text-primary underline underline-offset-4">Work → My work</Link>}
        <Link href={`/workspaces/${workspaceId}/approvals`} prefetch={false} className="font-medium text-primary underline underline-offset-4">Work → Approvals</Link>
        {access.role === "owner" && <Link href={`/settings/people?workspace=${workspaceId}`} className="font-medium text-primary underline underline-offset-4">People and permissions</Link>}
      </div>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <section aria-labelledby="drafts-heading" className="min-w-0 rounded-xl border bg-card p-6">
          <h2 id="drafts-heading" className="text-xl font-semibold">Draft listings</h2>
          <p className="mt-2 text-sm text-muted-foreground">Up to 100 recent drafts. Refresh to see the latest changes.</p>
          {drafts.length ? <ul className="mt-4 divide-y">{drafts.map((draft) => <li key={draft.id} className="py-5">
            <Link href={`/workspaces/${workspaceId}/listings/${draft.id}`} prefetch={false} className="font-medium text-primary underline underline-offset-4 [overflow-wrap:anywhere]">Open draft: {draft.title}</Link>
            {canEdit && <p className="mt-3"><Link href={`/workspaces/${workspaceId}/listings/${draft.id}#draft-approvals`} prefetch={false} className="font-medium text-primary underline underline-offset-4">Request approval</Link></p>}
            {canEdit ? <WorkspaceDraftForm workspaceId={workspaceId} workspaceName={access.name} draft={draft} /> : <p className="font-medium [overflow-wrap:anywhere]">{draft.title}</p>}
          </li>)}</ul> : <p className="mt-4 text-muted-foreground">No drafts yet.</p>}
        </section>
        {canEdit && <section className="min-w-0 rounded-xl border bg-card p-6" aria-labelledby="create-heading">
          <h2 id="create-heading" className="text-xl font-semibold">Create a draft</h2>
          <WorkspaceDraftForm workspaceId={workspaceId} workspaceName={access.name} />
        </section>}
      </div>
    </main>
  );
}

export default function WorkspacePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  return <Suspense fallback={<p role="status" className="p-6">Loading workspace…</p>}><WorkspaceDrafts params={params} /></Suspense>;
}
