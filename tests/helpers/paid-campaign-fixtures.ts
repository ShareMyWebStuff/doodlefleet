import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createPaidCampaignService } from "../../lib/paid-campaigns/service";
import type { PaidCampaignContent, PaidCampaignDetail } from "../../lib/paid-campaigns/policy";
import type { PaidCampaignReport } from "../../lib/paid-campaigns/report";
import { createPaidCampaignFixtureBase } from "./paid-campaign-base";
import { paidCampaignDetailRoute, paidCampaignHttp, paidCampaignRoute } from "./paid-campaign-http";
import { setFixturePaidCampaignService } from "./paid-campaign-runtime";

export async function createPaidCampaignFixture(options: { baseURL?: string; migrateThrough?: string } = {}) {
  const base = await createPaidCampaignFixtureBase(options);
  try {
    const service = createPaidCampaignService({ database: base.database.prisma, storage: base.store.storage, now: base.now }); setFixturePaidCampaignService(service);
    const http = paidCampaignHttp(base.baseURL, base.workspaceId, base.owner);
    const content: PaidCampaignContent = { objective: "Measure actual contribution from a tightly capped Kingfisher paid pilot.", channel: base.creative.revision.content.channel, account: base.creative.revision.content.account, accountOwner: base.creative.revision.content.accountOwner, creative: { entryId: base.creative.entry.id, revision: base.creative.revision.number }, startAt: base.dates.start, endAt: base.dates.end, timeZone: "Europe/London", currency: "GBP", capMinor: 5000, attributionWindowHours: 1, responsibleId: base.operator.id, notes: "All provider launch, spend and attribution references are isolated fixtures. No advert is bought or changed.", criteria: { stop: { minimumContributionMinor: null, maximumCostPerOrderMinor: null, minimumAttributedOrders: 1, reviewAfterHours: 24 }, review: { afterHours: 168, spendAtLeastMinor: null }, increase: { minimumContributionMinor: null, minimumAttributedOrders: 10, maximumCostPerOrderMinor: null } } };
    async function create(changes: Record<string, unknown> = {}) { return http.json<PaidCampaignDetail>(paidCampaignRoute, "POST", { title: "Kingfisher GBP50 paid pilot", shopId: base.shop.id, content, requestKey: randomUUID(), ...changes }, base.operator, {}, 201); }
    async function state(campaignId: string, actor = base.owner) { return http.json<PaidCampaignDetail>(paidCampaignDetailRoute, "GET", undefined, actor, { campaignId }); }
    async function request(detail: PaidCampaignDetail) { const requested = await http.json<PaidCampaignDetail>(paidCampaignDetailRoute + "/request-approval", "POST", { revision: detail.revision.number, fingerprint: detail.revision.fingerprint, approverId: base.owner.id, dueDate: "2026-12-20", changeSummary: "Review the exact paid creative, account, dates, currency, cap, attribution window and criteria. This records an explicit campaign exception to the unchanged standing service limit.", requestKey: randomUUID() }, base.operator, { campaignId: detail.campaign.id }); assert.ok(requested.revision.approval); return requested; }
    async function approve(detail: PaidCampaignDetail, reason = "Owner explicitly authorises this exact capped Kingfisher pilot as a campaign-specific exception to the unchanged GBP0 standing agreement limit. No application action may purchase or launch advertising.") { const requested = detail.revision.approval ? detail : await request(detail), approval = requested.revision.approval; assert.ok(approval); await http.json("workspaces/[workspaceId]/approvals/[id]/decision", "POST", { titleVersion: approval.titleVersion, decision: "approved", reason }, base.owner, { id: approval.id }); return state(detail.campaign.id); }
    async function grant(campaignId: string, expiresAt = "2026-12-28T00:00:00.000Z") { return http.json<PaidCampaignDetail>(paidCampaignDetailRoute + "/grants", "POST", { userId: base.operator.id, expiresAt, requestKey: randomUUID() }, base.owner, { campaignId }); }
    async function report(campaignId: string, search: Record<string, string> = {}) { return http.json<PaidCampaignReport>(paidCampaignDetailRoute + "/report", "GET", undefined, base.owner, { campaignId }, 200, { startDate: "2026-12-01", endDate: "2026-12-31", cutoff: base.now().toISOString(), ...search }); }
    return { ...base, service, http, content, create, state, request, approve, grant, report,
      async save(detail: PaidCampaignDetail, changes: Partial<PaidCampaignContent> = {}) { return http.json<PaidCampaignDetail>(paidCampaignDetailRoute, "PUT", { expectedRevision: detail.revision.number, title: detail.campaign.title, content: { ...detail.revision.content, ...changes }, requestKey: randomUUID() }, base.operator, { campaignId: detail.campaign.id }); },
    };
  } catch (error) { await base.close(); throw error; }
}
export type PaidCampaignFixture = Awaited<ReturnType<typeof createPaidCampaignFixture>>;
