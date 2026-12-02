import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { listingEditorStateFromRow, readListingEditorInTransaction } from "@/lib/listings/service";
import type { ListingEditorRecord } from "@/lib/listings/policy";
import {
  LISTING_PROFILE_FIELDS, ListingProfileValidationError, profileFields, profileHash, profileId, profileInput, profileInteger, profileName, profileSelection, profileUuid, profileValueBlank,
  type ListingProfileApplicationRecord, type ListingProfileApplyResult, type ListingProfileCandidate, type ListingProfileDetail, type ListingProfileAffectedDraft, type ListingProfileListing, type ListingProfileListingRecord, type ListingProfilePreview, type ListingProfileSummary, type ListingProfileValues, type ListingProfileVersionRecord,
} from "@/lib/listing-profiles/policy";

const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
function summary(row: Prisma.ListingProfileGetPayload<object>): ListingProfileSummary { return { id: row.id, name: row.name, currentVersion: row.currentVersion, createdAt: row.createdAt, updatedAt: row.updatedAt }; }
function listingRecord(row: { id: string; title: string; titleVersion: number; status: string; updatedAt: Date }): ListingProfileListingRecord { return { id: row.id, title: row.title, titleVersion: row.titleVersion, status: row.status, updatedAt: row.updatedAt }; }
function versionRecord(row: Prisma.ListingProfileVersionGetPayload<object>): ListingProfileVersionRecord {
  const fields = profileFields(row.fields);
  if (profileHash({ name: row.name, fields }) !== row.snapshotHash) throw new WorkspaceAccessError(503, "This profile version failed its integrity check.");
  return { id: row.id, number: row.number, name: row.name, fields, actorId: row.actorId, actorName: row.actorName, createdAt: row.createdAt };
}
type ApplicationRow = Prisma.ListingProfileApplicationGetPayload<{ include: { version: { select: { number: true } } } }>;
function applicationRecord(row: ApplicationRow): ListingProfileApplicationRecord { return { id: row.id, profileId: row.profileId, versionId: row.versionId, version: row.version.number, listingId: row.listingId, editorVersion: row.editorVersion, fields: row.fields as ListingProfileApplicationRecord["fields"], before: row.before as ListingProfileValues, after: row.after as ListingProfileValues, actorId: row.actorId, actorName: row.actorName, createdAt: row.createdAt }; }
async function profile(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
  const row = await tx.listingProfile.findFirst({ where: { id: profileUuid(id, "profileId"), workspaceId }, include: { versions: { orderBy: { number: "desc" } } } });
  if (!row) throw new WorkspaceAccessError(404, "Listing profile not found in this workspace.");
  const current = row.versions.find((version) => version.number === row.currentVersion);
  if (!current) throw new WorkspaceAccessError(503, "This listing profile has no retrievable current version.");
  return { row, current: versionRecord(current), versions: row.versions.map(versionRecord) };
}
async function profiles(tx: Prisma.TransactionClient, workspaceId: string) { return (await tx.listingProfile.findMany({ where: { workspaceId }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }] })).map(summary); }
async function detail(tx: Prisma.TransactionClient, access: WorkspaceAccess, id: string): Promise<ListingProfileDetail> {
  const source = await profile(tx, access.id, id);
  const applications = await tx.listingProfileApplication.findMany({ where: { workspaceId: access.id, profileId: source.row.id, listing: { status: "draft" } }, orderBy: [{ editorVersion: "desc" }, { createdAt: "desc" }, { id: "desc" }], include: { version: { select: { number: true } }, listing: { select: { title: true, status: true } } } });
  const affected = new Map<string, ListingProfileAffectedDraft>();
  for (const application of applications) {
    let draft = affected.get(application.listingId);
    if (!draft) { draft = { listingId: application.listingId, title: application.listing.title, status: application.listing.status, versionId: application.versionId, version: application.version.number, currentVersion: source.row.currentVersion, earlierVersion: false, fields: [], fieldVersions: [], earlierFields: [], actorName: application.actorName, appliedAt: application.createdAt }; affected.set(application.listingId, draft); }
    for (const field of application.fields as ListingProfileApplicationRecord["fields"]) {
      if (draft.fields.includes(field)) continue;
      draft.fields.push(field); draft.fieldVersions.push({ field, version: application.version.number, versionId: application.versionId, appliedAt: application.createdAt, actorName: application.actorName });
      if (application.version.number < source.row.currentVersion) { draft.earlierVersion = true; draft.earlierFields.push(field); }
    }
  }
  return { access, profile: summary(source.row), current: source.current, versions: source.versions, affectedDrafts: [...affected.values()] };
}
async function preview(tx: Prisma.TransactionClient, access: WorkspaceAccess, id: string, listingId: string): Promise<ListingProfilePreview> {
  const source = await profile(tx, access.id, id), row = await readListingEditorInTransaction(tx, access, profileId(listingId, "listingId"), true), editor = listingEditorStateFromRow(row);
  const candidates = LISTING_PROFILE_FIELDS.map((field): ListingProfileCandidate => {
    const included = Object.hasOwn(source.current.fields, field), proposed = source.current.fields[field] ?? null, current = editor[field];
    const blank = included && profileValueBlank(proposed), changed = included && profileHash(current) !== profileHash(proposed);
    return { field, current, proposed, included, blank, changed, applicable: included && !blank && changed };
  });
  const fingerprint = profileHash({ profileId: source.row.id, currentVersion: source.row.currentVersion, versionId: source.current.id, version: { name: source.current.name, fields: source.current.fields }, listing: listingRecord(row), editor });
  return { access, profile: summary(source.row), version: source.current, listing: listingRecord(row), editorVersion: editor.version, candidates, fingerprint };
}
function editorCreateData(editor: ListingEditorRecord) { return { productId: editor.productId, shopId: editor.shopId, channel: editor.channel, market: editor.market, currency: editor.currency, description: editor.description, tags: json(editor.tags), variants: json(editor.variants), mediaPackVersionId: editor.mediaPackVersionId }; }

export function createListingProfileService(configuration: { database: PrismaClient; now?: () => Date }) {
  const { database } = configuration;
  function now() { const at = new Date((configuration.now?.() ?? new Date()).getTime()); if (!Number.isFinite(at.getTime())) throw new ListingProfileValidationError("time", "Use a valid server time."); return at; }
  return {
    list(actor: WorkspaceActor, workspaceId: string) { return withWorkspaceAccess(database, actor, workspaceId, "edit", async (tx, access) => ({ access, profiles: await profiles(tx, workspaceId) })); },
    get(actor: WorkspaceActor, workspaceId: string, id: string) { return withWorkspaceAccess(database, actor, workspaceId, "edit", (tx, access) => detail(tx, access, id)); },
    create(actor: WorkspaceActor, workspaceId: string, value: unknown): Promise<ListingProfileDetail> {
      const input = profileInput(value, ["name", "fields", "requestKey"]), name = profileName(input.name), fields = profileFields(input.fields), requestKey = profileUuid(input.requestKey, "requestKey"), fingerprint = profileHash({ name, fields });
      return withWorkspaceAccess(database, actor, workspaceId, "edit", async (tx, access) => {
        const previous = await tx.listingProfile.findUnique({ where: { workspaceId_createRequestKey: { workspaceId, createRequestKey: requestKey } } });
        if (previous) { if (previous.createFingerprint !== fingerprint) throw new ListingProfileValidationError("requestKey", "This request already created a different listing profile.", 409); return detail(tx, access, previous.id); }
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now();
        const created = await tx.listingProfile.create({ data: { workspaceId, name, createRequestKey: requestKey, createFingerprint: fingerprint, actorId: person.id, actorName: person.name, createdAt: at, updatedAt: at } });
        await tx.listingProfileVersion.create({ data: { workspaceId, profileId: created.id, number: 1, name, fields: json(fields), snapshotHash: profileHash({ name, fields }), requestKey, fingerprint, actorId: person.id, actorName: person.name, createdAt: at } });
        return detail(tx, access, created.id);
      });
    },
    revise(actor: WorkspaceActor, workspaceId: string, id: string, value: unknown): Promise<ListingProfileDetail> {
      const input = profileInput(value, ["name", "fields", "expectedVersion", "requestKey"]), name = profileName(input.name), fields = profileFields(input.fields), expectedVersion = profileInteger(input.expectedVersion, "expectedVersion"), requestKey = profileUuid(input.requestKey, "requestKey"), fingerprint = profileHash({ name, fields, expectedVersion });
      return withWorkspaceAccess(database, actor, workspaceId, "edit", async (tx, access) => {
        const source = await profile(tx, workspaceId, id), previous = await tx.listingProfileVersion.findUnique({ where: { profileId_requestKey: { profileId: source.row.id, requestKey } } });
        if (previous) { if (previous.fingerprint !== fingerprint) throw new ListingProfileValidationError("requestKey", "This retry belongs to different profile changes.", 409); return detail(tx, access, id); }
        if (source.row.currentVersion !== expectedVersion) throw new ListingProfileValidationError("expectedVersion", "This profile changed. Refresh before saving a revision.", 409);
        if (profileHash({ name, fields }) === profileHash({ name: source.current.name, fields: source.current.fields })) return detail(tx, access, id);
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now(), number = source.row.currentVersion + 1;
        await tx.listingProfile.update({ where: { id: source.row.id }, data: { name, currentVersion: number, updatedAt: at } });
        await tx.listingProfileVersion.create({ data: { workspaceId, profileId: source.row.id, number, name, fields: json(fields), snapshotHash: profileHash({ name, fields }), requestKey, fingerprint, actorId: person.id, actorName: person.name, createdAt: at } });
        return detail(tx, access, id);
      });
    },
    listing(actor: WorkspaceActor, workspaceId: string, listingId: string): Promise<ListingProfileListing> {
      return withWorkspaceAccess(database, actor, workspaceId, "edit", async (tx, access) => {
        const row = await readListingEditorInTransaction(tx, access, profileId(listingId, "listingId"), true);
        const applications = await tx.listingProfileApplication.findMany({ where: { workspaceId, listingId }, orderBy: [{ editorVersion: "desc" }, { createdAt: "desc" }, { id: "desc" }], include: { version: { select: { number: true } } } });
        return { access, listing: listingRecord(row), profiles: await profiles(tx, workspaceId), applications: applications.map(applicationRecord) };
      });
    },
    preview(actor: WorkspaceActor, workspaceId: string, id: string, listingId: string) { return withWorkspaceAccess(database, actor, workspaceId, "edit", (tx, access) => preview(tx, access, id, listingId)); },
    apply(actor: WorkspaceActor, workspaceId: string, id: string, listingId: string, value: unknown): Promise<ListingProfileApplyResult> {
      const input = profileInput(value, ["versionId", "expectedEditorVersion", "expectedTitleVersion", "previewFingerprint", "fields", "requestKey"]), versionId = profileUuid(input.versionId, "versionId"), expectedEditorVersion = profileInteger(input.expectedEditorVersion, "expectedEditorVersion", 0), expectedTitleVersion = profileInteger(input.expectedTitleVersion, "expectedTitleVersion"), selected = profileSelection(input.fields), requestKey = profileUuid(input.requestKey, "requestKey");
      if (typeof input.previewFingerprint !== "string" || !/^[a-f0-9]{64}$/u.test(input.previewFingerprint)) throw new ListingProfileValidationError("previewFingerprint", "Open a current profile comparison before confirming changes.");
      const fingerprint = profileHash({ profileId: id, listingId, versionId, expectedEditorVersion, expectedTitleVersion, previewFingerprint: input.previewFingerprint, fields: selected });
      return withWorkspaceAccess(database, actor, workspaceId, "edit", async (tx, access) => {
        const row = await readListingEditorInTransaction(tx, access, profileId(listingId, "listingId"), true);
        const existing = await tx.listingProfileApplication.findUnique({ where: { workspaceId_requestKey: { workspaceId, requestKey } }, include: { version: { select: { number: true } } } });
        if (existing) { if (existing.fingerprint !== fingerprint) throw new ListingProfileValidationError("requestKey", "This retry belongs to a different profile application.", 409); return { access, application: applicationRecord(existing), listing: listingRecord(row), editorVersion: existing.editorVersion }; }
        const comparison = await preview(tx, access, id, listingId);
        if (comparison.version.id !== versionId || comparison.editorVersion !== expectedEditorVersion || comparison.listing.titleVersion !== expectedTitleVersion || comparison.fingerprint !== input.previewFingerprint) throw new ListingProfileValidationError("previewFingerprint", "The draft or profile changed. Reopen the comparison to review the latest values.", 409);
        const before: ListingProfileValues = {}, after: ListingProfileValues = {};
        for (const field of selected) {
          const candidate = comparison.candidates.find((candidate) => candidate.field === field);
          if (!candidate?.applicable) throw new ListingProfileValidationError("fields", `${field} is omitted, blank or unchanged. Choose only the changes shown as applicable.`);
          before[field] = candidate.current; after[field] = candidate.proposed;
        }
        const person = await getVerifiedWorkspaceActor(tx, actor), at = now(), editor = listingEditorStateFromRow(row);
        const editorVersion = editor.version + 1;
        // Keep every unselected stored value byte-for-byte. In particular, do
        // not materialise pricing sources or sync catalogue links here.
        const patch: Prisma.ListingEditorStateUncheckedUpdateInput = { version: { increment: 1 }, actorId: person.id, actorName: person.name, updatedAt: at };
        for (const field of selected) { if (field === "tags") patch.tags = json(after.tags); else if (field === "description") patch.description = after.description as string; else if (field === "channel") patch.channel = after.channel as string; else if (field === "market") patch.market = after.market as string; else patch.currency = after.currency as string; }
        if (row.editorState) await tx.listingEditorState.update({ where: { listingId: row.id }, data: patch });
        else {
          const first = editorCreateData(editor);
          for (const field of selected) { if (field === "tags") first.tags = json(after.tags); else if (field === "description") first.description = after.description as string; else if (field === "channel") first.channel = after.channel as ListingEditorRecord["channel"]; else if (field === "market") first.market = after.market as string; else first.currency = after.currency as ListingEditorRecord["currency"]; }
          await tx.listingEditorState.create({ data: { workspaceId, listingId: row.id, ...first, version: 1, actorId: person.id, actorName: person.name, createdAt: at, updatedAt: at } });
        }
        const updated = await tx.listing.update({ where: { id: row.id }, data: { updatedAt: at } });
        const application = await tx.listingProfileApplication.create({ data: { workspaceId, profileId: id, versionId, listingId, editorVersion, fields: json(selected), before: json(before), after: json(after), requestKey, fingerprint, actorId: person.id, actorName: person.name, createdAt: at }, include: { version: { select: { number: true } } } });
        return { access, application: applicationRecord(application), listing: listingRecord(updated), editorVersion };
      });
    },
  };
}
