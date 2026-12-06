import { DigitalPublicationFiles } from "@/components/digital-file-packs/presentation";
import Link from "next/link";
import { RecordedBrandGuide } from "@/components/brand-guides/context";
import { ArtworkTime, artworkCard, artworkLink } from "@/components/artwork/presentation";
import { ListingBuyerPreview } from "@/components/listings/presentation";
import type { WorkspaceAccess } from "@/lib/workspaces/access";
import type { ListingEditorDetail, ListingChannel, ListingCurrency } from "@/lib/listings/policy";
import type { ListingPublicationSignoffRecord, ListingPublicationSnapshot, ListingPublicationValidation } from "@/lib/listing-publication/policy";

export function PublicationIssues({ validation }: { validation: ListingPublicationValidation }) {
  return <div className="mt-6 space-y-5"><section className={artworkCard} aria-labelledby="publication-blockers"><h2 id="publication-blockers" className="text-xl font-semibold">Blocking issues ({validation.blocking.length})</h2>{!validation.blocking.length ? <p className="mt-3">No blocking issues in this saved listing. Advisory suggestions do not prevent sign-off.</p> : <ul className="mt-4 space-y-5">{validation.blocking.map((issue, index) => <li key={`${issue.code}:${issue.field}:${index}`} className="rounded-lg border p-4"><p className="text-xs font-semibold uppercase text-muted-foreground">{issue.origin === "channel" ? "Channel rule" : "DoodleFleet convention"} · {issue.field}</p><p className="mt-2 font-semibold">{issue.message}</p><p className="mt-2 text-sm">{issue.fix}</p><Link href={issue.href} prefetch={false} className={artworkLink + " mt-3"}>Fix {issue.field}</Link>{issue.source.url && <p className="mt-2 text-xs"><a href={issue.source.url} target="_blank" rel="noopener noreferrer" className="underline focus-visible:outline-2">{issue.source.title}</a></p>}</li>)}</ul>}</section><section className={artworkCard} aria-labelledby="publication-advisories"><h2 id="publication-advisories" className="text-xl font-semibold">Advisory suggestions ({validation.advisories.length})</h2><p className="mt-2 text-sm">These suggestions do not block approval.</p><ul className="mt-4 space-y-4">{validation.advisories.map((issue, index) => <li key={`${issue.code}:${index}`}><p className="font-medium">{issue.message}</p><p className="mt-1 text-sm text-muted-foreground">{issue.fix}</p></li>)}</ul></section></div>;
}

export function PublicationTerms({ snapshot }: { snapshot: ListingPublicationSnapshot }) {
  const content = snapshot.settings.content;
  return <section className={artworkCard + " mt-5"} aria-labelledby="publication-terms"><h2 id="publication-terms" className="text-xl font-semibold">Reviewed category, attributes and delivery</h2><dl className="mt-4 grid min-w-0 gap-5 text-sm sm:grid-cols-2">{[
    ["Category", `${content.categoryName || "Not recorded"} · ${content.taxonomyId || "No ID"}`],
    ["Who made it?", content.whoMade || "Not recorded"], ["When made", content.whenMade || "Not recorded"],
    ["Craft supply", content.isSupply === null ? "Not recorded" : content.isSupply ? "Yes" : "No"],
    ["Category-specific values", content.categoryAttributes || "Not recorded"], ["Category check reference", content.categoryAttributesReference || "Not recorded"],
    ["Quantity", content.quantity === null ? "Not recorded" : String(content.quantity)],
    ["Shipping profile reference", content.shippingProfileId || "Not applicable or not recorded"],
    ["Processing profile reference", content.readinessStateId || "Not applicable or not recorded"],
    ["Return policy reference", content.returnPolicyId || "Not applicable or not recorded"],
    ["Return-policy exemption evidence", content.returnPolicyExemption || "Not applicable or not recorded"],
    ["Delivery destinations", snapshot.delivery.destinations || "Not applicable or not recorded"],
    ["Processing estimate", snapshot.delivery.processingEstimate || "Not applicable or not recorded"],
    ["Image-policy basis", content.imagePolicyBasis || "Not recorded"], ["Image-policy evidence", content.imagePolicyReference || "Not recorded"],
  ].map(([label, value]) => <div key={label} className="min-w-0"><dt className="font-semibold">{label}</dt><dd className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{value}</dd></div>)}</dl><p className="mt-4 text-xs text-muted-foreground">Category-specific findings, profile references and image-policy evidence are seller-recorded. This review makes no live taxonomy, profile-validity or image-rights verification.</p></section>;
}

export function PublicationRuleSources({ validation }: { validation: ListingPublicationValidation }) {
  const rules = validation.ruleSet;
  return <details className={artworkCard + " mt-6"}><summary className="cursor-pointer rounded py-2 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2">Rule sources, version and scope</summary><p className="mt-3 text-sm">{rules.id} · Version {rules.version} · Sources checked {rules.checkedAt}</p><ul className="mt-4 space-y-2 text-sm">{rules.sources.map((source) => <li key={source.id}>{source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer" className="underline focus-visible:outline-2 focus-visible:outline-offset-2">{source.title}</a> : source.title}</li>)}</ul><h3 className="mt-5 font-semibold">Seller conventions</h3><ul className="mt-3 list-disc space-y-2 pl-5 text-sm">{rules.conventions.map((text) => <li key={text}>{text}</li>)}</ul><h3 className="mt-5 font-semibold">Scope of this local review</h3><ul className="mt-3 list-disc space-y-2 pl-5 text-sm">{rules.limitations.map((text) => <li key={text}>{text}</li>)}</ul></details>;
}

export function PublicationHistory({ records, workspaceId, listingId }: { records: ListingPublicationSignoffRecord[]; workspaceId: string; listingId: string }) {
  return <section className="mt-8" aria-labelledby="publication-history"><h2 id="publication-history" className="text-2xl font-semibold">Publication sign-off history</h2>{!records.length ? <p className={artworkCard + " mt-4"}>This listing has no publication sign-off.</p> : <ol className="mt-4 space-y-4">{records.map((record) => <li key={record.id} className={artworkCard}><Link href={`/workspaces/${workspaceId}/listings/${listingId}/publication/history/${record.approvalId}`} prefetch={false} className={artworkLink}>Approved listing revision {record.revision}</Link><p className="mt-2 text-sm [overflow-wrap:anywhere]">{record.snapshot.destination.shopName} · {record.snapshot.destination.channel} · {record.isCurrent ? "Matches current saved listing" : "Historical approval — current listing needs its own review"}</p><RecordedBrandGuide guide={record.snapshot.brandGuide} /><p className="mt-2 text-sm">{record.actorName} · <ArtworkTime value={record.createdAt} /> · Rule set {record.ruleSetVersion}</p></li>)}</ol>}</section>;
}

/** Render retained effective values through the same buyer-preview component as PP-024. */
export function ApprovedPublicationPreview({ record, access }: { record: ListingPublicationSignoffRecord; access: WorkspaceAccess }) {
  const snapshot = record.snapshot, destination = snapshot.destination;
  const data: ListingEditorDetail = {
    access, listing: { ...snapshot.listing, status: "draft", ownerId: access.ownerId, createdAt: record.createdAt, updatedAt: record.createdAt },
    editor: { version: snapshot.listing.editorVersion, productId: snapshot.listing.product?.id ?? null, shopId: destination.shopId, channel: destination.channel as ListingChannel | null, market: destination.market, currency: destination.currency as ListingCurrency, description: snapshot.listing.description, tags: snapshot.listing.tags, variants: snapshot.variants.map((variant) => ({ variantId: variant.id, enabled: true, pricingVersionId: variant.pricingVersionId, priceOverrideMinor: variant.priceOverrideMinor })), mediaPackVersionId: snapshot.media.versionId },
    assessment: { product: snapshot.listing.product ? { ...snapshot.listing.product, artworkId: null } : null, shop: destination.shopId ? { id: destination.shopId, name: destination.shopName ?? "Recorded shop", channel: destination.channel } : null,
      variants: snapshot.variants.map((variant) => ({ ...variant, variantId: variant.id, enabled: true, sourcePrice: null, currentPrice: null, salePrice: variant.itemPriceMinor === null || variant.discountMinor === null ? null : { currency: variant.currency, itemPriceMinor: variant.itemPriceMinor, discountMinor: variant.discountMinor, netPriceMinor: variant.netPriceMinor, overridden: variant.priceOverrideMinor !== null, valid: variant.valid }, checks: { complete: true, sourceCurrent: true, withinLimits: true, sourceExceptionApplied: false, failures: [] } })),
      media: { selectedVersionId: snapshot.media.versionId, eligible: true, packId: snapshot.media.packId, version: snapshot.media.version, heroId: snapshot.media.heroId, items: snapshot.media.items.map((item) => ({ ...item, url: `/api/workspaces/${access.id}/listing-library/${snapshot.listing.id}/publication/history/${record.approvalId}/media/${item.id}/file` })), options: [] }, missing: [], complete: true },
    options: { access, products: [], shops: [], channels: [] }, permissions: { canEdit: false },
  };
  return <><RecordedBrandGuide guide={record.snapshot.brandGuide} /><ListingBuyerPreview data={data} showCompleteness={false} /><DigitalPublicationFiles snapshot={snapshot} workspaceId={access.id} /></>;
}
