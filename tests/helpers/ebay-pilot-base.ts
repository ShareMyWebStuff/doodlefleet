import { createShopRepository } from "../../lib/workspaces/shops";
import { createServiceInvoiceFixtureBase } from "./service-invoice-fixtures";
import { renderFixtureStorage } from "./render-storage";
import { readyEbayPilotCatalogue } from "./ebay-pilot-catalogue";
import { ebayPilotHttp } from "./ebay-pilot-http";

export async function createEbayPilotFixtureBase(options: { baseURL?: string; migrateThrough?: string } = {}) {
  const base = await createServiceInvoiceFixtureBase(options.baseURL, options);
  try {
    const workspaceId = base.main.workspaceId;
    await base.database.prisma.workspace.update({ where: { id: workspaceId }, data: { name: "CosyHousePrints" } });
    const shops = createShopRepository(base.database.prisma), shop = await shops.create(base.merchant, workspaceId, { name: "CosyHousePrints pilot shop" }), secondShop = await shops.create(base.merchant, workspaceId, { name: "CosyHousePrints outside pilot shop" }), foreignShop = await shops.create(base.stranger, base.foreign.workspaceId, { name: "Another merchant private shop" });
    const store = renderFixtureStorage(), context = { database: base.database.prisma, actor: base.merchant, workspaceId, store, now: base.now }, catalogue = await readyEbayPilotCatalogue(context, shop.id);
    const setTime = (value: string | Date) => base.tick(new Date(value).getTime() - base.now().getTime());
    setTime("2026-12-04T12:00:00.000Z");
    return { ...base, owner: base.merchant, workspaceId, shop, secondShop, foreignShop, store, context, catalogue, setTime, http: ebayPilotHttp(base.baseURL, base.merchant), params: { workspaceId, shopId: shop.id } };
  } catch (error) { await base.close(); throw error; }
}
export type EbayPilotFixtureBase = Awaited<ReturnType<typeof createEbayPilotFixtureBase>>;
