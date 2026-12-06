import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspacePicker } from "@/components/seller/workspace-picker";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { OpenPersonalisationTemplate } from "@/components/personalisation/create";
import { getPersonalisationService } from "@/lib/personalisation/runtime";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Personalisation templates | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Templates({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId } = await params; const query = await searchParams; if (Array.isArray(query.listingId) || Array.isArray(query.printApprovalId)) notFound(); const listingId = query.listingId; const printApprovalId = query.printApprovalId;
  const { data, options, workspaces } = await (async () => { try { const service = getPersonalisationService(); const data = await service.list(user, workspaceId); const options = await service.options(user, workspaceId, { listingId }); const workspaces = await listAccessibleWorkspaces(getDatabase(), user); return { data, options, workspaces }; } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><p className="text-sm font-medium text-primary">Studio</p><h1 className="mt-2 text-3xl font-semibold">Personalisation templates</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><p className="mt-3 max-w-prose text-muted-foreground">Configure buyer text on an approved print and agree the design and proof policy for the listing that uses it.</p><WorkspacePicker workspaces={workspaces} activeId={workspaceId} userId={user.id} platformRole={user.role} destination="personalisation-templates" />
    <section aria-labelledby="saved-personalisation-heading"><h2 id="saved-personalisation-heading" className="text-2xl font-semibold">Saved templates</h2><ul className="mt-4 grid gap-5 sm:grid-cols-2">{data.records.map((template) => <li key={template.id} className={artworkCard + " min-w-0"}><h3 className="text-xl font-semibold [overflow-wrap:anywhere]"><Link href={`/workspaces/${workspaceId}/personalisation-templates/${template.id}`} prefetch={false} className={artworkLink}>{template.listing.title}</Link></h3><p className="mt-3 text-sm">Draft revision {template.currentRevision}</p><p className="mt-3 text-xs text-muted-foreground">Edited <ArtworkTime value={template.updatedAt} /></p></li>)}</ul>{!data.records.length && <p className={artworkCard + " mt-4"}>No personalisation templates yet. Choose a listing and an approved print below.</p>}</section>
    <OpenPersonalisationTemplate key={`${workspaceId}:${listingId ?? ""}:${printApprovalId ?? ""}`} workspaceId={workspaceId} options={options} initialListingId={listingId} initialPrintApprovalId={printApprovalId} />
  </main>;
}
export default function TemplatesPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading personalisation templates…</p>}><Templates {...props} /></Suspense>; }
