import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { WorkspaceAccessError, type WorkspacePermission } from "@/lib/workspaces/access";
import { CatalogueImpactError, type ImpactGraph, type ImpactInput, type ImpactReference, type ImpactSource, type ImpactSourceKind } from "./policy";

function canonical(value: unknown): unknown { if (value instanceof Date) return value.toISOString(); if (Array.isArray(value)) return value.map(canonical); if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)])); return value; }
export function impactHash(value: unknown) { return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex"); }
export function impactJson(value: unknown): Prisma.InputJsonValue { return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue; }
export function impactPermission(kind: ImpactSourceKind): WorkspacePermission { return kind === "artwork_version" ? "artwork:upload" : kind === "template_version" ? "mockups:edit" : kind === "supplier_option" ? "suppliers:edit" : "products:edit"; }
export async function impactAvailable(tx: Prisma.TransactionClient) { const rows = await tx.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('public.catalogue_impact_previews') IS NOT NULL AS present`; return rows[0]?.present === true; }
export function allowedImpactOperations(kind: ImpactSourceKind) { return kind === "artwork_version" ? ["replace", "delete"] as const : kind === "template_version" ? ["replace", "archive", "delete"] as const : kind === "supplier_option" ? ["withdraw"] as const : ["retire"] as const; }
export async function impactSource(tx: Prisma.TransactionClient, wid: string, kind: ImpactSourceKind, id: string): Promise<{ source: ImpactSource; state: unknown }> {
  const base = `/workspaces/${wid}`;
  if (kind === "artwork_version") {
    const row = await tx.artworkVersion.findFirst({ where: { id, workspaceId: wid }, include: { artwork: true } });
    if (!row) throw new WorkspaceAccessError(404, "Master version not found in this workspace.");
    return { source: { id, kind, title: `${row.artwork.title} / master version ${row.number}`, version: row.number, parentId: row.artworkId, state: row.artwork.currentVersionId === id ? "current" : "retained", href: `${base}/artwork/${row.artworkId}#version-${id}` }, state: { id, sha256: row.sha256, number: row.number, head: row.artwork.currentVersionId } };
  }
  if (kind === "template_version") {
    const row = await tx.mockupTemplateVersion.findFirst({ where: { id, workspaceId: wid }, include: { template: true } });
    if (!row) throw new WorkspaceAccessError(404, "Saved room template version not found in this workspace.");
    return { source: { id, kind, title: `${row.name} / template version ${row.number}`, version: row.number, parentId: row.templateId, state: row.template.archivedAt ? "archived" : "available", href: `${base}/mockup-templates/${row.templateId}?version=${id}` }, state: { id, number: row.number, testId: row.testId, openings: row.openings, base: row.baseAssetId, overlay: row.overlayAssetId, archivedAt: row.template.archivedAt, revision: row.template.revision } };
  }
  if (kind === "supplier_option") {
    const row = await tx.supplierOption.findFirst({ where: { id, workspaceId: wid } });
    if (!row) throw new WorkspaceAccessError(404, "Supplier option not found in this workspace.");
    return { source: { id, kind, title: row.name, version: null, parentId: id, state: row.withdrawnAt ? "withdrawn" : "available", href: `${base}/suppliers/options/${id}` }, state: { id, withdrawnAt: row.withdrawnAt, requirements: row.requirements, variant: row.variant, markets: row.markets } };
  }
  if (kind === "product") {
    const row = await tx.product.findFirst({ where: { id, workspaceId: wid } });
    if (!row) throw new WorkspaceAccessError(404, "Product not found in this workspace.");
    return { source: { id, kind, title: row.name, version: null, parentId: id, state: row.status, href: `${base}/products/${id}` }, state: { id, status: row.status, retiredAt: row.retiredAt, updatedAt: row.updatedAt } };
  }
  const row = await tx.productVariant.findFirst({ where: { id, workspaceId: wid }, include: { product: { select: { name: true } } } });
  if (!row) throw new WorkspaceAccessError(404, "Variant not found in this workspace.");
  return { source: { id, kind, title: `${row.product.name} / ${row.sku}`, version: null, parentId: row.productId, state: row.status, href: `${base}/products/${row.productId}/variants/${id}` }, state: { id, status: row.status, retiredAt: row.retiredAt, updatedAt: row.updatedAt } };
}

const sorted = (values: Iterable<string>) => [...new Set(values)].sort();
function contains(value: unknown, ids: string[]) { const text = JSON.stringify(value); return ids.some((id) => text?.includes(id)); }
export async function buildImpactGraph(tx: Prisma.TransactionClient, wid: string, input: ImpactInput): Promise<ImpactGraph> {
  const loaded = await impactSource(tx, wid, input.sourceKind, input.sourceId), { source } = loaded;
  if (!(allowedImpactOperations(input.sourceKind) as readonly string[]).includes(input.operation)) throw new CatalogueImpactError("operation", "This operation does not apply to the selected exact source.");
  const replacement = input.replacementId ? await impactSource(tx, wid, input.sourceKind, input.replacementId) : null;
  const blockers: string[] = [], notices: string[] = [], refs = new Map<string, ImpactReference>();
  const put = (row: Omit<ImpactReference, "fingerprint"> & { fingerprint?: string }, state: unknown = null) => refs.set(`${row.kind}:${row.id}`, { ...row, fingerprint: row.fingerprint ?? impactHash(state ?? row) });
  if (input.operation === "archive" && source.state === "archived") blockers.push("This template is already archived. Its retained files and existing selection work remain available.");
  if (input.operation === "withdraw" && source.state === "withdrawn") blockers.push("This supplier option is already withdrawn. Review the existing remapping work instead of recording the same withdrawal again.");
  if (input.operation === "retire" && source.state === "archived") blockers.push("This catalogue record is already retired. Its historical references remain readable.");
  if (input.operation === "replace") {
    if (!replacement || replacement.source.id === source.id) blockers.push("Choose a different completed replacement version in this workspace.");
    if (replacement && source.kind === "artwork_version" && replacement.source.parentId !== source.parentId) blockers.push("A master replacement must belong to the same artwork.");
    if (replacement && replacement.source.state === "archived") blockers.push("Choose a replacement template that has not been archived.");
    if (source.kind === "artwork_version" && source.state !== "current") blockers.push("This master is no longer the artwork's current version. Open its current master before adopting a replacement.");
    notices.push("Replacement outputs are new review candidates. Current listing media and earlier approvals remain unchanged until the normal media approval and publishing flow is completed.");
  }
  if (input.operation === "delete") blockers.push("Completed master and saved template versions are immutable retained sources. Physical deletion is unavailable; review their dependencies and archive an applicable source instead.");
  if (input.operation === "archive") notices.push("Archiving this template removes all its saved versions from new selections. Existing files and approved references remain available; affected work needs a replacement selection.");
  if (input.operation === "retire") notices.push("Retirement blocks new drafts and product-specific production configurations. Existing catalogue, order and authorised handover history remains readable.");
  const sceneWhere: Prisma.SceneRevisionWhereInput | null = source.kind === "template_version" ? { templateVersionId: input.operation === "archive" || input.operation === "delete" ? { in: (await tx.mockupTemplateVersion.findMany({ where: { workspaceId: wid, templateId: source.parentId }, select: { id: true } })).map((row) => row.id) } : source.id } : source.kind === "artwork_version" ? { OR: [{ assignments: { some: { printApproval: { revision: { inputVersionId: source.id } } } } }, { render: { inputVersionId: source.id } }] } : null;
  const scenes = sceneWhere ? await tx.sceneRevision.findMany({ where: { workspaceId: wid, ...sceneWhere }, include: { image: true, templateVersion: true, render: true, assignments: true } }) : [];
  const sceneIds = scenes.map((row) => row.id);
  const relatedVersions = sceneIds.length ? await tx.mediaPackVersion.findMany({ where: { workspaceId: wid, revision: { items: { some: { sceneRevisionId: { in: sceneIds } } } } }, include: { pack: true, revision: { include: { items: true } } } }) : [];
  const relatedPacks = sceneIds.length ? await tx.mediaPack.findMany({ where: { workspaceId: wid, revisions: { some: { items: { some: { sceneRevisionId: { in: sceneIds } } } } } }, include: { revisions: { orderBy: { number: "desc" }, take: 1, include: { items: true } } } }) : [];
  const currentPackListingIds = relatedPacks.filter((pack) => pack.revisions[0]?.items.some((item) => item.sceneRevisionId && sceneIds.includes(item.sceneRevisionId))).map((pack) => pack.listingId);
  const versionIds = relatedVersions.map((row) => row.id);
  const printRevisions = source.kind === "artwork_version" ? await tx.printRevision.findMany({ where: { workspaceId: wid, inputVersionId: source.id }, include: { preparation: true, approval: true, renders: { include: { render: true } } } }) : [];
  const products = source.kind === "artwork_version" ? await tx.product.findMany({ where: { workspaceId: wid, sourceArtworkId: source.parentId } }) : source.kind === "product" || source.kind === "variant" ? await tx.product.findMany({ where: { workspaceId: wid, id: source.kind === "product" ? source.id : source.parentId } }) : [];
  const productIds = products.map((row) => row.id);
  // A variant preview retains its parent as context, but only that exact SKU
  // can make a listing or purchased line affected.
  const affectedProductIds = source.kind === "variant" ? [] : productIds;
  const allMappings = source.kind === "supplier_option" ? await tx.supplierVariantMapping.findMany({ where: { workspaceId: wid }, include: { variant: true }, orderBy: [{ variantId: "asc" }, { market: "asc" }, { number: "desc" }] }) : [];
  const seenMappings = new Set<string>();
  const currentMappings = allMappings.filter((row) => { const key = `${row.variantId}:${row.market}`; if (seenMappings.has(key)) return false; seenMappings.add(key); return row.optionId === source.id; });
  const variantIds = source.kind === "variant" ? [source.id] : currentMappings.map((row) => row.variantId);
  const listings = await tx.listing.findMany({ where: { workspaceId: wid }, include: { editorState: true, productLinks: true, etsyExternalListings: { select: { id: true, payload: true, payloadHash: true, externalListingId: true } }, etsyPublishJobs: { select: { id: true, status: true, remoteState: true, snapshot: true, fingerprint: true } }, publicationSignoffs: { select: { id: true, snapshot: true, fingerprint: true } } } });
  const activeSceneIds = new Set(scenes.filter((row) => row.image.currentRevision === row.number).map((row) => row.id));
  const listingIds = new Set<string>();
  for (const listing of listings) {
    const selected = listing.editorState;
    const selectedVariant = Array.isArray(selected?.variants) && selected.variants.some((value) => value && typeof value === "object" && !Array.isArray(value) && value.enabled === true && typeof value.variantId === "string" && variantIds.includes(value.variantId));
    const productAffected = affectedProductIds.length > 0 && (selected ? Boolean(selected.productId && affectedProductIds.includes(selected.productId)) : listing.productLinks.some((row) => affectedProductIds.includes(row.productId)));
    const variantAffected = variantIds.length > 0 && (selected ? selectedVariant : listing.productLinks.some((row) => variantIds.includes(row.variantId)));
    const selectedMedia = Boolean(selected?.mediaPackVersionId && versionIds.includes(selected.mediaPackVersionId)) || currentPackListingIds.includes(listing.id) && relatedPacks.some((pack) => pack.listingId === listing.id && (!selected || pack.shopId === selected.shopId && pack.channel === selected.channel));
    const remoteAffected = listing.etsyPublishJobs.some((row) => ["published", "running", "needs_attention"].includes(row.status) && contains(row.snapshot, versionIds));
    const currentAffected = productAffected || variantAffected || selectedMedia || remoteAffected;
    const historyAffected = listing.publicationSignoffs.some((row) => contains(row.snapshot, versionIds)) || listing.productLinks.some((row) => affectedProductIds.includes(row.productId) || variantIds.includes(row.variantId));
    if (!currentAffected && !historyAffected) continue;
    const live = ["published", "active"].includes(listing.status) || listing.etsyPublishJobs.some((row) => row.status === "published" && row.remoteState === "active") || listing.etsyExternalListings.some((row) => (row.payload as { state?: unknown })?.state === "active");
    const action = !currentAffected ? "retain" : source.kind === "supplier_option" ? "remap" : input.operation === "replace" ? "regenerate" : input.operation === "archive" ? "select_replacement" : input.operation === "delete" ? "blocked" : "retain";
    const kind = !currentAffected ? "listing_history" : live ? "active_listing" : "draft";
    put({ id: listing.id, kind, title: listing.title, href: `/workspaces/${wid}/listings/${listing.id}`, reason: !currentAffected ? "An earlier approved listing revision retains this source. Its exact history must remain available." : source.kind === "supplier_option" ? "An offered variant uses this supplier option and needs a compatible, signed-off replacement mapping." : live ? "This listing retains media or catalogue references to the source. Its current live media will remain in place while new outputs are reviewed." : "This draft uses the source through its product, selected gallery or saved media work.", action, listingId: listing.id, sourceVersionId: source.id }, { titleVersion: listing.titleVersion, updatedAt: listing.updatedAt, editor: selected, links: listing.productLinks, external: listing.etsyExternalListings.map((row) => [row.id, row.payloadHash]), jobs: listing.etsyPublishJobs.map((row) => [row.id, row.status, row.fingerprint]), approvals: listing.publicationSignoffs.map((row) => [row.id, row.fingerprint]) });
    if (currentAffected) {
      listingIds.add(listing.id);
      for (const version of relatedVersions.filter((row) => row.pack.listingId === listing.id && (row.id === selected?.mediaPackVersionId || remoteAffected))) for (const item of version.revision.items) if (item.sceneRevisionId && sceneIds.includes(item.sceneRevisionId)) activeSceneIds.add(item.sceneRevisionId);
      for (const pack of relatedPacks.filter((row) => row.listingId === listing.id)) for (const item of pack.revisions[0]?.items ?? []) if (item.sceneRevisionId && sceneIds.includes(item.sceneRevisionId)) activeSceneIds.add(item.sceneRevisionId);
    }
  }
  for (const row of scenes) put({ id: row.id, kind: "file", title: `${row.templateVersion.name} / scene version ${row.number}`, href: `/workspaces/${wid}/scene-images/${row.batchId}#scene-${row.imageId}`, action: activeSceneIds.has(row.id) ? input.operation === "replace" ? "regenerate" : input.operation === "archive" ? "select_replacement" : "retain" : "retain", reason: activeSceneIds.has(row.id) ? "This exact scene output uses the selected source version. Any replacement is a separate render requiring inspection and approval." : "This older scene version is retained for its original references and approval history.", sourceVersionId: row.templateVersionId }, { id: row.id, number: row.number, current: row.image.currentRevision, settings: row.settingsHash, renderId: row.renderId, checksum: row.render.outputSha256, assignments: row.assignments });
  const printIds = new Set<string>();
  for (const row of printRevisions) {
    const active = row.preparation.currentRevision === row.number || row.approval && scenes.some((scene) => activeSceneIds.has(scene.id) && scene.assignments.some((assignment) => assignment.printApprovalId === row.approval!.id));
    if (active) printIds.add(row.id);
    put({ id: row.id, kind: "print", title: `${row.title} / print revision ${row.number}`, href: `/workspaces/${wid}/artwork/${row.artworkId}/prints/${row.preparationId}`, action: active && input.operation === "replace" ? "regenerate" : "retain", reason: active ? "This print preparation pins the changed master. New output settings need fresh quality checks and approval." : "This earlier print preparation and its approved file remain immutable.", sourceVersionId: row.inputVersionId }, { id: row.id, settings: row.settingsHash, head: row.preparation.currentRevision, approval: row.approval?.id ?? null });
  }
  for (const row of products) put({ id: row.id, kind: "product", title: row.name, href: `/workspaces/${wid}/products/${row.id}`, action: input.operation === "retire" ? "retain" : "select_replacement", reason: input.operation === "retire" ? "The product and stable SKUs remain readable after retirement. New drafts and configurations will be blocked." : "This product links the artwork. Select reviewed new print files before updating its listings or supplier configuration." }, { id: row.id, status: row.status, updatedAt: row.updatedAt });
  if (source.kind === "product" || source.kind === "variant") {
    const variants = await tx.productVariant.findMany({ where: { workspaceId: wid, ...(source.kind === "product" ? { productId: source.id } : { id: source.id }) }, orderBy: { sku: "asc" } });
    for (const row of variants) put({ id: row.id, kind: "variant", title: row.sku, href: `/workspaces/${wid}/products/${row.productId}/variants/${row.id}`, action: "retain", reason: "The exact SKU and lifecycle history remain readable. New catalogue or production configuration for the retired record will be blocked." }, { id: row.id, status: row.status, retiredAt: row.retiredAt });
  }
  if (source.kind === "product" || source.kind === "variant") {
    const mappings = await tx.supplierVariantMapping.findMany({ where: { workspaceId: wid, ...(source.kind === "product" ? { productId: source.id } : { variantId: source.id }) }, include: { variant: { select: { sku: true } } }, orderBy: [{ createdAt: "desc" }, { id: "asc" }] });
    for (const row of mappings) put({ id: row.id, kind: "variant", title: `${row.variant.sku} / ${row.market} production mapping ${row.number}`, href: `/workspaces/${wid}/products/${row.productId}/variants/${row.variantId}?market=${row.market}`, action: "retain", reason: "The existing market-specific supplier configuration remains historical. Retirement blocks new configurations while preserving its original option and approved file." }, { id: row.id, number: row.number, option: row.optionId, print: row.printApprovalId });
  }
  for (const row of currentMappings) put({ id: row.id, kind: "variant", title: `${row.variant.sku} / ${row.market}`, href: `/workspaces/${wid}/products/${row.productId}/variants/${row.variantId}?market=${row.market}`, action: "remap", reason: "This is the current market-specific supplier mapping. Withdrawal blocks production immediately; select a compatible option with its own sample sign-off." }, { id: row.id, variant: row.variantId, market: row.market, number: row.number, option: row.optionId });
  for (const row of allMappings.filter((row) => row.optionId === source.id && !currentMappings.some((active) => active.id === row.id))) put({ id: row.id, kind: "variant", title: `${row.variant.sku} / historical ${row.market} mapping ${row.number}`, href: `/workspaces/${wid}/products/${row.productId}/variants/${row.variantId}?market=${row.market}`, action: "retain", reason: "This earlier mapping remains historical. It does not need an image regeneration or replace the current mapping." }, { id: row.id, number: row.number });
  const renders = source.kind === "artwork_version" || sceneIds.length ? await tx.artworkRender.findMany({ where: { workspaceId: wid, OR: [...(source.kind === "artwork_version" ? [{ inputVersionId: source.id }] : []), ...(scenes.length ? [{ id: { in: scenes.map((row) => row.renderId) } }] : [])] }, include: { jobs: { select: { jobId: true } } } }) : [];
  for (const render of renders) if (!scenes.some((row) => row.renderId === render.id)) put({ id: render.id, kind: "file", title: `Retained generated file ${render.rendererVersion}`, href: render.jobs[0] ? `/workspaces/${wid}/jobs/${render.jobs[0].jobId}` : source.href, action: "retain", reason: "The file remains pinned to its original input version and checksum. A source change never overwrites these bytes.", sourceVersionId: render.inputVersionId }, { id: render.id, checksum: render.outputSha256, settings: render.settingsHash });
  const proofIds = source.kind === "artwork_version" ? [source.id, ...printRevisions.flatMap((row) => row.approval ? [row.approval.id] : [])] : [];
  const proofs = proofIds.length ? await tx.buyerProofVersion.findMany({ where: { workspaceId: wid }, include: { productionRender: { select: { inputVersionId: true, outputSha256: true } }, decision: { select: { id: true, decision: true } } } }) : [];
  for (const row of proofs.filter((row) => row.productionRender.inputVersionId === source.id || contains(row.snapshot, proofIds))) put({ id: row.id, kind: "order", title: `Order production version ${row.number}`, href: `/workspaces/${wid}/orders/${row.orderId}#line-${row.lineId}`, action: "retain", reason: "The order's exact production render, buyer decision and checksum remain pinned. Regeneration must not replace this approved file.", sourceVersionId: row.productionRender.inputVersionId }, { id: row.id, snapshot: row.snapshotHash, production: row.productionRenderId, checksum: row.productionRender.outputSha256, decision: row.decision });
  if (affectedProductIds.length || variantIds.length) {
    const transactions = await tx.etsyOrderTransaction.findMany({ where: { workspaceId: wid, OR: [...(affectedProductIds.length ? [{ productId: { in: affectedProductIds } }] : []), ...(variantIds.length ? [{ variantId: { in: variantIds } }] : [])] }, include: { receipt: { select: { orderId: true } } } });
    for (const row of transactions) put({ id: row.id, kind: "order", title: `Purchased catalogue line ${row.transactionId}`, href: `/workspaces/${wid}/orders/${row.receipt.orderId}#line-${row.id}`, action: "retain", reason: "The historical order keeps its purchased SKU, original catalogue snapshot and approved production references." }, { id: row.id, source: row.sourceHash, mapping: row.mappingSnapshot });
  }
  const needles = sorted([source.id, ...sceneIds, ...renders.map((row) => row.id), ...printRevisions.map((row) => row.id), ...affectedProductIds]);
  const handovers = await tx.handoverPackage.findMany({ where: { workspaceId: wid }, select: { id: true, manifest: true, sha256: true, revision: true } });
  for (const row of handovers.filter((row) => contains(row.manifest, needles))) put({ id: row.id, kind: "handover", title: `Authorised handover version ${row.revision}`, href: `/workspaces/${wid}/handovers/${row.id}`, action: "retain", reason: "This handover manifest retains an agreed original version. Its files and checksums must stay readable to authorised recipients." }, { id: row.id, revision: row.revision, checksum: row.sha256 });
  const references = [...refs.values()].sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
  const work = { sceneRevisionIds: sorted(activeSceneIds), printRevisionIds: sorted(printIds), supplierMappingIds: sorted(currentMappings.map((row) => row.id)), listingIds: sorted(listingIds) };
  const raw = { source, replacement: replacement?.source ?? null, sourceFingerprint: impactHash(loaded.state), replacementFingerprint: replacement ? impactHash(replacement.state) : null, operation: input.operation, reason: input.reason ?? null, references, blockers, notices, work };
  return { ...raw, fingerprint: impactHash(raw) };
}
