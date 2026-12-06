import { BrandGuideWorkContext } from "@/components/brand-guides/context";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintEditor } from "@/components/prints/editor";
import { artworkLink } from "@/components/artwork/presentation";
import { getPrintService } from "@/lib/prints/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Prepare print file | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; artworkId: string; planId: string }> };
async function Print({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, artworkId, planId } = await params;
  const data = await (async () => { try { return await getPrintService().get(user, workspaceId, planId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  if (data.preparation.artwork.id !== artworkId) notFound();
  const revisionKey = JSON.stringify([data.current.number, data.current.preview?.status, data.current.full?.status, data.current.review?.id, data.current.approval?.id, data.brandGuide?.adopted?.id]);
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/artwork/${artworkId}`} prefetch={false} className={artworkLink}>Back to artwork and masters</Link><p className="mt-4 text-sm font-medium text-primary">Studio · Artwork · Print preparation</p><h1 className="mt-2 text-3xl font-semibold [overflow-wrap:anywhere]">{data.preparation.title}</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><BrandGuideWorkContext actor={user} workspaceId={workspaceId} subjectKind="artwork" subjectId={artworkId} canAdopt /><PrintEditor key={planId + ":" + revisionKey} workspaceId={workspaceId} initial={data} /></main>;
}
export default function PrintPage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading print settings and preflight…</p>}><Print {...props} /></Suspense>; }
