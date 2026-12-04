import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ARTWORK_MAX_BYTES } from "@/lib/artwork/config";
import type { ArtworkStorage } from "@/lib/artwork/storage";
import { readListingDetailInTransaction } from "@/lib/listings/service";
import { assertListingProductActiveForNewWork, retiredProductListingIdsInTransaction } from "@/lib/products/lifecycle";
import { listingEditorFields, listingEditorInteger, listingEditorText, listingEditorUuid } from "@/lib/listings/policy";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { appendGovernanceAudit } from "@/lib/governance/audit";
import { approvedDigitalFile, approvedDigitalOptions, digitalHash, digitalJson, digitalManifestFile, digitalRevisionInclude, findDigitalRevision, manifestRecord, privateDigitalManifestFile, resolveDigitalPackAtPurchase } from "./data";
import { DigitalFilePackError, validateDigitalManifest, type DigitalFilePackDetail, type DigitalPackManifest } from "./policy";

export function createDigitalFilePackService(configuration: { database: PrismaClient; storage?: ArtworkStorage; now?: () => Date }) {
  const { database, storage } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new DigitalFilePackError("time", "Use a valid server time."); return at; }
  async function detail(tx: Prisma.TransactionClient, access: WorkspaceAccess, listingId: string, selected?: string): Promise<DigitalFilePackDetail> {
    const listing = await readListingDetailInTransaction(tx, access, listingId, now());
    const retired = (await retiredProductListingIdsInTransaction(tx, access.id, [listingId])).has(listingId);
    const selectedRow = selected ? await findDigitalRevision(tx, access.id, listingId, selected) : null;
    const selectedShop = selectedRow ? await tx.shop.findFirst({ where: { id: selectedRow.pack.shopId, workspaceId: access.id }, select: { name: true } }) : null;
    const destination = selectedRow ? { shopId: selectedRow.pack.shopId, name: selectedShop?.name ?? null, channel: selectedRow.pack.channel } : { shopId: listing.editor.shopId, name: listing.assessment.shop?.name ?? null, channel: listing.editor.channel };
    const pack = destination.shopId && destination.channel ? await tx.digitalFilePack.findUnique({ where: { workspaceId_listingId_shopId_channel: { workspaceId: access.id, listingId, shopId: destination.shopId, channel: destination.channel } } }) : null;
    const revisions = pack ? await tx.digitalFilePackRevision.findMany({ where: { workspaceId: access.id, packId: pack.id }, include: digitalRevisionInclude, orderBy: [{ number: "desc" }], take: 100 }) : [];
    const current = selectedRow ? manifestRecord(selectedRow) : revisions.length ? manifestRecord(revisions[0]) : null;
    const effective = pack ? await resolveDigitalPackAtPurchase(tx, { workspaceId: access.id, listingId, shopId: pack.shopId, channel: pack.channel, purchaseAt: now() }) : null;
    const options = await approvedDigitalOptions(tx, access.id);
    for (const file of current?.manifest.files ?? []) {
      if (options.some((option) => option.printApprovalId === file.printApprovalId)) continue;
      try { const { objectKey: privateKey, ...option } = await approvedDigitalFile(tx, access.id, file.printApprovalId); void privateKey; options.push(option); }
      catch (error) { if (!(error instanceof DigitalFilePackError)) throw error; }
    }
    return { access, listing: { id: listingId, title: listing.listing.title, type: listing.assessment.product?.type ?? null }, destination, pack: pack ? { id: pack.id, currentRevision: pack.currentRevision } : null, current, effective, history: revisions.map(manifestRecord), options, permissions: { canEdit: !retired && access.role !== "reviewer" && listing.assessment.product?.type === "digital", canRelease: !retired && access.role === "owner" && listing.assessment.product?.type === "digital", blockedReason: retired ? "This product is retired. Existing released files and purchase history remain available; new pack revisions and releases are blocked." : null } };
  }
  async function selectedContext(tx: Prisma.TransactionClient, access: WorkspaceAccess, listingId: string, shopId: string, channel: string) {
    const current = await readListingDetailInTransaction(tx, access, listingId, now());
    if (current.assessment.product?.type !== "digital") throw new DigitalFilePackError("product", "Link a digital product to this listing before preparing a digital file pack.", 409);
    if (current.editor.shopId !== shopId || current.editor.channel !== channel || !current.assessment.shop || current.assessment.shop.id !== shopId) throw new DigitalFilePackError("destination", "The selected shop or channel changed. Reopen this listing's current destination before saving its files.", 409);
    const shop = await tx.shop.findFirst({ where: { id: shopId, workspaceId: access.id }, select: { id: true } });
    if (!shop) throw new DigitalFilePackError("shopId", "Choose a shop in this workspace.", 404);
    return current;
  }
  return {
    get(actor: WorkspaceActor, workspaceId: string, listingId: string) { return withWorkspaceAccess(database, actor, workspaceId, "artwork:read", (tx, access) => detail(tx, access, listingId)); },
    save(actor: WorkspaceActor, workspaceId: string, listingId: string, value: unknown) {
      const input = listingEditorFields(value, ["expectedVersion", "shopId", "channel", "files", "requestKey"]), expectedVersion = listingEditorInteger(input.expectedVersion, "expectedVersion"), shopId = listingEditorText(input.shopId, "shopId", 200), channel = listingEditorText(input.channel, "channel", 40), requestKey = listingEditorUuid(input.requestKey, "requestKey");
      if (!Array.isArray(input.files) || input.files.length > 20) throw new DigitalFilePackError("files", "Save at most 20 file choices in a draft; release permits no more than the selected channel's limit.");
      const files = input.files.map((value) => { const file = listingEditorFields(value, ["printApprovalId", "filename"]); return { printApprovalId: listingEditorUuid(file.printApprovalId, "printApprovalId"), filename: listingEditorText(file.filename ?? "", "filename", 300, true) }; });
      const requestFingerprint = digitalHash({ listingId, expectedVersion, shopId, channel, files });
      return withWorkspaceAccess(database, actor, workspaceId, "artwork:upload", async (tx, access) => {
        await selectedContext(tx, access, listingId, shopId, channel);
        const previous = await tx.digitalFilePackRevision.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } }, include: digitalRevisionInclude });
        if (previous) { if (previous.requestFingerprint !== requestFingerprint || previous.pack.listingId !== listingId || previous.actorId !== actor.id) throw new DigitalFilePackError("requestKey", "This save key belongs to another digital pack revision.", 409); return detail(tx, access, listingId); }
        const pack = await tx.digitalFilePack.findUnique({ where: { workspaceId_listingId_shopId_channel: { workspaceId, listingId, shopId, channel } } });
        if ((pack?.currentRevision ?? 0) !== expectedVersion) throw new DigitalFilePackError("expectedVersion", "This pack changed in another tab. Reopen the latest files before saving.", 409);
        const approved = [];
        for (const file of files) approved.push(digitalManifestFile(await approvedDigitalFile(tx, workspaceId, file.printApprovalId), randomUUID(), file.filename));
        const manifest: DigitalPackManifest = { schemaVersion: 1, listingId, shopId, channel, files: approved };
        if (pack) {
          const old = await tx.digitalFilePackRevision.findUniqueOrThrow({ where: { packId_number: { packId: pack.id, number: pack.currentRevision } }, include: digitalRevisionInclude });
          const withoutIds = (row: DigitalPackManifest) => ({ ...row, files: row.files.map(({ id, ...file }) => { void id; return file; }) });
          if (digitalHash(withoutIds(manifestRecord(old).manifest)) === digitalHash(withoutIds(manifest))) return detail(tx, access, listingId);
        }
        await assertListingProductActiveForNewWork(tx, workspaceId, listingId);
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now(), number = (pack?.currentRevision ?? 0) + 1;
        const savedPack = pack ? await tx.digitalFilePack.update({ where: { id: pack.id }, data: { currentRevision: number, updatedAt: at } }) : await tx.digitalFilePack.create({ data: { workspaceId, listingId, shopId, channel, currentRevision: number, createdAt: at, updatedAt: at } });
        const revision = await tx.digitalFilePackRevision.create({ data: { workspaceId, packId: savedPack.id, number, manifest: digitalJson(manifest), fingerprint: digitalHash(manifest), requestKey, requestFingerprint, actorId: person.id, actorName: person.name, createdAt: at } });
        if (manifest.files.length) await tx.digitalFilePackItem.createMany({ data: manifest.files.map((file) => ({ id: file.id, workspaceId, revisionId: revision.id, printApprovalId: file.printApprovalId, renderId: file.renderId })) });
        await appendGovernanceAudit(tx, { workspaceId, actor: person, action: "digital_pack_saved", subjectType: "digital_file_pack", subjectId: savedPack.id, version: revision.id, outcome: "confirmed", at, requestKey });
        return detail(tx, access, listingId);
      });
    },
    async release(actor: WorkspaceActor, workspaceId: string, listingId: string, value: unknown) {
      const input = listingEditorFields(value, ["revisionId", "fingerprint", "requestKey", "confirmed"]), revisionId = listingEditorUuid(input.revisionId, "revisionId"), requestKey = listingEditorUuid(input.requestKey, "requestKey");
      if (input.confirmed !== true) throw new DigitalFilePackError("confirmed", "Explicitly confirm the exact buyer-facing file manifest before release.");
      const prepared = await withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const row = await findDigitalRevision(tx, workspaceId, listingId, revisionId), record = manifestRecord(row);
        if (record.fingerprint !== input.fingerprint) throw new DigitalFilePackError("fingerprint", "This pack differs from the reviewed manifest. Reopen its latest revision.", 409);
        await selectedContext(tx, access, listingId, row.pack.shopId, row.pack.channel);
        if (row.releasedAt) return { released: true as const };
        await assertListingProductActiveForNewWork(tx, workspaceId, listingId);
        if (row.pack.currentRevision !== row.number) throw new DigitalFilePackError("revisionId", "A newer draft pack exists. Review the current draft before release.", 409);
        const validation = validateDigitalManifest(record.manifest);
        if (!validation.valid) throw new DigitalFilePackError("files", "Resolve the named digital file issues before release.", 400, validation.issues);
        const files = [];
        for (const file of record.manifest.files) files.push(await privateDigitalManifestFile(tx, workspaceId, record.manifest, file.id));
        return { released: false as const, files };
      });
      if (!prepared.released) {
        if (!storage) throw new WorkspaceAccessError(503, "Private storage is unavailable; this pack has not been released.");
        for (const file of prepared.files) {
          try { const bytes = await storage.read(file.objectKey, ARTWORK_MAX_BYTES); if (bytes.length !== file.byteSize || createHash("sha256").update(bytes).digest("hex") !== file.checksum) throw new Error(); }
          catch { throw new WorkspaceAccessError(503, "A private pack file could not be verified. Its previous release remains effective; retry after restoring the exact file."); }
        }
      }
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const row = await findDigitalRevision(tx, workspaceId, listingId, revisionId);
        if (row.fingerprint !== input.fingerprint) throw new DigitalFilePackError("fingerprint", "The reviewed digital pack changed.", 409);
        const used = await tx.digitalFilePackRevision.findUnique({ where: { workspaceId_releaseRequestKey: { workspaceId, releaseRequestKey: requestKey } } });
        if (used && used.id !== revisionId) throw new DigitalFilePackError("requestKey", "This release key belongs to another exact pack revision.", 409);
        if (row.releasedAt) return detail(tx, access, listingId);
        await selectedContext(tx, access, listingId, row.pack.shopId, row.pack.channel);
        await assertListingProductActiveForNewWork(tx, workspaceId, listingId);
        if (row.pack.currentRevision !== row.number) throw new DigitalFilePackError("revisionId", "A newer digital file draft exists. Review it before release.", 409);
        const record = manifestRecord(row), validation = validateDigitalManifest(record.manifest);
        if (!validation.valid) throw new DigitalFilePackError("files", "Resolve the named digital file issues before release.", 400, validation.issues);
        for (const file of record.manifest.files) await privateDigitalManifestFile(tx, workspaceId, record.manifest, file.id);
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now();
        const latest = await tx.digitalFilePackRevision.findFirst({ where: { packId: row.packId, releasedAt: { not: null } }, orderBy: { releasedAt: "desc" }, select: { releasedAt: true } });
        if (at < row.createdAt || latest?.releasedAt && at <= latest.releasedAt) throw new DigitalFilePackError("time", "A new release must be later than the previous release and cannot predate its draft. Retry after the server clock advances; the existing purchase-time version remains effective.", 409);
        await tx.digitalFilePackRevision.update({ where: { id: row.id }, data: { releasedAt: at, releaseActorId: person.id, releaseActorName: person.name, releaseRequestKey: requestKey } });
        await appendGovernanceAudit(tx, { workspaceId, actor: person, action: "digital_pack_released", subjectType: "digital_file_pack", subjectId: row.packId, version: row.id, outcome: "confirmed", at, requestKey });
        return detail(tx, access, listingId);
      });
    },
    version(actor: WorkspaceActor, workspaceId: string, listingId: string, revisionId: string) { return withWorkspaceAccess(database, actor, workspaceId, "artwork:read", (tx, access) => detail(tx, access, listingId, listingEditorUuid(revisionId, "revisionId"))); },
    async download(actor: WorkspaceActor, workspaceId: string, listingId: string, revisionId: string, itemId: string) {
      const file = await withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async (tx) => { const row = await findDigitalRevision(tx, workspaceId, listingId, listingEditorUuid(revisionId, "revisionId")); return privateDigitalManifestFile(tx, workspaceId, manifestRecord(row).manifest, listingEditorUuid(itemId, "itemId")); });
      if (!storage) throw new WorkspaceAccessError(503, "Private storage is unavailable.");
      let bytes: Buffer;
      try { bytes = await storage.read(file.objectKey, ARTWORK_MAX_BYTES); if (bytes.length !== file.byteSize || createHash("sha256").update(bytes).digest("hex") !== file.checksum) throw new Error(); }
      catch { throw new WorkspaceAccessError(503, "The exact private digital file could not be verified. Retry later."); }
      await withWorkspaceAccess(database, actor, workspaceId, "artwork:read", async () => undefined);
      return { bytes, filename: file.filename, contentType: file.contentType, sha256: file.checksum };
    },
  };
}
