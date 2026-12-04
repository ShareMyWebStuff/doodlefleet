import "server-only";
import { captureBrandGuideUseInTransaction, readBrandGuideContextInTransaction } from "@/lib/brand-guides/work";
import type { GuideSummary } from "@/lib/brand-guides/policy";

import { createHash } from "node:crypto";
import type { Prisma, PrismaClient, ShopBuyerReview, ShopChannelConfirmation, ShopConfiguration } from "@/generated/prisma/client";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor, type WorkspaceAccess } from "@/lib/workspaces/access";
import { SHOP_SETUP_GROUPS, ShopSetupPolicyError, emptyShopSetupContent, normalizeShopSetupContent, normalizeShopSetupChannel, optionalShopSetupText, safeShopSetupUrl, shopSetupFields, shopSetupRequestKey, shopSetupText, type ShopSetupContent, type ShopSetupGroup } from "@/lib/workspaces/shop-setup-policy";
import { normalizeShopChecklistDetails, validateCompletedShopChecklistDetails } from "@/lib/workspaces/shop-checklist-policy";
import { TaskPolicyError, taskToday, validateTaskDate } from "@/lib/workspaces/task-policy";
import { etsyProofSelect, marketplaceConnectionStatus, type ConnectionWithProof } from "@/lib/etsy/status";

export type ShopSetupPolicyRecord = { itemId: string; market: { code: string; label: string }; revision: number; details: Record<string, string | null>; merchantDisposition: "completed" | "not_applicable" | null; notApplicableReason: string | null; reviewStatus: string; latestVersion: number | null; acceptedVersion: number | null; reviewerName: string | null; checklistHref: string };
export type ShopSetupConfiguration = { revision: number; channel: string; content: ShopSetupContent; updatedAt: Date | null };
export type ShopSetupConfirmation = { id: string; group: ShopSetupGroup; channel: string; fingerprint: string; configurationRevision: number; confirmationDate: string; reference: string; actor: { id: string; name: string }; recordedAt: Date };
export type ShopSetupBuyerReview = { brandGuide?: GuideSummary; id: string; device: "desktop" | "mobile"; channel: string; shopUrl: string; reviewDate: string; outcome: "passed" | "issues"; issues: string | null; nextAction: string | null; followUpToId: string | null; configurationRevision: number; fingerprint: string; actor: { id: string; name: string }; recordedAt: Date; isCurrent: boolean };

function policy<T>(callback: () => T): T { try { return callback(); } catch (error) { if (error instanceof ShopSetupPolicyError || error instanceof TaskPolicyError) throw new WorkspaceAccessError(400, error.message); throw error; } }
function fields(value: unknown, keys: readonly string[]) { return policy(() => shopSetupFields(value, keys)); }
function text(value: unknown, label: string, max?: number) { return policy(() => shopSetupText(value, label, max)); }
function optionalText(value: unknown, label: string, max?: number) { return policy(() => optionalShopSetupText(value, label, max)); }
function content(value: unknown) { return policy(() => normalizeShopSetupContent(value)); }
function channel(value: unknown) { return policy(() => normalizeShopSetupChannel(value)); }
function requestKey(value: unknown) { return policy(() => shopSetupRequestKey(value)); }
function integer(value: unknown, label: string, minimum = 1) { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > 2_147_483_647) throw new WorkspaceAccessError(400, `Provide a valid ${label}.`); return value; }
function page(value: unknown) { const current = typeof value === "string" && /^\d+$/u.test(value) ? Number(value) : value ?? 1; const valid = integer(current, "page"); if (valid > 1_000_000) throw new WorkspaceAccessError(400, "Choose a valid page."); return valid; }
function hash(value: unknown) { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function cloneJson<T>(value: unknown): T { return JSON.parse(JSON.stringify(value)) as T; }
function groupKey(value: unknown): ShopSetupGroup { const group = SHOP_SETUP_GROUPS.find((group) => group.key === value); if (!group) throw new WorkspaceAccessError(400, "Choose a supported shop setup group."); return group.key; }
function fingerprint(value: unknown): string { if (typeof value !== "string" || !/^[a-f0-9]{64}$/u.test(value)) throw new WorkspaceAccessError(400, "Use the current saved setup fingerprint."); return value; }
function date(value: unknown, label: string, now: Date): string { const clean = policy(() => validateTaskDate(value)); if (clean > taskToday(now)) throw new WorkspaceAccessError(400, `${label} cannot be in the future.`); return clean; }
function configuration(row: ShopConfiguration | null): ShopSetupConfiguration { return row ? { revision: row.revision, channel: row.channel, content: content(row.content), updatedAt: row.updatedAt } : { revision: 0, channel: "etsy", content: emptyShopSetupContent(), updatedAt: null }; }
function confirmationRecord(row: ShopChannelConfirmation): ShopSetupConfirmation { return { id: row.id, group: row.group as ShopSetupGroup, channel: row.channel, fingerprint: row.fingerprint, configurationRevision: row.configurationRevision, confirmationDate: row.confirmationDate.toISOString().slice(0, 10), reference: row.reference, actor: { id: row.actorId, name: row.actorName }, recordedAt: row.recordedAt }; }
function reviewRecord(row: ShopBuyerReview, currentFingerprint: string, brandGuide?: GuideSummary | null): ShopSetupBuyerReview { return { ...(brandGuide ? { brandGuide } : {}), id: row.id, device: row.device as "desktop" | "mobile", channel: row.channel, shopUrl: row.shopUrl, reviewDate: row.reviewDate.toISOString().slice(0, 10), outcome: row.outcome as "passed" | "issues", issues: row.issues, nextAction: row.nextAction, followUpToId: row.followUpToId, configurationRevision: row.configurationRevision, fingerprint: row.fingerprint, actor: { id: row.actorId, name: row.actorName }, recordedAt: row.recordedAt, isCurrent: row.fingerprint === currentFingerprint }; }
async function shopRecord(tx: Prisma.TransactionClient, workspaceId: string, shopId: string) { if (typeof shopId !== "string" || !shopId || shopId.length > 200) throw new WorkspaceAccessError(404, "Shop not found."); const shop = await tx.shop.findFirst({ where: { id: shopId, workspaceId }, select: { id: true, name: true } }); if (!shop) throw new WorkspaceAccessError(404, "Shop not found."); return shop; }
async function event(tx: Prisma.TransactionClient, access: WorkspaceAccess, actor: WorkspaceActor, shopId: string, name: string, details: Prisma.InputJsonObject, at: Date) { const person = await getVerifiedWorkspaceActor(tx, actor); await tx.shopSetupEvent.create({ data: { shopId, workspaceId: access.id, event: name, actorId: person.id, actorName: person.name, details, createdAt: at } }); }
async function policies(tx: Prisma.TransactionClient, workspaceId: string, shopId: string): Promise<ShopSetupPolicyRecord[]> {
  const rows = await tx.shopChecklistItem.findMany({ where: { shopId, workspaceId, sourceId: "04.05" }, include: { checklist: { select: { marketLabel: true } }, versions: { orderBy: { version: "desc" }, take: 1, select: { version: true, sourceRevision: true, status: true, disposition: true, notApplicableReason: true } } }, orderBy: [{ market: "asc" }, { id: "asc" }] });
  return rows.map((item) => ({ itemId: item.id, market: { code: item.market, label: item.checklist.marketLabel }, revision: item.revision, details: normalizeShopChecklistDetails("04.05", item.details), merchantDisposition: item.versions[0]?.sourceRevision === item.revision ? item.versions[0].disposition as "completed" | "not_applicable" : null, notApplicableReason: item.versions[0]?.sourceRevision === item.revision ? item.versions[0].notApplicableReason : null, reviewStatus: item.versions[0]?.sourceRevision === item.revision ? item.versions[0].status : "draft", latestVersion: item.versions[0]?.version ?? null, acceptedVersion: item.currentAcceptedVersion, reviewerName: item.reviewerName, checklistHref: `/workspaces/${encodeURIComponent(workspaceId)}/shops/${encodeURIComponent(shopId)}/checklist/${encodeURIComponent(item.id)}` }));
}
function policyValue(records: ShopSetupPolicyRecord[]) { return records.map((item) => ({ itemId: item.itemId, market: item.market.code, revision: item.revision, details: item.details, wholeItemNotApplicableReason: item.merchantDisposition === "not_applicable" ? item.notApplicableReason : null })); }
function readyPolicies(records: ShopSetupPolicyRecord[]): boolean {
  return records.length > 0 && records.every((item) => {
    if (item.merchantDisposition === "not_applicable" && item.notApplicableReason) return true;
    try { validateCompletedShopChecklistDetails("04.05", item.details); return true; } catch { return false; }
  });
}
function localGroup(value: ShopSetupContent, group: ShopSetupGroup): unknown { return group === "product_options" ? value.productOptions : group === "policies" ? null : value[group]; }
function groupRevisions(row: ShopConfiguration | null): Record<ShopSetupGroup, number> { const stored = row ? row.groupRevisions as Record<string, unknown> : {}; return Object.fromEntries(SHOP_SETUP_GROUPS.map(({ key }) => [key, typeof stored[key] === "number" ? stored[key] : row?.revision ?? 0])) as Record<ShopSetupGroup, number>; }
function groupFingerprint(workspaceId: string, shopId: string, row: ShopConfiguration | null, group: ShopSetupGroup, records: ShopSetupPolicyRecord[]) { const current = configuration(row); return hash({ workspaceId, shopId, channel: current.channel, group, revision: groupRevisions(row)[group], value: group === "policies" ? policyValue(records) : localGroup(current.content, group) }); }
async function overallFingerprint(tx: Prisma.TransactionClient, workspaceId: string, shopId: string, row: ShopConfiguration | null, records: ShopSetupPolicyRecord[]) { const current = configuration(row); const guide = await readBrandGuideContextInTransaction(tx, workspaceId, { subjectKind: "shop", subjectId: shopId }); return hash({ workspaceId, shopId, configuration: current, policies: policyValue(records), ...(guide.adopted ? { brandGuide: guide.adopted } : {}) }); }
function connection(channelName: string, rawRecords: (ConnectionWithProof & { id: string })[]) {
  const records = rawRecords.map((row) => ({ id: row.id, marketplace: row.marketplace, status: marketplaceConnectionStatus(row) }));
  const matching = records.filter((row) => row.marketplace.trim().toLowerCase().replace(/\s+/gu, "-") === channelName); const statuses = new Set(matching.map((row) => row.status));
  const managed = rawRecords.filter((row) => row.marketplace.trim().toLowerCase().replace(/\s+/gu, "-") === channelName && row.etsyVerification?.verifiedShopId);
  return { status: managed.length === 1 ? marketplaceConnectionStatus(managed[0]) : matching.length === 0 ? "not_connected" : statuses.size === 1 ? matching[0].status : "multiple", records };
}
async function savedConfiguration(tx: Prisma.TransactionClient, shopId: string) { const row = await tx.shopConfiguration.findUnique({ where: { shopId } }); if (!row) throw new WorkspaceAccessError(409, "Save this shop's local settings before recording channel checks or buyer reviews."); return row; }

export function createShopSetupService(config: { database: PrismaClient; now?: () => Date }) {
  const { database } = config; const clock = config.now ?? (() => new Date());
  function now() { const at = new Date(clock().getTime()); if (!Number.isFinite(at.getTime())) throw new WorkspaceAccessError(400, "A valid server timestamp is required."); return at; }
  return {
    list(actor: WorkspaceActor, workspaceId: string, input?: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const data = fields(input ?? {}, ["page"]); const currentPage = page(data.page);
        const total = await tx.shop.count({ where: { workspaceId } });
        const records = await tx.shop.findMany({ where: { workspaceId }, include: { configuration: true, connections: { select: { id: true, marketplace: true, status: true, etsyVerification: { select: etsyProofSelect } } } }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 25, skip: (currentPage - 1) * 25 });
        return { access, records: records.map((shop) => { const current = configuration(shop.configuration); return { id: shop.id, name: shop.name, channel: current.channel, revision: current.revision, updatedAt: shop.configuration?.updatedAt ?? shop.updatedAt, connection: connection(current.channel, shop.connections) }; }), total, page: currentPage, pageSize: 25 };
      });
    },
    get(actor: WorkspaceActor, workspaceId: string, shopId: string, input?: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        const shop = await shopRecord(tx, workspaceId, shopId); const data = fields(input ?? {}, ["reviewsPage"]); const reviewsPage = page(data.reviewsPage);
        const row = await tx.shopConfiguration.findUnique({ where: { shopId } }); const current = configuration(row); const policyRecords = await policies(tx, workspaceId, shopId);
        const currentFingerprint = await overallFingerprint(tx, workspaceId, shopId, row, policyRecords);
        const connections = await tx.marketplaceConnection.findMany({ where: { shopId, workspaceId }, select: { id: true, marketplace: true, status: true, etsyVerification: { select: etsyProofSelect } }, orderBy: { id: "asc" } });
        const groups = [];
        for (const group of SHOP_SETUP_GROUPS) {
          const latest = await tx.shopChannelConfirmation.findFirst({ where: { shopId, group: group.key }, orderBy: { sequence: "desc" } }); const token = groupFingerprint(workspaceId, shopId, row, group.key, policyRecords);
          const canConfirm = row !== null && (group.key !== "policies" || readyPolicies(policyRecords));
          groups.push({ ...group, fingerprint: token, status: canConfirm && latest?.fingerprint === token ? "confirmed" as const : "needs_check" as const, canConfirm, confirmation: latest ? confirmationRecord(latest) : null });
        }
        const latestDesktop = await tx.shopBuyerReview.findFirst({ where: { shopId, device: "desktop" }, orderBy: { sequence: "desc" } });
        const latestMobile = await tx.shopBuyerReview.findFirst({ where: { shopId, device: "mobile" }, orderBy: { sequence: "desc" } });
        function check(value: ShopBuyerReview | null) { const latest = value ? reviewRecord(value, currentFingerprint) : null; return { status: !latest ? "outstanding" as const : !latest.isCurrent ? "needs_recheck" as const : latest.outcome === "issues" ? "issues" as const : "passed" as const, latest }; }
        const total = await tx.shopBuyerReview.count({ where: { shopId } });
        const reviews = await tx.shopBuyerReview.findMany({ where: { shopId }, orderBy: { sequence: "desc" }, skip: (reviewsPage - 1) * 25, take: 25 });
        const shops = await tx.shop.findMany({ where: { workspaceId }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 100 });
        const reviewRecords: ShopSetupBuyerReview[] = [];
        for (const review of reviews) {
          const guide = await readBrandGuideContextInTransaction(tx, workspaceId, { subjectKind: "shop", subjectId: shopId, subjectVersion: `buyer-review:${review.id}` });
          reviewRecords.push(reviewRecord(review, currentFingerprint, guide.recorded));
        }
        return { access, shop, configuration: current, connection: connection(current.channel, connections), groups, policies: policyRecords, buyerReviewFingerprint: currentFingerprint, buyerReviews: { records: reviewRecords, total, page: reviewsPage, pageSize: 25 }, buyerChecks: { desktop: check(latestDesktop), mobile: check(latestMobile) }, shops };
      });
    },
    save(actor: WorkspaceActor, workspaceId: string, shopId: string, input: unknown) {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        await shopRecord(tx, workspaceId, shopId); const data = fields(input, ["revision", "channel", "content"]);
        const row = await tx.shopConfiguration.findUnique({ where: { shopId } }); const current = configuration(row);
        if (integer(data.revision, "shop setup revision", 0) !== current.revision) throw new WorkspaceAccessError(409, "This shop's setup changed. Refresh before saving.");
        const clean = content(data.content); const intendedChannel = channel(data.channel);
        if (row && intendedChannel === current.channel && JSON.stringify(clean) === JSON.stringify(current.content)) return current;
        const revision = current.revision + 1; const counters = groupRevisions(row);
        const changedGroups = SHOP_SETUP_GROUPS.filter((group) => !row || intendedChannel !== current.channel || JSON.stringify(localGroup(clean, group.key)) !== JSON.stringify(localGroup(current.content, group.key))).map((group) => group.key);
        for (const group of changedGroups) counters[group] = revision;
        const at = now();
        const updated = await tx.shopConfiguration.upsert({ where: { shopId }, create: { shopId, workspaceId, channel: intendedChannel, content: cloneJson<Prisma.InputJsonObject>(clean), groupRevisions: counters, revision, createdAt: at, updatedAt: at }, update: { channel: intendedChannel, content: cloneJson<Prisma.InputJsonObject>(clean), groupRevisions: counters, revision, updatedAt: at } });
        await event(tx, access, actor, shopId, "settings_saved", { revision, channel: intendedChannel, changedGroups }, at);
        return configuration(updated);
      });
    },
    confirm(actor: WorkspaceActor, workspaceId: string, shopId: string, input: unknown): Promise<ShopSetupConfirmation> {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        await shopRecord(tx, workspaceId, shopId); const data = fields(input, ["requestKey", "group", "fingerprint", "confirmationDate", "reference"]);
        const key = requestKey(data.requestKey); const group = groupKey(data.group); const token = fingerprint(data.fingerprint); const at = now(); const confirmedOn = date(data.confirmationDate, "Channel confirmation date", at); const reference = text(data.reference, "Non-sensitive channel confirmation reference", 240);
        if (/[\r\n]/u.test(reference)) throw new WorkspaceAccessError(400, "Use a short single-line channel confirmation reference.");
        const existing = await tx.shopChannelConfirmation.findUnique({ where: { shopId_requestKey: { shopId, requestKey: key } } });
        if (existing) { if (existing.group === group && existing.fingerprint === token && existing.confirmationDate.toISOString().slice(0, 10) === confirmedOn && existing.reference === reference) return confirmationRecord(existing); throw new WorkspaceAccessError(409, "This confirmation request was already used with different evidence."); }
        const row = await savedConfiguration(tx, shopId); const policyRecords = await policies(tx, workspaceId, shopId);
        if (group === "policies" && !readyPolicies(policyRecords)) throw new WorkspaceAccessError(409, "Complete the applicable policy versions and wording, or record not-applicable reasons, in the ownership and policy checklist first.");
        if (groupFingerprint(workspaceId, shopId, row, group, policyRecords) !== token) throw new WorkspaceAccessError(409, "The saved setting or policy changed. Check its current value on the channel before confirming.");
        const person = await getVerifiedWorkspaceActor(tx, actor);
        const confirmed = await tx.shopChannelConfirmation.create({ data: { shopId, workspaceId, requestKey: key, group, channel: row.channel, fingerprint: token, configurationRevision: row.revision, confirmationDate: new Date(confirmedOn + "T00:00:00.000Z"), reference, actorId: person.id, actorName: person.name, recordedAt: at } });
        await event(tx, access, actor, shopId, "channel_confirmed", { group, channel: row.channel, revision: row.revision, confirmationId: confirmed.id }, at);
        return confirmationRecord(confirmed);
      });
    },
    review(actor: WorkspaceActor, workspaceId: string, shopId: string, input: unknown): Promise<ShopSetupBuyerReview> {
      return withWorkspaceAccess(database, actor, workspaceId, "manage", async (tx, access) => {
        await shopRecord(tx, workspaceId, shopId); const data = fields(input, ["requestKey", "device", "shopUrl", "reviewDate", "outcome", "issues", "nextAction", "followUpToId", "fingerprint"]);
        const key = requestKey(data.requestKey); const token = fingerprint(data.fingerprint); const at = now(); const reviewedOn = date(data.reviewDate, "Buyer review date", at);
        if (data.device !== "desktop" && data.device !== "mobile") throw new WorkspaceAccessError(400, "Choose a desktop or mobile buyer review.");
        if (data.outcome !== "passed" && data.outcome !== "issues") throw new WorkspaceAccessError(400, "Record a passed review or issues needing follow-up.");
        const shopUrl = policy(() => safeShopSetupUrl(data.shopUrl)); const issues = optionalText(data.issues, "Buyer review findings"); const nextAction = optionalText(data.nextAction, "Follow-up action", 2000); const followUpToId = optionalText(data.followUpToId, "Previous buyer review", 200);
        if (data.outcome === "issues" && (!issues || !nextAction)) throw new WorkspaceAccessError(400, "Record the buyer-facing issues and the next action needed.");
        const existing = await tx.shopBuyerReview.findUnique({ where: { shopId_requestKey: { shopId, requestKey: key } } });
        const row = await savedConfiguration(tx, shopId); const policyRecords = await policies(tx, workspaceId, shopId); const currentFingerprint = await overallFingerprint(tx, workspaceId, shopId, row, policyRecords);
        if (existing) { if (existing.device === data.device && existing.fingerprint === token && existing.shopUrl === shopUrl && existing.reviewDate.toISOString().slice(0, 10) === reviewedOn && existing.outcome === data.outcome && existing.issues === issues && existing.nextAction === nextAction && existing.followUpToId === followUpToId) return reviewRecord(existing, currentFingerprint); throw new WorkspaceAccessError(409, "This buyer review request was already used with different evidence."); }
        if (currentFingerprint !== token) throw new WorkspaceAccessError(409, "The shop setup or policy changed. Review the current saved version before recording a buyer check.");
        if (followUpToId) { const earlier = await tx.shopBuyerReview.findFirst({ where: { id: followUpToId, shopId, workspaceId, device: data.device, channel: row.channel } }); if (!earlier) throw new WorkspaceAccessError(404, "The earlier review was not found for this shop, device and channel."); if (reviewedOn < earlier.reviewDate.toISOString().slice(0, 10)) throw new WorkspaceAccessError(400, "A follow-up review cannot predate the earlier review."); }
        const person = await getVerifiedWorkspaceActor(tx, actor);
        const review = await tx.shopBuyerReview.create({ data: { shopId, workspaceId, requestKey: key, device: data.device, channel: row.channel, shopUrl, reviewDate: new Date(reviewedOn + "T00:00:00.000Z"), outcome: data.outcome, issues, nextAction, followUpToId, configurationRevision: row.revision, fingerprint: token, actorId: person.id, actorName: person.name, recordedAt: at } });
        const brandGuide = await captureBrandGuideUseInTransaction(tx, { workspaceId, actorId: person.id, actorName: person.name, subjectKind: "shop", subjectId: shopId, subjectVersion: `buyer-review:${review.id}`, at });
        await event(tx, access, actor, shopId, "buyer_reviewed", { device: data.device, outcome: data.outcome, reviewId: review.id, followUpToId, revision: row.revision }, at);
        return reviewRecord(review, currentFingerprint, brandGuide);
      });
    },
  };
}
