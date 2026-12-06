import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MockupEditor } from "@/components/mockups/editor";
import { artworkLink } from "@/components/artwork/presentation";
import { getMockupService } from "@/lib/mockups/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
export const metadata = { title: "Room mockup template | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; templateId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Template({ params, searchParams }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, templateId } = await params;
  const data = await (async () => { try { return await getMockupService().get(user, workspaceId, templateId); } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const query = await searchParams; if (Array.isArray(query.version)) notFound();
  const selected = query.version ? data.versions.find((version) => version.id === query.version || String(version.number) === query.version) : null;
  if (query.version && !selected) notFound();
  const initialVersion = selected ? String(selected.number) : undefined;
  const key = `${data.template.id}:${data.template.revision}:${data.template.archivedAt ?? "active"}:${data.currentTest?.id ?? ""}:${data.currentTest?.status ?? ""}:${data.versions.length}:${initialVersion ?? "draft"}`;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={`/workspaces/${workspaceId}/mockup-templates`} prefetch={false} className={artworkLink}>Back to Mockup templates</Link><p className="mt-4 text-sm font-medium text-primary">Studio · Mockup templates</p><h1 className="mt-2 text-3xl font-semibold [overflow-wrap:anywhere]">{data.template.name}</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p><MockupEditor key={key} workspaceId={workspaceId} initial={data} initialVersion={initialVersion} /></main>;
}
export default function TemplatePage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading private template…</p>}><Template {...props} /></Suspense>; }
