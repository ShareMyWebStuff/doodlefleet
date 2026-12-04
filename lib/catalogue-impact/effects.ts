import "server-only";

import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { preparePrintSettings, printHash } from "@/lib/prints/policy";
import { createPrintRenderSettings, type PrintSettings } from "@/lib/prints/geometry";
import { PRINT_RENDERER_VERSION } from "@/lib/prints/renderer";
import { enqueueRenderJobInTransaction } from "@/lib/render-jobs/service";
import { queueImpactSceneReplacementInTransaction } from "@/lib/scenes/service";
import { supersedeSupplierApprovalsInTransaction } from "@/lib/workspaces/approvals";
import { getVerifiedWorkspaceActor, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { CATALOGUE_IMPACT_TASK_KIND } from "@/lib/workspaces/task-policy";
import type { ImpactGraph } from "./policy";

type Preview = Pick<Prisma.CatalogueImpactPreviewGetPayload<object>, "id" | "workspaceId" | "sourceKind" | "sourceId" | "operation" | "replacementId">;
type EffectResult = { status: string; resultId: string | null; jobId: string | null; href: string; reason: string };
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

async function effect(tx: Prisma.TransactionClient, preview: Preview, kind: string, sourceId: string, at: Date, apply: (id: string) => Promise<EffectResult>) {
  const prior = await tx.catalogueImpactEffect.findUnique({ where: { previewId_kind_sourceId: { previewId: preview.id, kind, sourceId } } });
  if (prior) return prior;
  const id = randomUUID(), result = await apply(id);
  return tx.catalogueImpactEffect.create({ data: { id, workspaceId: preview.workspaceId, previewId: preview.id, kind, sourceId, ...result, createdAt: at } });
}

async function task(tx: Prisma.TransactionClient, access: WorkspaceAccess, preview: Preview, actor: { id: string; name: string }, at: Date, input: { subjectKind: string; subjectId: string; title: string; reason: string; nextAction: string; listingId?: string | null }) {
  const listing = input.listingId ? await tx.listing.findFirst({ where: { id: input.listingId, workspaceId: access.id, status: "draft" }, select: { id: true } }) : null;
  const owner = await tx.user.findFirst({ where: { id: access.ownerId, emailVerified: true, banned: false, role: "seller" }, select: { id: true } });
  const row = await tx.workspaceTask.create({ data: { workspaceId: access.id, listingId: listing?.id ?? null, creatorId: actor.id, assigneeId: owner?.id ?? null, checklistSourceId: "PP050", kind: CATALOGUE_IMPACT_TASK_KIND, title: input.title.slice(0, 200), expectedEvidence: input.reason, evidenceRequired: true, status: "open", nextAction: input.nextAction, version: 1, createdAt: at, updatedAt: at } });
  await tx.workspaceTaskEvent.create({ data: { taskId: row.id, actorId: actor.id, actorName: actor.name, event: "created", createdAt: at, details: json({ catalogueImpactContext: { previewId: preview.id, subjectKind: input.subjectKind, subjectId: input.subjectId }, nextAction: input.nextAction }) } });
  return row;
}

async function queueReplacementPrint(tx: Prisma.TransactionClient, access: WorkspaceAccess, preview: Preview, sourceId: string, key: string, actor: { id: string; name: string }, at: Date): Promise<EffectResult> {
  const source = await tx.printRevision.findFirst({ where: { id: sourceId, workspaceId: access.id }, include: { preparation: true } });
  const replacement = await tx.artworkVersion.findFirst({ where: { id: preview.replacementId!, workspaceId: access.id } });
  if (!source || !replacement || source.artworkId !== replacement.artworkId) throw new WorkspaceAccessError(409, "The exact replacement master no longer matches this affected print.");
  let settings: ReturnType<typeof preparePrintSettings>;
  try { settings = preparePrintSettings(source.settings, replacement); }
  catch (error) {
    if (!(error instanceof WorkspaceAccessError) || error.status !== 400) throw error;
    const item = await task(tx, access, preview, actor, at, { subjectKind: "print_revision", subjectId: source.id, title: `Review replacement settings for ${source.title}`, reason: `The saved print settings cannot be reused with master version ${replacement.number}: ${error.message}`.slice(0, 2000), nextAction: `Select master version ${replacement.number}, correct its crop or protected areas, then render and approve a new print revision.` });
    return { status: "needs_selection", resultId: item.id, jobId: null, href: `/workspaces/${access.id}/artwork/${source.artworkId}/prints/${source.preparationId}`, reason: `Master version ${replacement.number} needs an explicit print-settings correction. The earlier approved file is retained, and other compatible replacements can still queue.` };
  }
  const title = `${source.title.slice(0, 175)} replacement`;
  const preparation = await tx.printPreparation.create({ data: { workspaceId: access.id, artworkId: source.artworkId, requestKey: key, requestFingerprint: printHash({ impactId: preview.id, sourceId, versionId: replacement.id, settings: settings.settings }), title, creatorId: actor.id, creatorName: actor.name, createdAt: at, updatedAt: at } });
  const revision = await tx.printRevision.create({ data: { workspaceId: access.id, preparationId: preparation.id, artworkId: source.artworkId, inputVersionId: replacement.id, number: 1, title, settings: json(settings.settings), geometry: json(settings.geometry), settingsHash: printHash({ versionId: replacement.id, ...settings }), actorId: actor.id, actorName: actor.name, createdAt: at } });
  const jobs: string[] = [];
  for (const purpose of ["preview", "full"] as const) {
    const renderSettings = createPrintRenderSettings(replacement, settings.settings as PrintSettings, purpose === "preview" ? "print-preview" : "print-full");
    const job = await enqueueRenderJobInTransaction(tx, access, actor, { requestKey: purpose === "preview" ? key : randomUUID(), versionIds: [replacement.id], settings: renderSettings, rendererVersion: PRINT_RENDERER_VERSION, outputPrefix: "artwork-prints", fingerprint: printHash({ impactId: preview.id, sourceId, revisionId: revision.id, purpose, settings: renderSettings, rendererVersion: PRINT_RENDERER_VERSION }) }, at);
    await tx.printRenderLink.create({ data: { revisionId: revision.id, workspaceId: access.id, purpose, renderId: job.items[0].id, jobId: job.job.id, createdAt: at } });
    jobs.push(job.job.id);
  }
  return { status: "queued", resultId: revision.id, jobId: jobs[0], href: `/workspaces/${access.id}/artwork/${source.artworkId}/prints/${preparation.id}`, reason: "Replacement print preview and full file are queued. Inspect and approve the new print; earlier approved print and order files remain unchanged." };
}

/** Runs inside the same workspace-locked transaction as the rechecked impact.
 * Source mutation, durable child work and idempotence checkpoints commit once. */
export async function applyCatalogueImpactInTransaction(tx: Prisma.TransactionClient, access: WorkspaceAccess, preview: Preview, graph: ImpactGraph, actor: WorkspaceActor, at: Date) {
  if (preview.workspaceId !== access.id || graph.source.id !== preview.sourceId || graph.source.kind !== preview.sourceKind) throw new WorkspaceAccessError(409, "The exact impact source changed before confirmation.");
  const person = await getVerifiedWorkspaceActor(tx, actor);
  if (preview.operation === "delete") throw new WorkspaceAccessError(409, "Retained source and production files are protected. Use the retention preview for eligible abandoned staging uploads.");

  if (preview.sourceKind === "template_version") {
    const version = await tx.mockupTemplateVersion.findFirst({ where: { id: preview.sourceId, workspaceId: access.id }, include: { template: true } });
    if (!version) throw new WorkspaceAccessError(404, "Template version not found in this workspace.");
    if (preview.operation === "archive" && !version.template.archivedAt) await tx.mockupTemplate.update({ where: { id: version.templateId }, data: { archivedAt: at, revision: { increment: 1 }, updatedAt: at } });
    for (const id of graph.work.sceneRevisionIds) {
      if (preview.operation === "replace" && preview.replacementId) {
        await effect(tx, preview, "scene_replacement", id, at, (key) => queueImpactSceneReplacementInTransaction(tx, access, { sourceRevisionId: id, templateVersionId: preview.replacementId!, requestKey: key, actor: person, at }));
      } else {
        await effect(tx, preview, "scene_selection", id, at, async () => {
          const scene = await tx.sceneRevision.findFirst({ where: { id, workspaceId: access.id }, select: { batchId: true } });
          const item = await task(tx, access, preview, person, at, { subjectKind: "scene_revision", subjectId: id, title: "Select a replacement room template", reason: "Select and test a saved active room template, render a new scene and record its image review before changing the listing media.", nextAction: "Select a replacement template for this affected scene." });
          return { status: "needs_selection", resultId: item.id, jobId: null, href: scene ? `/workspaces/${access.id}/scene-images#new-scene-images` : `/workspaces/${access.id}/work/${item.id}`, reason: "The archived template has no replacement. Select another saved template; live media remains unchanged." };
        });
      }
    }
  } else if (preview.sourceKind === "artwork_version" && preview.operation === "replace" && preview.replacementId) {
    const source = await tx.artworkVersion.findFirst({ where: { id: preview.sourceId, workspaceId: access.id }, include: { artwork: true } });
    const replacement = await tx.artworkVersion.findFirst({ where: { id: preview.replacementId, workspaceId: access.id, artworkId: source?.artworkId } });
    if (!source || !replacement || ![source.id, replacement.id].includes(source.artwork.currentVersionId ?? source.id)) throw new WorkspaceAccessError(409, "This artwork's selected master changed. Review a new impact before replacing it.");
    await tx.artwork.update({ where: { id: source.artworkId }, data: { currentVersionId: replacement.id, updatedAt: at } });
    for (const id of graph.work.printRevisionIds) await effect(tx, preview, "print_replacement", id, at, (key) => queueReplacementPrint(tx, access, preview, id, key, person, at));
    for (const id of graph.work.sceneRevisionIds) await effect(tx, preview, "print_approval_needed", id, at, async () => {
      const scene = await tx.sceneRevision.findFirst({ where: { id, workspaceId: access.id }, select: { batchId: true } });
      const item = await task(tx, access, preview, person, at, { subjectKind: "scene_revision", subjectId: id, title: "Review the replacement print before its scene", reason: "Approve the replacement print and assign that exact approved output to this scene, then render and review a new scene version. An unapproved print cannot replace the current live image.", nextAction: "Inspect the queued replacement print; approve it before assigning it to the scene." });
      return { status: "awaiting_print_review", resultId: item.id, jobId: null, href: scene ? `/workspaces/${access.id}/scene-images#new-scene-images` : `/workspaces/${access.id}/work/${item.id}`, reason: "A replacement master requires fresh print approval before a scene can use it. The previous scene and order files remain available." };
    });
  } else if (preview.sourceKind === "supplier_option" && ["withdraw", "retire"].includes(preview.operation)) {
    const option = await tx.supplierOption.findFirst({ where: { id: preview.sourceId, workspaceId: access.id } });
    if (!option) throw new WorkspaceAccessError(404, "Supplier option not found in this workspace.");
    if (!option.withdrawnAt) {
      await tx.supplierOption.update({ where: { id: option.id }, data: { withdrawnAt: at, withdrawalReason: graph.reason?.trim().slice(0, 2000) || "Withdrawn after reviewing its exact catalogue impact. Select and approve a compatible replacement option before production.", withdrawnById: person.id, withdrawnByName: person.name } });
      await supersedeSupplierApprovalsInTransaction(tx, access, actor, option.id, at);
      await tx.supplierEvent.create({ data: { workspaceId: access.id, optionId: option.id, actorId: person.id, actorName: person.name, event: "option_withdrawn", details: json({ impactId: preview.id }), createdAt: at } });
    }
    for (const id of graph.work.supplierMappingIds) await effect(tx, preview, "supplier_remapping", id, at, async () => {
      const mapping = await tx.supplierVariantMapping.findFirst({ where: { id, workspaceId: access.id }, include: { variant: true } });
      if (!mapping) throw new WorkspaceAccessError(409, "The affected variant mapping changed before withdrawal.");
      const href = `/workspaces/${access.id}/products/${mapping.productId}/variants/${mapping.variantId}?market=${mapping.market}`;
      const item = await task(tx, access, preview, person, at, { subjectKind: "variant", subjectId: mapping.variantId, title: `Remap ${mapping.variant.sku} for ${mapping.market}`, reason: "Select a compatible active supplier option for this exact variant and market, with approved sample evidence and the correct approved print file. Completing this task alone does not clear production eligibility.", nextAction: `Open ${mapping.variant.sku} for ${mapping.market} and select a compatible signed-off supplier option.` });
      return { status: "needs_remapping", resultId: item.id, jobId: null, href, reason: `${mapping.variant.sku} requires a new supplier mapping for ${mapping.market}. No image render was queued for this supplier-only change.` };
    });
  } else if (preview.sourceKind === "product" && preview.operation === "retire") {
    const product = await tx.product.findFirst({ where: { id: preview.sourceId, workspaceId: access.id } });
    if (!product) throw new WorkspaceAccessError(404, "Product not found in this workspace.");
    if (product.status !== "archived") {
      await tx.product.update({ where: { id: product.id }, data: { status: "archived", retiredAt: at, updatedAt: at } });
      await tx.productEvent.create({ data: { workspaceId: access.id, productId: product.id, actorId: person.id, actorName: person.name, event: "status_changed", details: json({ from: product.status, to: "archived", scope: "product", impactId: preview.id }), createdAt: at } });
    }
  } else if (preview.sourceKind === "variant" && preview.operation === "retire") {
    const variant = await tx.productVariant.findFirst({ where: { id: preview.sourceId, workspaceId: access.id } });
    if (!variant) throw new WorkspaceAccessError(404, "Variant not found in this workspace.");
    if (variant.status !== "archived") {
      await tx.productVariant.update({ where: { id: variant.id }, data: { status: "archived", retiredAt: at, updatedAt: at } });
      await tx.productEvent.create({ data: { workspaceId: access.id, productId: variant.productId, variantId: variant.id, actorId: person.id, actorName: person.name, event: "status_changed", details: json({ from: variant.status, to: "archived", impactId: preview.id }), createdAt: at } });
    }
  } else throw new WorkspaceAccessError(400, "This source does not support the selected lifecycle operation.");
}
