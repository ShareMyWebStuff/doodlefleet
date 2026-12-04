import Link from "next/link";
import { artworkLink } from "@/components/artwork/presentation";
import type { CatalogueImpactPreview } from "@/lib/catalogue-impact/policy";

const labels: Record<string, string> = { regenerate: "Generate a new version for review", remap: "Choose and verify a new supplier mapping", retain: "Retain this historical reference", select_replacement: "Select a replacement before new work", blocked: "Deletion blocked by retained references" };
export function ImpactEvidence({ preview }: { preview: CatalogueImpactPreview }) {
  return <section className="mt-6 min-w-0 rounded-xl border p-5 sm:p-6" aria-labelledby="impact-evidence-heading"><h2 id="impact-evidence-heading" className="text-xl font-semibold">Affected records</h2><p className="mt-3 text-sm">{preview.references.length} recorded dependencies. Confirmation rechecks the set before changing anything.</p>
    {preview.reason && <p className="mt-3 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">Change note: {preview.reason}</p>}
    {preview.blockers.length > 0 && <div role="status" className="mt-4 rounded-lg border p-4"><h3 className="font-semibold">Before this change can proceed</h3><ul className="mt-3 list-disc space-y-2 pl-5 text-sm">{preview.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul></div>}
    {preview.notices.length > 0 && <ul className="mt-4 list-disc space-y-2 pl-5 text-sm">{preview.notices.map((notice) => <li key={notice}>{notice}</li>)}</ul>}
    {preview.references.length ? <ul className="mt-5 space-y-4">{preview.references.map((reference) => <li key={`${reference.kind}:${reference.id}:${reference.action}`} className="min-w-0 rounded-lg border p-4"><p className="text-xs font-semibold uppercase">{reference.kind.replaceAll("_", " ")}</p><Link href={reference.href} prefetch={false} className={artworkLink + " mt-2 inline-block [overflow-wrap:anywhere]"}>{reference.title}</Link><p className="mt-3 text-sm [overflow-wrap:anywhere]">{reference.reason}</p><p className="mt-2 text-sm font-semibold">{labels[reference.action]}</p></li>)}</ul> : <p className="mt-4 text-sm">No dependent records found for this exact source.</p>}
  </section>;
}
