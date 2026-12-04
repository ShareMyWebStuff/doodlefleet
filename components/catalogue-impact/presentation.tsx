import Link from "next/link";
import { artworkCard, artworkLink } from "@/components/artwork/presentation";
import { CreateImpactForm, ReviewImpact } from "@/components/catalogue-impact/forms";
import type { createCatalogueImpactService } from "@/lib/catalogue-impact/service";
import type { CatalogueImpactDetail, ImpactSource } from "@/lib/catalogue-impact/policy";

function Source({ source, label }: { source: ImpactSource; label: string }) { return <section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">{label}</h2><p className="mt-3 font-semibold [overflow-wrap:anywhere]">{source.title}</p><p className="mt-2 text-sm">{source.kind.replaceAll("_", " ")} / {source.state}</p><p className="mt-2 break-all font-mono text-xs">{source.id}</p><Link href={source.href} prefetch={false} className={artworkLink + " mt-3 inline-block"}>Inspect this exact source</Link></section>; }
export function ImpactCreationView({ data, operation, replacementId }: { data: Awaited<ReturnType<ReturnType<typeof createCatalogueImpactService>["options"]>>; operation?: string; replacementId?: string }) {
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={data.source.href} prefetch={false} className={artworkLink}>Back to the source record</Link><h1 className="mt-4 text-3xl font-semibold">Preview catalogue impact</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><Source source={data.source} label="Source being changed" /><section className={artworkCard + " mt-5"}><h2 className="text-xl font-semibold">Choose the intended change</h2><CreateImpactForm workspaceId={data.access.id} source={data.source} operations={data.operations} replacements={data.replacements} operation={operation} replacementId={replacementId} /></section></main>;
}
export function ImpactDetailView({ data }: { data: CatalogueImpactDetail }) {
  const { preview } = data;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"><Link href={preview.source.href} prefetch={false} className={artworkLink}>Back to the source record</Link><h1 className="mt-4 text-3xl font-semibold">Catalogue change impact</h1><p className="mt-3 font-medium">Active workspace: {data.access.name}</p><p className="mt-2 font-semibold">Action: {preview.operation}</p><Source source={preview.source} label="Exact source reviewed" />{preview.replacement && <Source source={preview.replacement} label="Exact replacement" />}<ReviewImpact key={`${preview.id}:${preview.status}`} initial={data} /></main>;
}
