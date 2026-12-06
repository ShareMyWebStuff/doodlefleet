import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { PersonalisationEditor } from "@/components/personalisation/editor";
import { PersonalisationTerms } from "@/components/personalisation/shared";
import { getPersonalisationService } from "@/lib/personalisation/runtime";
import { WorkspaceAccessError } from "@/lib/workspaces/access";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";

export const metadata = { title: "Configure personalisation | DoodleFleet", robots: { index: false, follow: false } };
type Props = { params: Promise<{ workspaceId: string; templateId: string }> };
async function Template({ params }: Props) {
  const { user } = await requireWorkspacePageSession(); const { workspaceId, templateId } = await params;
  const { data, options } = await (async () => { try { const service = getPersonalisationService(); const data = await service.get(user, workspaceId, templateId); const options = data.permissions.canEdit ? await service.options(user, workspaceId, { listingId: data.template.listing.id }) : null; return { data, options }; } catch (error) { if (error instanceof WorkspaceAccessError && [400, 403, 404].includes(error.status)) notFound(); throw error; } })();
  const proof = data.current.preview;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={options ? `/workspaces/${workspaceId}/personalisation-templates` : `/workspaces/${workspaceId}/approvals`} prefetch={false} className={artworkLink}>{options ? "Back to personalisation templates" : "Back to Approvals"}</Link><p className="mt-4 text-sm font-medium text-primary">Studio · Personalisation template</p><h1 className="mt-2 text-3xl font-semibold [overflow-wrap:anywhere]">{data.template.listing.title}</h1><p className="mt-3 font-medium [overflow-wrap:anywhere]">Active workspace: {data.access.name}</p>{options ? <PersonalisationEditor key={`${templateId}:${data.current.number}:${proof?.id ?? ""}:${proof?.status ?? ""}:${data.current.request?.status ?? ""}:${data.versions.length}`} workspaceId={workspaceId} initial={data} options={options} /> : <section className={artworkCard + " mt-6"}><h2 className="text-xl font-semibold">Submitted design revision {data.current.number}</h2><PersonalisationTerms field={data.current.field} policy={data.current.policy} />{proof?.valid && proof.width && proof.height && <Image unoptimized src={`/api/workspaces/${workspaceId}/personalisation-templates/${templateId}/revisions/${data.current.number}/preview-file`} width={proof.width} height={proof.height} alt="Exact submitted personalisation preview" className="mt-5 max-h-[42rem] w-full rounded-lg border object-contain" />}{data.current.request && <Link href={`/workspaces/${workspaceId}/approvals/${data.current.request.id}`} prefetch={false} className={artworkLink + " mt-4 inline-block"}>Open the named design and policy approval</Link>}</section>}</main>;
}
export default function TemplatePage(props: Props) { return <Suspense fallback={<p role="status" className="p-6">Loading the saved personalisation design…</p>}><Template {...props} /></Suspense>; }
