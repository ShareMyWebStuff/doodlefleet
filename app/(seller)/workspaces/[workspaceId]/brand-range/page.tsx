import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BriefActionForm } from "@/components/briefs/forms";
import { BRIEF_STATUS_LABELS } from "@/components/briefs/labels";
import { BriefTime, briefLink } from "@/components/briefs/document";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { getBriefService } from "@/lib/workspaces/brief-runtime";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Brand and range | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Briefs({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession();
  const { workspaceId } = await params;
  const query = await searchParams;
  const requested = Number(query.page ?? 1);
  const page = Number.isSafeInteger(requested) && requested > 0 && requested <= 1_000_000 ? requested : 1;
  const data = await (async () => {
    try { return { result: await getBriefService().list(user, workspaceId, { page }), workspaces: await listAccessibleWorkspaces(getDatabase(), user) }; }
    catch (error) { if (error instanceof WorkspaceAccessError) notFound(); throw error; }
  })();
  const { result, workspaces } = data;
  const path = "/workspaces/" + workspaceId + "/brand-range";
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <p className="text-sm font-medium text-primary">Work</p><h1 className="mt-2 text-3xl font-semibold">Brand and range</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {result.access.name}</p>
    <p className="mt-3 max-w-prose text-muted-foreground">Agree the audience, opening range and creative direction. Brief acceptance keeps outstanding assets, rights and decisions visible.</p>
    <WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="brand-range" />
    <section className="mb-5 rounded-xl border bg-card p-5 sm:p-6" aria-labelledby="brand-guide-heading"><h2 id="brand-guide-heading" className="text-xl font-semibold">Merchant brand guide</h2><p className="mt-3 max-w-prose text-sm text-muted-foreground">Keep approved logo versions, colours, voice and permitted uses together. Review a dated revision before making it current, and choose which older drafts need another look.</p><Link href={path + "/guide"} prefetch={false} className={briefLink + " mt-3"}>Open brand guide</Link></section>
    <section className="rounded-xl border bg-card p-5 sm:p-6"><h2 className="text-xl font-semibold">{result.total} {result.total === 1 ? "brief" : "briefs"}</h2>
      {result.records.length ? <ul className="mt-3 divide-y">{result.records.map((brief) => <li key={brief.id} className="grid gap-3 py-4 sm:grid-cols-3"><div><Link href={path + "/" + brief.id} prefetch={false} className={briefLink}>{brief.title}</Link><p className="text-xs text-muted-foreground">Updated <BriefTime value={brief.updatedAt} /></p></div><p className="text-sm">{BRIEF_STATUS_LABELS[brief.status] ?? brief.status}<span className="mt-2 block text-muted-foreground">Accepted version: {brief.currentAcceptedVersion ?? "None yet"}</span></p><p className="text-sm">{brief.openIssueCount} open work {brief.openIssueCount === 1 ? "item" : "items"}</p></li>)}</ul>
        : <p className="mt-4 text-muted-foreground">{result.access.role === "reviewer" ? "No briefs are assigned to you in this workspace." : "No briefs yet. Start one and save your ideas as you work."}</p>}
      <nav aria-label="Brief pages" className="mt-4 flex flex-wrap gap-5">{result.page > 1 && <Link href={path + "?page=" + (result.page - 1)} className={briefLink}>Previous page</Link>}{result.page * result.pageSize < result.total && <Link href={path + "?page=" + (result.page + 1)} className={briefLink}>Next page</Link>}</nav>
    </section>
    {result.access.role !== "reviewer" && <section className="mt-5 max-w-2xl rounded-xl border bg-card p-5 sm:p-6"><h2 className="text-xl font-semibold">Start a brief</h2><BriefActionForm workspaceId={workspaceId} action="create" label="Start brief" fields={[{ name: "title", label: "Brief name", required: true, maxLength: 200 }]} /></section>}
  </main>;
}
export default function BriefsPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading Brand and range…</p>}><Briefs {...props} /></Suspense>; }
