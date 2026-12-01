import "server-only";

import type { Prisma, PrismaClient, ShopChecklistItem } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceAccess, type WorkspaceActor } from "@/lib/workspaces/access";
import { SHOP_CHECKLIST_ITEMS, SHOP_CHECKLIST_DETAIL_FIELDS, ShopChecklistPolicyError, normalizeShopChecklistDetails, normalizeShopChecklistMarket, optionalShopChecklistText, safeShopChecklistUrl, shopChecklistDefinition, shopChecklistMarketLabel, shopChecklistText, validateCompletedShopChecklistDetails, type ShopChecklistDetails } from "@/lib/workspaces/shop-checklist-policy";
import { TaskPolicyError, taskToday, validateTaskDate } from "@/lib/workspaces/task-policy";

const decisionSelect = { decision: true, comments: true, actorId: true, actorName: true, createdAt: true } as const;
const versionInclude = { decision: { select: decisionSelect } } as const;
type StoredVersion = Prisma.ShopChecklistVersionGetPayload<{ include: typeof versionInclude }>;
export type ShopChecklistReviewStatus = "pending" | "accepted" | "changes_requested" | "superseded";
export type ShopChecklistDisposition = "completed" | "not_applicable";
export type ShopChecklistSnapshot = {
  shop: { id: string; name: string }; market: { code: string; label: string }; sourceId: string; title: string;
  details: ShopChecklistDetails; externalService: string | null; externalUrl: string | null;
};
export type ShopChecklistReviewVersion = {
  version: number; sourceRevision: number; status: ShopChecklistReviewStatus; reviewer: { id: string; name: string };
  snapshot: ShopChecklistSnapshot;
  merchant: { disposition: ShopChecklistDisposition; completionDate: string; evidenceReference: string | null; notApplicableReason: string | null; actorId: string; actorName: string; recordedAt: Date };
  decision: ({ decision: "accepted" | "changes_requested" } & Omit<NonNullable<StoredVersion["decision"]>, "decision">) | null;
};
export type ShopChecklistSummary = {
  id: string; sourceId: string; title: string; revision: number;
  reviewStatus: "draft" | ShopChecklistReviewStatus; merchantDisposition: ShopChecklistDisposition | null; completionDate: string | null;
  reviewer: { id: string; name: string } | null; reviewerUnavailable: boolean; nextActorName: string; currentAcceptedVersion: number | null; latestVersion: number | null;
};

function fields(input: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Object.keys(input).some((key) => !allowed.includes(key))) throw new WorkspaceAccessError(400, "Provide only the supported fields for this shop checklist action.");
  return input as Record<string, unknown>;
}
function integer(value: unknown, label: string) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647) throw new WorkspaceAccessError(400, `Provide a valid ${label}.`);
  return value;
}
function page(value: unknown) {
  const current = typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value ?? 1;
  if (typeof current !== "number" || !Number.isSafeInteger(current) || current < 1 || current > 1_000_000) throw new WorkspaceAccessError(400, "Choose a valid history page.");
  return current;
}
function policy<T>(callback: () => T): T {
  try { return callback(); } catch (error) { if (error instanceof ShopChecklistPolicyError || error instanceof TaskPolicyError) throw new WorkspaceAccessError(400, error.message); throw error; }
}
function text(value: unknown, label: string, max?: number) { return policy(() => shopChecklistText(value, label, max)); }
function optionalText(value: unknown, label: string, max?: number) { return policy(() => optionalShopChecklistText(value, label, max)); }
function details(sourceId: string, input: unknown) { return policy(() => normalizeShopChecklistDetails(sourceId, input)); }
function market(value: unknown) { const code = policy(() => normalizeShopChecklistMarket(value)); return { code, label: shopChecklistMarketLabel(code) }; }
function cloneJson<T>(value: unknown): T { return JSON.parse(JSON.stringify(value)) as T; }
function checkRevision(item: ShopChecklistItem, value: unknown) {
  if (integer(value, "checklist revision") !== item.revision) throw new WorkspaceAccessError(409, `This checklist item changed. Current revision: ${item.revision}. Refresh before saving.`);
}
function versionRecord(row: StoredVersion): ShopChecklistReviewVersion {
  return {
    version: row.version, sourceRevision: row.sourceRevision, status: row.status as ShopChecklistReviewStatus,
    reviewer: { id: row.reviewerId, name: row.reviewerName }, snapshot: cloneJson<ShopChecklistSnapshot>(row.snapshot),
    merchant: { disposition: row.disposition as ShopChecklistDisposition, completionDate: row.completionDate.toISOString().slice(0, 10), evidenceReference: row.evidenceReference, notApplicableReason: row.notApplicableReason, actorId: row.actorId, actorName: row.actorName, recordedAt: row.recordedAt },
    decision: row.decision ? { ...row.decision, decision: row.decision.decision as "accepted" | "changes_requested" } : null,
  };
}
function itemHeader(row: ShopChecklistItem) {
  return { id: row.id, sourceId: row.sourceId, title: shopChecklistDefinition(row.sourceId).title, revision: row.revision, details: details(row.sourceId, row.details), externalService: row.externalService, externalUrl: row.externalUrl, reviewer: row.reviewerId && row.reviewerName ? { id: row.reviewerId, name: row.reviewerName } : null, updatedAt: row.updatedAt };
}
function summary(row: ShopChecklistItem, latest: Pick<StoredVersion, "sourceRevision" | "status" | "disposition" | "completionDate" | "version"> | null, ownerName: string, eligibleReviewers: ReadonlySet<string>): ShopChecklistSummary {
  const current = latest?.sourceRevision === row.revision;
  const reviewStatus = current ? latest.status as ShopChecklistReviewStatus : "draft";
  const reviewerUnavailable = reviewStatus !== "accepted" && row.reviewerId !== null && !eligibleReviewers.has(row.reviewerId);
  return {
    id: row.id, sourceId: row.sourceId, title: shopChecklistDefinition(row.sourceId).title, revision: row.revision, reviewStatus,
    merchantDisposition: current ? latest.disposition as ShopChecklistDisposition : null, completionDate: current ? latest.completionDate.toISOString().slice(0, 10) : null,
    reviewer: row.reviewerId && row.reviewerName ? { id: row.reviewerId, name: row.reviewerName } : null,
    reviewerUnavailable, nextActorName: reviewStatus === "pending" && !reviewerUnavailable ? row.reviewerName ?? ownerName : reviewStatus === "accepted" ? "No action outstanding" : ownerName,
    currentAcceptedVersion: row.currentAcceptedVersion, latestVersion: latest?.version ?? null,
  };
}
async function readShop(transaction: Prisma.TransactionClient, workspaceId: string, shopId: string) {
  if (typeof shopId !== "string" || !shopId || shopId.length > 200) throw new WorkspaceAccessError(404, "Shop not found.");
  const shop = await transaction.shop.findFirst({ where: { id: shopId, workspaceId }, select: { id: true, name: true } });
  if (!shop) throw new WorkspaceAccessError(404, "Shop not found.");
  return shop;
}
async function readItem(transaction: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, shopId: string, itemId: string) {
  if (typeof itemId !== "string" || !itemId || itemId.length > 200) throw new WorkspaceAccessError(404, "Checklist item not found.");
  const item = await transaction.shopChecklistItem.findFirst({ where: { id: itemId, shopId, workspaceId: access.id } });
  if (!item) throw new WorkspaceAccessError(404, "Checklist item not found.");
  if (access.role === "reviewer" && item.reviewerId !== actor.id) throw new WorkspaceAccessError(403, "You are not assigned to review this shop checklist item.");
  return item;
}
async function reviewerChoices(transaction: Prisma.TransactionClient, access: WorkspaceAccess) {
  const people = await transaction.user.findMany({ where: { emailVerified: true, banned: false, OR: [{ id: access.ownerId, role: "seller" }, { role: { in: ["seller", "admin"] }, workspaceMemberships: { some: { workspaceId: access.id, role: "reviewer" } } }] }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
  return people.map((person) => ({ ...person, role: person.id === access.ownerId ? "owner" as const : "reviewer" as const }));
}
async function chooseReviewer(transaction: Prisma.TransactionClient, access: WorkspaceAccess, value: unknown) {
  const id = optionalText(value, "Reviewer", 200);
  if (id === null) return null;
  const candidate = (await reviewerChoices(transaction, access)).find((person) => person.id === id);
  if (!candidate) throw new WorkspaceAccessError(400, "Choose the verified workspace owner or a current verified Reviewer for this item.");
  return candidate;
}
async function event(transaction: Prisma.TransactionClient, itemId: string, actor: { id: string; name: string }, name: string, details: Prisma.InputJsonObject, at: Date, version: number | null = null) {
  await transaction.shopChecklistEvent.create({ data: { itemId, version, event: name, actorId: actor.id, actorName: actor.name, details, createdAt: at } });
}
async function materialEdit(transaction: Prisma.TransactionClient, item: ShopChecklistItem, actor: { id: string; name: string }, name: string, at: Date) {
  const pending = await transaction.shopChecklistVersion.findMany({ where: { itemId: item.id, status: "pending" }, select: { version: true } });
  for (const version of pending) {
    await transaction.shopChecklistVersion.update({ where: { itemId_version: { itemId: item.id, version: version.version } }, data: { status: "superseded" } });
    await event(transaction, item.id, actor, "superseded", { nextRevision: item.revision + 1 }, at, version.version);
  }
  const updated = await transaction.shopChecklistItem.update({ where: { id: item.id }, data: { revision: { increment: 1 }, updatedAt: at } });
  await event(transaction, item.id, actor, name, { revision: updated.revision }, at);
  return updated;
}
const latestSelect = { sourceRevision: true, status: true, disposition: true, completionDate: true, version: true } as const;
function canDecide(access: WorkspaceAccess, actor: WorkspaceActor, item: ShopChecklistItem, version: StoredVersion | null) {
  return Boolean(version?.status === "pending" && version.sourceRevision === item.revision && item.reviewerId === actor.id && version.reviewerId === actor.id && ["owner", "reviewer"].includes(access.role));
}

export function createShopChecklistService(config: { database: PrismaClient; now?: () => Date }) {
  const { database } = config;
  const clock = config.now ?? (() => new Date());
  function now() { const at = new Date(clock().getTime()); if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server timestamp is required."); return at; }
  return {
    list(actor: WorkspaceActor, workspaceId: string) {
      return withWorkspaceAccess(database, actor, workspaceId, "shop-checklists:read", async (transaction, access) => {
        const owner = await transaction.user.findUniqueOrThrow({ where: { id: access.ownerId }, select: { name: true } });
        if (access.role === "reviewer") {
          const items = await transaction.shopChecklistItem.findMany({ where: { workspaceId, reviewerId: actor.id }, include: { checklist: { select: { marketLabel: true, shop: { select: { id: true, name: true } } } }, versions: { orderBy: { version: "desc" }, take: 1, select: latestSelect } }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 100 });
          return { access, shops: [], assignments: items.map((item) => ({ ...summary(item, item.versions[0] ?? null, owner.name, new Set([actor.id])), shopId: item.shopId, shopName: item.checklist.shop.name, market: { code: item.market, label: item.checklist.marketLabel } })) };
        }
        const eligibleReviewers = new Set((await reviewerChoices(transaction, access)).map((person) => person.id));
        const shops = await transaction.shop.findMany({ where: { workspaceId }, select: { id: true, name: true, checklists: { orderBy: { market: "asc" }, select: { market: true, marketLabel: true, items: { include: { versions: { orderBy: { version: "desc" }, take: 1, select: latestSelect } } } } } }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 100 });
        return { access, shops: shops.map((shop) => ({ id: shop.id, name: shop.name, markets: shop.checklists.map((checklist) => { const items = checklist.items.map((item) => summary(item, item.versions[0] ?? null, owner.name, eligibleReviewers)); return { market: checklist.market, label: checklist.marketLabel, total: items.length, outstanding: items.filter((item) => item.reviewStatus !== "accepted").length, awaitingReview: items.filter((item) => item.reviewStatus === "pending").length }; }) })), assignments: [] };
      });
    },
    initialize(actor: WorkspaceActor, workspaceId: string, shopId: string, input: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "shop-checklists:manage", async (transaction) => {
        const shop = await readShop(transaction, workspaceId, shopId); const data = fields(input, ["market"]); const selected = market(data.market);
        let checklist = await transaction.shopChecklist.findUnique({ where: { shopId_market: { shopId, market: selected.code } } });
        if (!checklist) {
          const at = now(); const person = await getVerifiedWorkspaceActor(transaction, actor);
          checklist = await transaction.shopChecklist.create({ data: { workspaceId, shopId, market: selected.code, marketLabel: selected.label, createdAt: at, updatedAt: at } });
          for (const source of SHOP_CHECKLIST_ITEMS) {
            const item = await transaction.shopChecklistItem.create({ data: { workspaceId, shopId, checklistId: checklist.id, market: selected.code, sourceId: source.id, details: details(source.id, {}), createdAt: at, updatedAt: at } });
            await event(transaction, item.id, person, "created", { shopId, market: selected.code, sourceId: source.id }, at);
          }
        }
        return { id: checklist.id, shop, market: selected };
      });
    },
    getShop(actor: WorkspaceActor, workspaceId: string, shopId: string, input?: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "shop-checklists:read", async (transaction, access) => {
        const shop = await readShop(transaction, workspaceId, shopId); const data = fields(input ?? {}, ["market"]);
        const checklists = await transaction.shopChecklist.findMany({ where: { shopId, workspaceId, ...(access.role === "reviewer" ? { items: { some: { reviewerId: actor.id } } } : {}) }, select: { market: true, marketLabel: true }, orderBy: { market: "asc" } });
        if (access.role === "reviewer" && !checklists.length) throw new WorkspaceAccessError(403, "No checklist items are assigned to you for this shop.");
        const selected = market(data.market === undefined ? checklists.find((entry) => entry.market === "GB")?.market ?? checklists[0]?.market ?? "GB" : data.market);
        if (access.role === "reviewer" && !checklists.some((entry) => entry.market === selected.code)) throw new WorkspaceAccessError(403, "No checklist items are assigned to you for this shop and market.");
        const owner = await transaction.user.findUniqueOrThrow({ where: { id: access.ownerId }, select: { name: true } });
        const eligibleReviewers = access.role === "owner" ? new Set((await reviewerChoices(transaction, access)).map((person) => person.id)) : new Set([actor.id]);
        const items = await transaction.shopChecklistItem.findMany({ where: { shopId, workspaceId, market: selected.code, ...(access.role === "reviewer" ? { reviewerId: actor.id } : {}) }, include: { versions: { orderBy: { version: "desc" }, take: 1, select: latestSelect } }, orderBy: { sourceId: "asc" } });
        return { access, shop, markets: checklists.map((checklist) => ({ code: checklist.market, label: checklist.marketLabel })), market: selected, items: items.map((item) => summary(item, item.versions[0] ?? null, owner.name, eligibleReviewers)), canManage: access.role === "owner" };
      });
    },
    getItem(actor: WorkspaceActor, workspaceId: string, shopId: string, itemId: string, input?: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "shop-checklists:read", async (transaction, access) => {
        const shop = await readShop(transaction, workspaceId, shopId); const item = await readItem(transaction, access, actor, shopId, itemId);
        const data = fields(input ?? {}, ["version", "historyPage"]); const historyPage = page(data.historyPage);
        const selectedNumber = data.version === undefined ? undefined : integer(typeof data.version === "string" && /^\d+$/u.test(data.version) ? Number(data.version) : data.version, "review version");
        const latest = await transaction.shopChecklistVersion.findFirst({ where: { itemId }, orderBy: { version: "desc" }, include: versionInclude });
        const selected = selectedNumber === undefined ? latest : await transaction.shopChecklistVersion.findUnique({ where: { itemId_version: { itemId, version: selectedNumber } }, include: versionInclude });
        if (selectedNumber !== undefined && !selected) throw new WorkspaceAccessError(404, "Checklist review version not found.");
        const accepted = item.currentAcceptedVersion ? await transaction.shopChecklistVersion.findUniqueOrThrow({ where: { itemId_version: { itemId, version: item.currentAcceptedVersion } }, include: versionInclude }) : null;
        const history = await transaction.shopChecklistVersion.findMany({ where: { itemId }, include: versionInclude, orderBy: { version: "desc" }, take: 25, skip: (historyPage - 1) * 25 });
        const total = await transaction.shopChecklistVersion.count({ where: { itemId } });
        const eligibleReviewers = await reviewerChoices(transaction, access);
        const reviewers = access.role === "owner" ? eligibleReviewers : [];
        const owner = await transaction.user.findUniqueOrThrow({ where: { id: access.ownerId }, select: { name: true } });
        return {
          access, shop, market: market(item.market), item: itemHeader(item), summary: summary(item, latest, owner.name, new Set(eligibleReviewers.map((person) => person.id))),
          latestVersion: latest?.version ?? null, selectedVersion: selected ? versionRecord(selected) : null, currentAcceptedVersion: accepted ? versionRecord(accepted) : null,
          history: { records: history.map((row) => ({ version: row.version, sourceRevision: row.sourceRevision, status: row.status as ShopChecklistReviewStatus, recordedAt: row.recordedAt, reviewer: { id: row.reviewerId, name: row.reviewerName }, merchantDisposition: row.disposition as ShopChecklistDisposition, decision: row.decision ? { ...row.decision, decision: row.decision.decision as "accepted" | "changes_requested" } : null })), total, page: historyPage, pageSize: 25 },
          options: { reviewers }, permissions: { canEdit: access.role === "owner", canSubmit: access.role === "owner", canDecide: canDecide(access, actor, item, selected) },
        };
      });
    },
    save(actor: WorkspaceActor, workspaceId: string, shopId: string, itemId: string, input: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "shop-checklists:manage", async (transaction, access) => {
        await readShop(transaction, workspaceId, shopId); const item = await readItem(transaction, access, actor, shopId, itemId);
        const data = fields(input, ["revision", "details", "externalService", "externalUrl", "reviewerId"]); checkRevision(item, data.revision);
        const clean = details(item.sourceId, { ...details(item.sourceId, item.details), ...fields(data.details, SHOP_CHECKLIST_DETAIL_FIELDS[shopChecklistDefinition(item.sourceId).id].map((field) => field.name)) });
        const externalService = data.externalService === undefined ? item.externalService : optionalText(data.externalService, "External step location", 200);
        const externalUrl = data.externalUrl === undefined ? item.externalUrl : policy(() => safeShopChecklistUrl(data.externalUrl));
        const reviewer = await chooseReviewer(transaction, access, data.reviewerId === undefined ? item.reviewerId : data.reviewerId);
        if (JSON.stringify(clean) === JSON.stringify(details(item.sourceId, item.details)) && externalService === item.externalService && externalUrl === item.externalUrl && reviewer?.id === (item.reviewerId ?? undefined)) return itemHeader(item);
        const at = now(); const person = await getVerifiedWorkspaceActor(transaction, actor);
        await transaction.shopChecklistItem.update({ where: { id: itemId }, data: { details: clean, externalService, externalUrl, reviewerId: reviewer?.id ?? null, reviewerName: reviewer?.name ?? null } });
        return itemHeader(await materialEdit(transaction, item, person, "draft_saved", at));
      });
    },
    reopen(actor: WorkspaceActor, workspaceId: string, shopId: string, itemId: string, input: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "shop-checklists:manage", async (transaction, access) => {
        await readShop(transaction, workspaceId, shopId); const item = await readItem(transaction, access, actor, shopId, itemId);
        const data = fields(input, ["revision"]); checkRevision(item, data.revision);
        if (!await transaction.shopChecklistVersion.findUnique({ where: { itemId_sourceRevision: { itemId, sourceRevision: item.revision } }, select: { version: true } })) throw new WorkspaceAccessError(409, "This item is already open for a new completion record.");
        return itemHeader(await materialEdit(transaction, item, await getVerifiedWorkspaceActor(transaction, actor), "reopened", now()));
      });
    },
    complete(actor: WorkspaceActor, workspaceId: string, shopId: string, itemId: string, input: unknown): Promise<ShopChecklistReviewVersion> {
      return withWorkspaceAccess(database, actor, workspaceId, "shop-checklists:manage", async (transaction, access) => {
        const shop = await readShop(transaction, workspaceId, shopId); const item = await readItem(transaction, access, actor, shopId, itemId);
        const data = fields(input, ["revision", "disposition", "completionDate", "evidenceReference", "notApplicableReason"]); checkRevision(item, data.revision);
        if (data.disposition !== "completed" && data.disposition !== "not_applicable") throw new WorkspaceAccessError(400, "Report merchant completion or not applicable.");
        const at = now(); const completionDate = policy(() => validateTaskDate(data.completionDate));
        if (completionDate > taskToday(at)) throw new WorkspaceAccessError(400, "The merchant completion date cannot be in the future.");
        const evidenceReference = optionalText(data.evidenceReference, "Short non-sensitive evidence reference", 240);
        if (evidenceReference && /[\r\n]/u.test(evidenceReference)) throw new WorkspaceAccessError(400, "Use a short single-line evidence reference, not documents or account details.");
        const notApplicableReason = optionalText(data.notApplicableReason, "Not-applicable reason", 1000);
        const clean = details(item.sourceId, item.details);
        if (data.disposition === "completed") {
          if (!evidenceReference) throw new WorkspaceAccessError(400, "Record a short non-sensitive reference for the completed external action.");
          if (notApplicableReason) throw new WorkspaceAccessError(400, "Use a not-applicable reason only when reporting not applicable.");
          policy(() => validateCompletedShopChecklistDetails(item.sourceId, clean));
          if (!item.externalService) throw new WorkspaceAccessError(400, "Record where the external check takes place before reporting completion.");
        } else if (!notApplicableReason) throw new WorkspaceAccessError(400, "Explain why this item does not apply to this shop and market.");
        const reviewer = await chooseReviewer(transaction, access, item.reviewerId);
        if (!reviewer) throw new WorkspaceAccessError(400, "Save a named reviewer before recording merchant completion.");
        const existing = await transaction.shopChecklistVersion.findUnique({ where: { itemId_sourceRevision: { itemId, sourceRevision: item.revision } }, include: versionInclude });
        if (existing) {
          if (existing.disposition === data.disposition && existing.completionDate.toISOString().slice(0, 10) === completionDate && existing.evidenceReference === evidenceReference && existing.notApplicableReason === notApplicableReason) return versionRecord(existing);
          throw new WorkspaceAccessError(409, "This revision already has a merchant completion record. Reopen it to correct the evidence or completion date.");
        }
        const latest = await transaction.shopChecklistVersion.findFirst({ where: { itemId }, orderBy: { version: "desc" }, select: { version: true } });
        const person = await getVerifiedWorkspaceActor(transaction, actor);
        const snapshot: ShopChecklistSnapshot = { shop, market: market(item.market), sourceId: item.sourceId, title: shopChecklistDefinition(item.sourceId).title, details: clean, externalService: item.externalService, externalUrl: item.externalUrl };
        const row = await transaction.shopChecklistVersion.create({ data: { itemId, version: (latest?.version ?? 0) + 1, sourceRevision: item.revision, snapshot: cloneJson<Prisma.InputJsonObject>(snapshot), reviewerId: reviewer.id, reviewerName: reviewer.name,
          disposition: data.disposition, completionDate: new Date(completionDate + "T00:00:00.000Z"), evidenceReference, notApplicableReason, actorId: person.id, actorName: person.name, recordedAt: at }, include: versionInclude });
        await event(transaction, itemId, person, "merchant_reported", { disposition: data.disposition, shopId, market: item.market, sourceId: item.sourceId, reviewerId: reviewer.id }, at, row.version);
        return versionRecord(row);
      });
    },
    decide(actor: WorkspaceActor, workspaceId: string, shopId: string, itemId: string, input: unknown): Promise<ShopChecklistReviewVersion> {
      return withWorkspaceAccess(database, actor, workspaceId, "shop-checklists:read", async (transaction, access) => {
        await readShop(transaction, workspaceId, shopId); const item = await readItem(transaction, access, actor, shopId, itemId);
        const data = fields(input, ["version", "decision", "comments"]); const version = integer(data.version, "review version");
        const row = await transaction.shopChecklistVersion.findUnique({ where: { itemId_version: { itemId, version } }, include: versionInclude });
        if (!row) throw new WorkspaceAccessError(404, "Checklist review version not found.");
        if (item.reviewerId !== actor.id || row.reviewerId !== actor.id) throw new WorkspaceAccessError(403, "Only this item's named, currently authorised reviewer can decide this version.");
        if (row.sourceRevision !== item.revision) throw new WorkspaceAccessError(409, `The shop checklist item changed. Current revision: ${item.revision}. Review the current submitted version.`);
        if (data.decision !== "accepted" && data.decision !== "changes_requested") throw new WorkspaceAccessError(400, "Accept this evidence or request changes.");
        if (row.status === data.decision && row.decision?.decision === data.decision) return versionRecord(row);
        if (row.status !== "pending") throw new WorkspaceAccessError(409, "This version already has an outcome.");
        const comments = data.decision === "changes_requested" ? text(data.comments, "Requested changes") : optionalText(data.comments, "Reviewer comments") ?? "";
        const person = await getVerifiedWorkspaceActor(transaction, actor); const at = now();
        await transaction.shopChecklistDecision.create({ data: { itemId, version, decision: data.decision, comments, actorId: person.id, actorName: person.name, createdAt: at } });
        const updated = await transaction.shopChecklistVersion.update({ where: { itemId_version: { itemId, version } }, data: { status: data.decision }, include: versionInclude });
        if (data.decision === "accepted") await transaction.shopChecklistItem.update({ where: { id: itemId }, data: { currentAcceptedVersion: version } });
        await event(transaction, itemId, person, data.decision, { shopId, market: item.market, sourceId: item.sourceId }, at, version);
        return versionRecord(updated);
      });
    },
  };
}
