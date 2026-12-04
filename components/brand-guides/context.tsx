import Link from "next/link";
import { AdoptBrandGuide } from "@/components/brand-guides/adopt-form";
import { RecordedBrandGuide } from "@/components/brand-guides/recorded";
export { RecordedBrandGuide } from "@/components/brand-guides/recorded";
import { getBrandGuideService } from "@/lib/brand-guides/runtime";
import type { WorkspaceActor } from "@/lib/workspaces/access";

type SubjectKind = "campaign" | "listing" | "artwork" | "shop";
const linkClass = "inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-4 [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-4";

export async function BrandGuideWorkContext({ actor, workspaceId, subjectKind, subjectId, canAdopt = false }: { actor: WorkspaceActor; workspaceId: string; subjectKind: SubjectKind; subjectId: string; canAdopt?: boolean }) {
  const data = await getBrandGuideService().workContext(actor, workspaceId, { subjectKind, subjectId });
  return <section className="mt-6 min-w-0 rounded-xl border bg-card p-5 sm:p-6" aria-label="Brand guide for this work">
    <h2 className="text-xl font-semibold">Merchant brand guide</h2>
    {data.current ? <p className="mt-3 text-sm">Current guide: <Link href={data.current.href} prefetch={false} className={linkClass}>{data.current.title} - Version {data.current.number} ({data.current.datedOn})</Link></p> : <p className="mt-3 text-sm">No published guide is current. You can continue preparing work.</p>}
    <RecordedBrandGuide guide={data.adopted} />
    <p className="mt-2 text-sm text-muted-foreground">This selection applies to this record. Publishing a new guide does not change its content or earlier approvals.</p>
    {data.adopted && <details className="mt-4"><summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-4">Selected guide palette, voice and uses</summary><dl className="mt-3 space-y-3 text-sm">{[["Palette", data.adopted.palette], ["Voice", data.adopted.voice], ["Writing sample", data.adopted.writingSample], ["Permitted uses", data.adopted.permittedUses]].map(([label, value]) => <div key={label}><dt className="font-semibold">{label}</dt><dd className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{value || "Not recorded"}</dd></div>)}</dl></details>}
    {canAdopt && data.current && data.current.id !== data.adopted?.id && <AdoptBrandGuide key={`${subjectKind}:${subjectId}:${data.current.id}:${data.adopted?.id ?? "none"}`} workspaceId={workspaceId} subjectKind={subjectKind} subjectId={subjectId} guideVersionId={data.current.id} expectedGuideVersionId={data.adopted?.id ?? null} number={data.current.number} />}
  </section>;
}

export async function RecordedBrandGuideUse({ actor, workspaceId, subjectKind, subjectId, subjectVersion }: { actor: WorkspaceActor; workspaceId: string; subjectKind: SubjectKind; subjectId: string; subjectVersion: string }) {
  const data = await getBrandGuideService().workContext(actor, workspaceId, { subjectKind, subjectId, subjectVersion });
  return <RecordedBrandGuide guide={data.recorded} />;
}
