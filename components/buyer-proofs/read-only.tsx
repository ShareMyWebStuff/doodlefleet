/* eslint-disable @next/next/no-img-element -- Private previews require a fresh cookie-authorised request. */
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { ServiceDeskReturn } from "@/components/assigned-client-work/return-link";
import type { BuyerProofDetail } from "@/lib/buyer-proofs/policy";

export function ReadOnlyBuyerProof({ data, returnTo }: { data: BuyerProofDetail; returnTo?: unknown }) {
  const files = `/api/workspaces/${data.access.id}/proofs/${data.lineId}/versions`;
  return <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
    <ServiceDeskReturn workspaceId={data.access.id} merchantName={data.access.name} returnTo={returnTo} />
    <h1 className="mt-4 text-3xl font-semibold">Proof preview: {data.sku ?? "SKU not mapped"}</h1>
    <p className="mt-3 font-medium">Merchant workspace: {data.access.name}</p>
    <section className={artworkCard + " mt-5"} aria-labelledby="proof-view-scope"><h2 id="proof-view-scope" className="text-xl font-semibold">Preview access only</h2><p role="status" className="mt-3 text-sm">{data.nextAction}</p><p className="mt-3 text-sm">You can inspect this proof&apos;s previews. The buyer makes their own decision through the permitted private proof link.</p>{data.viewGrant && <p className="mt-3 text-sm">This exact order-line grant expires <ArtworkTime value={data.viewGrant.expiresAt} />. Current workspace membership and this grant are checked again whenever a preview is opened.</p>}<p className="mt-3 font-semibold capitalize">{data.status.replaceAll("_", " ")}</p></section>
    <section className="mt-6" aria-labelledby="proof-previews"><h2 id="proof-previews" className="text-2xl font-semibold">Retained preview versions</h2><ol className="mt-4 space-y-5">{data.versions.map((version) => <li key={version.id} className={artworkCard}><h3 className="text-xl font-semibold">Version {version.number}{version.current ? " - current" : " - retained history"}</h3><p className="mt-2 text-sm capitalize">{version.status.replaceAll("_", " ")}</p><p className="mt-2 text-sm">Generated <ArtworkTime value={version.createdAt} /></p>{version.preview.status === "completed" ? <a href={`${files}/${version.id}/preview`} target="_blank" rel="noopener noreferrer" className="mt-4 block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4"><img src={`${files}/${version.id}/preview`} alt={`Private proof preview version ${version.number} for ${data.sku ?? "this permitted print"}`} className="mx-auto max-h-[65vh] max-w-full object-contain" /><span className={artworkLink + " mt-3"}>Inspect complete preview (new tab)</span></a> : <p role="status" className="mt-4 text-sm">Preview {version.preview.status.replaceAll("_", " ")}. Ask the merchant to resolve any preparation issue.</p>}</li>)}</ol></section>
  </main>;
}
