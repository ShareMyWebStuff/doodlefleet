import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDoodleFleetAuth, type AuthEmail } from "../../lib/auth/config";
import { createPricingService } from "../../lib/pricing/service";
import { createApprovalRepository } from "../../lib/workspaces/approvals";
import { createInvitationService } from "../../lib/workspaces/invitations";
import { resolvePersonalWorkspace } from "../../lib/data/workspaces";
import { createShopSetupService } from "../../lib/workspaces/shop-setup";
import { emptyShopSetupContent } from "../../lib/workspaces/shop-setup-policy";
import { createShopRepository } from "../../lib/workspaces/shops";
import { legacyPricingBaseline } from "./pricing-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";
import type { TestDatabase } from "./database";
import type { WorkspaceActor } from "../../lib/workspaces/access";

export type SupplierConnectionIdentity = WorkspaceActor & { email: string; cookie: string };

/** Real verified sessions and PP003 invitation redemption; all emails stay local. */
export async function supplierConnectionActors(database: TestDatabase, baseURL: string, secret: string) {
  const emails: AuthEmail[] = [], invitationEmails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, trustRailwayProxy: true, sendEmail: async (message) => { emails.push(message); } });
  const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async (message) => { invitationEmails.push(message); } });
  let account = 0;
  async function identity(name: string): Promise<SupplierConnectionIdentity> {
    const email = name + "@example.test", ip = "192.0.2." + (++account);
    const signup = await auth.handler(new Request(baseURL + "/api/auth/sign-up/email", { method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify({ name, email, password: "SupplierFixture1234!", callbackURL: "/dashboard" }) }));
    assert.equal(signup.status, 200); const { user } = await signup.json();
    const link = emails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/u)?.[0];
    assert.ok(link, "Verification mail is captured without a live mail provider.");
    const verified = await auth.handler(new Request(link, { headers: { origin: baseURL, "x-real-ip": ip } })); assert.equal(verified.status, 302);
    return { id: user.id, email, role: "seller", emailVerified: true, cookie: verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ") };
  }
  const owner = await identity("supplier-connection-owner"), operator = await identity("supplier-connection-operator"), reviewer = await identity("supplier-connection-reviewer"), stranger = await identity("supplier-connection-stranger"), admin = await identity("supplier-connection-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner), foreignWorkspace = await resolvePersonalWorkspace(database.prisma, stranger), personalWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  for (const [person, role] of [[operator, "operator"], [reviewer, "reviewer"]] as const) {
    await invitations.invite(owner, workspace.id, person.email, role);
    const link = invitationEmails.findLast((message) => message.to === person.email)?.text.match(/https?:\/\/\S+/u)?.[0]; assert.ok(link);
    await invitations.accept(person, new URL(link).pathname.split("/").at(-1)!);
  }
  const shops = createShopRepository(database.prisma);
  const shopA = await shops.create(owner, workspace.id, { name: "CosyHousePrints Etsy direct" }), shopB = await shops.create(owner, workspace.id, { name: "CosyHousePrints DoodleFleet" }), foreignShop = await shops.create(stranger, foreignWorkspace.id, { name: "Other merchant shop" }), personalShop = await shops.create(operator, personalWorkspace.id, { name: "Operator personal shop" });
  const setup = createShopSetupService({ database: database.prisma });
  for (const shop of [shopA, shopB]) await setup.save(owner, workspace.id, shop.id, { revision: 0, channel: "etsy", content: emptyShopSetupContent() });
  await setup.save(stranger, foreignWorkspace.id, foreignShop.id, { revision: 0, channel: "etsy", content: emptyShopSetupContent() });
  await setup.save(operator, personalWorkspace.id, personalShop.id, { revision: 0, channel: "etsy", content: emptyShopSetupContent() });
  return { auth, invitations, emails, invitationEmails, owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, personalWorkspace, shops, shopA, shopB, foreignShop, personalShop };
}

/** PP023-approved money and a retained sale, on top of genuine earlier evidence. */
export async function legacySupplierConnectionBaseline(context: SceneFixtureContext) {
  const retained = await legacyPricingBaseline(context);
  let clock = new Date("2026-12-02T12:00:00Z"); const now = () => clock;
  const pricing = createPricingService({ database: context.database, now });
  const costs = await pricing.costSource(context.actor, context.workspaceId, { variantId: retained.variant.id, market: "GB", currency: "GBP" });
  assert.equal(costs.costs.productionCostMinor, 1000); assert.equal(costs.costs.shippingCostMinor, 350);
  const profile = await pricing.create(context.actor, context.workspaceId, { variantId: retained.variant.id, market: "GB", requestKey: randomUUID(), costMode: "supplier", sourceReference: "Existing PP023 illustrative price and zero-fee assumptions before supplier ownership.", inputs: { currency: "GBP", itemPriceMinor: 3000, discountMinor: 0, buyerDeliveryMinor: 300, ...costs.costs, transactionFeeBps: 0, paymentFeeBps: 0, paymentFixedMinor: 0, listingFeeMinor: 100, otherCostMinor: 0, targetContributionMinor: 1500, minNetItemPriceMinor: 2500, maxDiscountBps: 1000, feeBasis: "net_item" } });
  const request = await pricing.requestApproval(context.actor, context.workspaceId, profile.profile.id, { revision: 1, dueDate: "2026-12-04", changeSummary: "Retained genuine pricing decision predating supplier account connection." });
  clock = new Date("2026-12-02T12:01:00Z");
  await createApprovalRepository(context.database, { now }).decide(context.actor, context.workspaceId, request.id, { titleVersion: 1, pricingRevision: 1, decision: "approved", reason: "Existing Owner acceptance of the exact price assumptions." });
  clock = new Date("2026-12-02T12:03:00Z");
  const sale = await pricing.recordSaleSnapshot(context.actor, context.workspaceId, profile.profile.id, { purchaseAt: "2026-12-02T12:02:00Z", quantity: 2, version: 1, requestKey: randomUUID() });
  assert.equal(sale.snapshot.calculation.contributionMinor, 3400);
  return { ...retained, pricing, pricingProfile: await pricing.get(context.actor, context.workspaceId, profile.profile.id), pricingRequest: request, sale };
}
