import "server-only";
import { captureBrandGuideUseInTransaction, readBrandGuideContextInTransaction } from "@/lib/brand-guides/work";
import { privateDigitalManifestFile, resolveDigitalPackAtPurchase } from "@/lib/digital-file-packs/data";
import { DIGITAL_CHANNEL_RULES } from "@/lib/listing-publication/digital-rules";
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { recordListingPublicationApprovalInTransaction } from "@/lib/workspaces/approvals";
import { readListingDetailInTransaction, readListingEditorInTransaction } from "@/lib/listings/service";
import { normalizeShopSetupContent } from "@/lib/workspaces/shop-setup-policy";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { validateListingForPublication } from "@/lib/listing-publication/rules";
import { emptyListingPublicationContent, ListingPublicationValidationError, publicationContent, publicationFields, publicationHash, publicationInteger, publicationText, publicationUuid, type ListingPublicationReview, type ListingPublicationSettingsRecord, type ListingPublicationSignoffRecord, type ListingPublicationSnapshot, type ListingPublicationValidation } from "@/lib/listing-publication/policy";

const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
type StoredSignoff = Prisma.ListingPublicationSignoffGetPayload<{ include: { approvalRequest: true } }>;
function material(snapshot: ListingPublicationSnapshot) {
  return { listing: { id: snapshot.listing.id, title: snapshot.listing.title, description: snapshot.listing.description, tags: snapshot.listing.tags, product: snapshot.listing.product ? { id: snapshot.listing.product.id, type: snapshot.listing.product.type } : null }, destination: snapshot.destination, settings: snapshot.settings.content, delivery: { destinations: snapshot.delivery.destinations, processingEstimate: snapshot.delivery.processingEstimate }, variants: snapshot.variants, media: snapshot.media, ...(snapshot.digitalFiles !== undefined ? { digitalFiles: snapshot.digitalFiles } : {}), ...(snapshot.brandGuide ? { brandGuide: snapshot.brandGuide } : {}) };
}
function fingerprint(snapshot: ListingPublicationSnapshot, validation: ListingPublicationValidation) { return publicationHash({ renderedListing: material(snapshot), ruleSet: validation.ruleSet }); }
function record(row: StoredSignoff, currentFingerprint: string): ListingPublicationSignoffRecord {
  const snapshot = row.snapshot as unknown as ListingPublicationSnapshot, validation = row.validation as unknown as ListingPublicationValidation;
  const consent = row.approvalRequest;
  if (snapshot.schemaVersion !== 1 || fingerprint(snapshot, validation) !== row.fingerprint || validation.ruleSet.version !== row.ruleSetVersion || consent.subjectKind !== "listing_publication" || consent.status !== "approved" || consent.listingId !== row.listingId || consent.decisionActorId !== row.actorId || consent.decisionAt?.getTime() !== row.createdAt.getTime() || !consent.subjectSnapshot || publicationHash((consent.subjectSnapshot as Record<string, unknown>).listingRevision) !== publicationHash(snapshot)) throw new WorkspaceAccessError(503, "This exact listing sign-off failed its integrity check.");
  return { id: row.id, approvalId: row.approvalRequestId, revision: row.revision, fingerprint: row.fingerprint, ruleSetVersion: row.ruleSetVersion, ruleSet: validation.ruleSet, snapshot, validation, actorId: row.actorId, actorName: row.actorName, note: row.note, createdAt: row.createdAt, isCurrent: row.fingerprint === currentFingerprint };
}
async function settings(tx: Prisma.TransactionClient, listingId: string): Promise<ListingPublicationSettingsRecord> {
  const row = await tx.listingPublicationSettings.findUnique({ where: { listingId } });
  return row ? { version: row.version, content: publicationContent(row.content), updatedAt: row.updatedAt } : { version: 0, content: { ...emptyListingPublicationContent }, updatedAt: null };
}
export async function reviewListingPublicationInTransaction(tx: Prisma.TransactionClient, access: WorkspaceAccess, listingId: string, at: Date, projection?: "product-feed" | "ebay-pilot"): Promise<ListingPublicationReview> {
  const detail = await readListingDetailInTransaction(tx, access, listingId, at, projection), saved = await settings(tx, listingId);
  const shop = detail.editor.shopId ? await tx.shopConfiguration.findFirst({ where: { workspaceId: access.id, shopId: detail.editor.shopId } }) : null;
  const delivery = shop ? normalizeShopSetupContent(shop.content).delivery : { destinations: null, processingEstimate: null };
  const groupRevisions = shop?.groupRevisions as Record<string, unknown> | undefined;
  const shopDelivery = { ...delivery, revision: typeof groupRevisions?.delivery === "number" ? groupRevisions.delivery : shop?.revision ?? 0 };
  const digitalFiles = detail.assessment.product?.type === "digital" && detail.editor.shopId && detail.editor.channel ? await resolveDigitalPackAtPurchase(tx, { workspaceId: access.id, listingId, shopId: detail.editor.shopId, channel: detail.editor.channel, purchaseAt: at }) : null;
  const validation = validateListingForPublication({ detail, settings: saved.content, shopDelivery, digitalFiles: digitalFiles?.manifest ?? null });
  if (digitalFiles) {
    for (const file of digitalFiles.manifest.files) {
      try { await privateDigitalManifestFile(tx, access.id, digitalFiles.manifest, file.id); }
      catch { validation.blocking.push({ code: "digital_source_unavailable", field: `digitalFiles.${file.id}`, severity: "blocking", origin: "seller_convention", message: `${file.filename}: its exact approved source is unavailable or no longer matches the released manifest.`, fix: "Restore the exact file or release a revised pack from an approved output.", tab: "details", focus: "digital-file-pack-editor", href: `/workspaces/${access.id}/listings/${listingId}/digital-files#digital-file-pack-editor`, source: { ...DIGITAL_CHANNEL_RULES.source } }); }
    }
  }
  const guide = await readBrandGuideContextInTransaction(tx, access.id, { subjectKind: "listing", subjectId: listingId });
  const snapshot: ListingPublicationSnapshot = {
    schemaVersion: 1,
    ...(guide.adopted ? { brandGuide: guide.adopted } : {}),
    ...(detail.assessment.product?.type === "digital" ? { digitalFiles: digitalFiles ? { revisionId: digitalFiles.id, number: digitalFiles.number, fingerprint: digitalFiles.fingerprint, manifest: digitalFiles.manifest } : null } : {}),
    listing: { id: detail.listing.id, title: detail.listing.title, titleVersion: detail.listing.titleVersion, editorVersion: detail.editor.version, description: detail.editor.description, tags: [...detail.editor.tags], product: detail.assessment.product ? { id: detail.assessment.product.id, name: detail.assessment.product.name, type: detail.assessment.product.type } : null },
    destination: { shopId: detail.editor.shopId, shopName: detail.assessment.shop?.name ?? null, channel: detail.editor.channel, market: detail.editor.market, currency: detail.editor.currency },
    settings: { version: saved.version, content: saved.content }, delivery: shopDelivery,
    variants: detail.assessment.variants.filter((variant) => variant.enabled).map((variant) => ({ id: variant.id, sku: variant.sku, size: variant.size, frame: variant.frame, finish: variant.finish, status: variant.status, pricingVersionId: variant.pricingVersionId, priceOverrideMinor: variant.priceOverrideMinor, currency: variant.salePrice?.currency ?? detail.editor.currency, itemPriceMinor: variant.salePrice?.itemPriceMinor ?? null, discountMinor: variant.salePrice?.discountMinor ?? null, netPriceMinor: variant.salePrice?.netPriceMinor ?? null, valid: variant.salePrice?.valid ?? false })),
    media: { packId: detail.assessment.media.packId, versionId: detail.assessment.media.selectedVersionId, version: detail.assessment.media.version, heroId: detail.assessment.media.heroId, items: detail.assessment.media.items.map(({ id, kind, altText, position, checksum, width, height }) => ({ id, kind, altText, position, checksum, width, height })) },
  };
  const currentFingerprint = fingerprint(snapshot, validation), currentEligible = validation.blocking.length === 0 && detail.listing.status === "draft";
  const history = (await tx.listingPublicationSignoff.findMany({ where: { workspaceId: access.id, listingId }, include: { approvalRequest: true }, orderBy: { revision: "desc" } })).map((row) => record(row, currentEligible ? currentFingerprint : ""));
  return { access, detail, settings: saved, shopDelivery, validation, snapshot, fingerprint: currentFingerprint, history, currentApproval: history.find((entry) => entry.isCurrent) ?? null, permissions: { canEdit: access.role !== "reviewer" && detail.listing.status === "draft", canSignoff: access.role === "owner" && detail.listing.status === "draft" } };
}
function changedFields(value: unknown, current: ListingPublicationSnapshot): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return ["Saved listing values, destination or applicable rules"];
  const before = value as Partial<ListingPublicationSnapshot>, result: string[] = [];
  const comparable = (snapshot: Partial<ListingPublicationSnapshot>) => ({ listing: { id: snapshot.listing?.id ?? null, title: snapshot.listing?.title ?? null, description: snapshot.listing?.description ?? null, tags: snapshot.listing?.tags ?? null, product: snapshot.listing?.product ? { id: snapshot.listing.product.id, type: snapshot.listing.product.type } : null }, destination: snapshot.destination ?? null, settings: snapshot.settings?.content ?? null, delivery: { destinations: snapshot.delivery?.destinations ?? null, processingEstimate: snapshot.delivery?.processingEstimate ?? null }, variants: snapshot.variants ?? null, media: snapshot.media ?? null, digitalFiles: snapshot.digitalFiles ?? null, brandGuide: snapshot.brandGuide ?? null });
  const oldValues = comparable(before), newValues = comparable(current);
  for (const [key, label] of [["listing", "Buyer-facing copy or product"], ["destination", "Destination shop, channel, market or currency"], ["settings", "Category, required attributes or publication settings"], ["delivery", "Shop delivery settings"], ["variants", "Variants or prices"], ["media", "Hero image or gallery"], ["digitalFiles", "Buyer download files or released pack version"], ["brandGuide", "Selected merchant brand guide version"]] as const) if (publicationHash(oldValues[key]) !== publicationHash(newValues[key])) result.push(label);
  return result.length ? result : ["Applicable rule set or validation eligibility"];
}
async function historyRow(tx: Prisma.TransactionClient, access: WorkspaceAccess, listingId: string, approvalId: string) {
  await readListingEditorInTransaction(tx, access, listingId);
  const row = await tx.listingPublicationSignoff.findFirst({ where: { workspaceId: access.id, listingId, approvalRequestId: publicationUuid(approvalId, "approvalId") }, include: { approvalRequest: true } });
  if (!row) throw new WorkspaceAccessError(404, "Listing sign-off not found in this workspace.");
  return row;
}
export async function historicalListingPublicationFile(tx: Prisma.TransactionClient, row: StoredSignoff, itemId: string) {
  const snapshot = record(row, "").snapshot, item = snapshot.media.items.find((candidate) => candidate.id === itemId);
  if (!item || !snapshot.media.versionId) throw new WorkspaceAccessError(404, "Image not found in this exact signed-off listing revision.");
  const version = await tx.mediaPackVersion.findFirst({ where: { id: snapshot.media.versionId, workspaceId: row.workspaceId, pack: { listingId: row.listingId, shopId: row.shopId, channel: row.channel } }, select: { revisionId: true } });
  if (!version) throw new WorkspaceAccessError(404, "The signed-off gallery version is unavailable.");
  const source = await tx.mediaPackRevisionItem.findFirst({ where: { workspaceId: row.workspaceId, revisionId: version.revisionId, itemId }, include: { scene: { include: { render: true, decision: true } }, asset: true } });
  const objectKey = source?.scene?.render.outputKey ?? source?.asset?.objectKey, sha256 = source?.scene?.render.outputSha256 ?? source?.asset?.sha256, byteSize = source?.scene?.render.outputByteSize ?? source?.asset?.byteSize, contentType = source?.scene?.render.outputContentType ?? source?.asset?.contentType;
  if (!source || !objectKey || sha256 !== item.checksum || !byteSize || !contentType || source.scene && (source.scene.render.status !== "completed" || source.scene.decision?.decision !== "approved" || source.scene.decision.outputChecksum !== item.checksum || source.scene.decision.settingsHash !== source.scene.settingsHash || source.scene.render.outputWidth !== item.width || source.scene.render.outputHeight !== item.height) || source.asset && (source.asset.status !== "completed" || source.asset.width !== item.width || source.asset.height !== item.height)) throw new WorkspaceAccessError(503, "The exact signed-off image failed its stored proof check.");
  return { objectKey, sha256: item.checksum, byteSize, contentType, filename: `listing-signoff-${row.revision}-${item.position + 1}.${contentType === "image/jpeg" ? "jpg" : "png"}` };
}

const review = reviewListingPublicationInTransaction;
const historicalFile = historicalListingPublicationFile;

export function createListingPublicationService(configuration: { database: PrismaClient; storage?: ArtworkStorage; now?: () => Date }) {
  const { database, storage } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new ListingPublicationValidationError("time", "Use a valid server time."); return at; }
  return {
    get(actor: WorkspaceActor, workspaceId: string, listingId: string) { return withWorkspaceAccess(database, actor, workspaceId, "edit", (tx, access) => review(tx, access, listingId, now())); },
    saveSettings(actor: WorkspaceActor, workspaceId: string, listingId: string, value: unknown) {
      const input = publicationFields(value, ["expectedVersion", "requestKey", "content"]), expectedVersion = publicationInteger(input.expectedVersion, "expectedVersion"), requestKey = publicationUuid(input.requestKey, "requestKey"), content = publicationContent(input.content), requestFingerprint = publicationHash({ expectedVersion, content });
      return withWorkspaceAccess(database, actor, workspaceId, "edit", async (tx, access) => {
        await readListingEditorInTransaction(tx, access, listingId, true);
        const before = await tx.listingPublicationSettings.findUnique({ where: { listingId } });
        if (before?.lastRequestKey === requestKey) { if (before.lastFingerprint !== requestFingerprint) throw new ListingPublicationValidationError("requestKey", "This retry belongs to different publication settings.", 409); return review(tx, access, listingId, now()); }
        if ((before?.version ?? 0) !== expectedVersion) throw new ListingPublicationValidationError("expectedVersion", "These publication settings changed. Refresh before saving.", 409);
        if (publicationHash(before?.content ?? emptyListingPublicationContent) === publicationHash(content)) return review(tx, access, listingId, now());
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now();
        if (before) await tx.listingPublicationSettings.update({ where: { listingId }, data: { content: json(content), version: { increment: 1 }, lastRequestKey: requestKey, lastFingerprint: requestFingerprint, actorId: person.id, actorName: person.name, updatedAt: at } });
        else await tx.listingPublicationSettings.create({ data: { listingId, workspaceId, content: json(content), lastRequestKey: requestKey, lastFingerprint: requestFingerprint, actorId: person.id, actorName: person.name, createdAt: at, updatedAt: at } });
        await tx.listing.update({ where: { id: listingId }, data: { updatedAt: at } });
        return review(tx, access, listingId, at);
      });
    },
    signoff(actor: WorkspaceActor, workspaceId: string, listingId: string, value: unknown) {
      const input = publicationFields(value, ["fingerprint", "requestKey", "note", "reviewedSnapshot"]), requestKey = publicationUuid(input.requestKey, "requestKey"), note = publicationText(input.note ?? "", "note");
      if (typeof input.fingerprint !== "string" || !/^[a-f0-9]{64}$/u.test(input.fingerprint)) throw new ListingPublicationValidationError("fingerprint", "Open the current saved publication review before confirming.");
      const requestFingerprint = publicationHash({ listingId, fingerprint: input.fingerprint, note });
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        await readListingEditorInTransaction(tx, access, listingId, true);
        const existing = await tx.listingPublicationSignoff.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } } });
        if (existing) { if (existing.requestFingerprint !== requestFingerprint) throw new ListingPublicationValidationError("requestKey", "This retry belongs to a different listing sign-off.", 409); return review(tx, access, listingId, now()); }
        const checkedAt = now(), current = await review(tx, access, listingId, checkedAt);
        if (current.fingerprint !== input.fingerprint) throw new ListingPublicationValidationError("fingerprint", "The saved listing changed after this preview opened. Review the updated values and confirm them again.", 409, current, changedFields(input.reviewedSnapshot, current.snapshot));
        if (current.validation.blocking.length) throw new ListingPublicationValidationError("validation", "Resolve the blocking publication issues before signing off this listing.", 400, current);
        if (current.currentApproval) return current;
        const person = await getVerifiedWorkspaceActor(tx, actor), at = checkedAt;
        const last = await tx.listingPublicationSignoff.findFirst({ where: { workspaceId, listingId }, orderBy: { revision: "desc" }, select: { revision: true } }), revision = (last?.revision ?? 0) + 1;
        const approval = await recordListingPublicationApprovalInTransaction(tx, actor, access, { listing: current.detail.listing, revision, fingerprint: current.fingerprint, snapshot: json({ listingRevision: current.snapshot, ruleSet: current.validation.ruleSet, validation: current.validation, fingerprint: current.fingerprint }) as Prisma.InputJsonObject, ruleSetVersion: current.validation.ruleSet.version, note, at });
        await tx.listingPublicationSignoff.create({ data: { workspaceId, listingId, shopId: current.snapshot.destination.shopId!, channel: current.snapshot.destination.channel!, revision, fingerprint: current.fingerprint, ruleSetVersion: current.validation.ruleSet.version, snapshot: json(current.snapshot), validation: json(current.validation), approvalRequestId: approval.id, requestKey, requestFingerprint, actorId: person.id, actorName: person.name, note, createdAt: at } });
        await captureBrandGuideUseInTransaction(tx, { workspaceId, actorId: person.id, actorName: person.name, subjectKind: "listing", subjectId: listingId, subjectVersion: `publication:${revision}`, at });
        return review(tx, access, listingId, at);
      });
    },
    history(actor: WorkspaceActor, workspaceId: string, listingId: string, approvalId: string) { return withWorkspaceAccess(database, actor, workspaceId, "edit", async (tx, access) => { const row = await historyRow(tx, access, listingId, approvalId), current = await review(tx, access, listingId, now()); return record(row, current.validation.blocking.length === 0 && current.detail.listing.status === "draft" ? current.fingerprint : ""); }); },
    async downloadHistoryMedia(actor: WorkspaceActor, workspaceId: string, listingId: string, approvalId: string, itemId: string) {
      const token = await withWorkspaceAccess(database, actor, workspaceId, "edit", async (tx, access) => historicalFile(tx, await historyRow(tx, access, listingId, approvalId), itemId));
      if (!storage) throw new WorkspaceAccessError(503, "Private listing media storage is not configured.");
      const bytes = await storage.read(token.objectKey, token.byteSize);
      if (bytes.length !== token.byteSize || createHash("sha256").update(bytes).digest("hex") !== token.sha256) throw new WorkspaceAccessError(503, "The exact signed-off image failed its byte integrity check.");
      await withWorkspaceAccess(database, actor, workspaceId, "edit", async (tx, access) => { const after = await historicalFile(tx, await historyRow(tx, access, listingId, approvalId), itemId); if (publicationHash(after) !== publicationHash(token)) throw new WorkspaceAccessError(409, "The stored image proof changed while loading. Retry its historical version."); });
      return { bytes, filename: token.filename, contentType: token.contentType, sha256: token.sha256 };
    },
  };
}
