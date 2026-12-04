import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createShopRepository } from "../../lib/workspaces/shops";
import { createContentCalendarService } from "../../lib/content-calendar/service";
import { createServiceInvoiceFixtureBase } from "./service-invoice-fixtures";
import { renderFixtureStorage } from "./render-storage";
import { readyBuyerProofCatalogue, currentBuyerProof } from "./buyer-proof-fixtures";
import { contentCalendarHttp, calendarRoute } from "./content-calendar-http";
import { setFixtureContentCalendarService } from "./content-calendar-runtime";
import type { CalendarCampaignDetail } from "../../lib/content-calendar/policy";

/** Genuine PP007/008 agreement, PP031 receipt and PP033 transactional proof.
 * Marketing consent is deliberately absent from all of these source flows. */
export async function createMarketingEmailFixtureBase(options: { baseURL?: string; migrateThrough?: string } = {}) {
  const base = await createServiceInvoiceFixtureBase(options.baseURL, options);
  try {
    await base.database.prisma.workspace.update({ where: { id: base.main.workspaceId }, data: { name: "CosyHousePrints" } });
    const shops = createShopRepository(base.database.prisma), shop = await shops.create(base.merchant, base.main.workspaceId, { name: "CosyHousePrints email fixture" }), foreignShop = await shops.create(base.stranger, base.foreign.workspaceId, { name: "Another merchant email fixture" });
    const store = renderFixtureStorage(), context = { database: base.database.prisma, actor: base.merchant, workspaceId: base.main.workspaceId, store, now: base.now };
    const purchased = await readyBuyerProofCatalogue(context, shop.id);
    await purchased.generate(null); const proof = await purchased.drain(), sharedProof = await purchased.share(proof), proofVersion = currentBuyerProof(proof);
    assert.equal((await purchased.proofService.publicGet(sharedProof.token, purchased.lineId, proofVersion.id)).status, "awaiting_buyer");
    const calendarService = createContentCalendarService({ database: base.database.prisma, storage: store.storage, now: base.now }); setFixtureContentCalendarService(calendarService);
    const calendarHttp = contentCalendarHttp(base.baseURL, base.main.workspaceId, base.merchant);
    const calendarCampaign = await calendarHttp.json<CalendarCampaignDetail>(calendarRoute, "POST", { title: "Kingfisher collection news", goal: "Prepare a merchant-approved collection announcement for separately consenting readers.", productIds: [purchased.kingfisher.product.id], requestKey: randomUUID() }, base.operator, {}, 201);
    const providerCallsAtEmailStart = base.providerCalls();
    return { ...base, workspace: { ...base.workspace, name: "CosyHousePrints" }, owner: base.merchant, workspaceId: base.main.workspaceId, shop, foreignShop, store, context, purchased, proof, proofVersion, sharedProof, calendarService, calendarHttp, calendarCampaign,
      setTime(value: string) { const at = new Date(value); assert.ok(Number.isFinite(at.getTime())); base.tick(at.getTime() - base.now().getTime()); },
      assertNoEmailExternalRequests() { assert.equal(base.providerCalls(), providerCallsAtEmailStart); },
    };
  } catch (error) { await base.close(); throw error; }
}
export type MarketingEmailFixtureBase = Awaited<ReturnType<typeof createMarketingEmailFixtureBase>>;
