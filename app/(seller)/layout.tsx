import { Suspense } from "react";
import { cookies } from "next/headers";

import { SellerFooter } from "@/components/seller/seller-footer";
import { SellerHeader } from "@/components/seller/seller-header";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces, WorkspaceAccessError } from "@/lib/workspaces/access";
import { hasIntakePermission } from "@/lib/service-desk/access";
import { getHandoverService } from "@/lib/handover/runtime";
import { getGovernanceService } from "@/lib/governance/runtime";
import { getPortfolioService } from "@/lib/portfolio/runtime";
import { getTransactionService } from "@/lib/transactions/runtime";
import { getCustomerCaseService } from "@/lib/customer-cases/runtime";
import { getSupplierOrderService } from "@/lib/supplier-orders/runtime";
import { getServicePlanService } from "@/lib/service-plans/runtime";
import { getEbayPilotService } from "@/lib/ebay-pilot/runtime";
import { getStorefrontPilotService } from "@/lib/storefront-pilot/runtime";
import type { SellerPilotLink } from "@/lib/seller-navigation";
import { listSellerShopChoices, parseShopPreference, selectedShop, SELECTED_SHOP_COOKIE } from "@/lib/shops/navigation";

async function optionalPilotLinks(load: () => Promise<SellerPilotLink[]>) {
  try { return await load(); }
  catch (error) {
    // An ended assignment or a handover fence must not block unrelated pages.
    if (error instanceof WorkspaceAccessError && [403, 404, 409].includes(error.status)) return [];
    throw error;
  }
}

async function SellerLayoutContent({ children }: { children: React.ReactNode }) {
  const { user } = await requireWorkspacePageSession();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user, { includeCover: true });
  const shops = await listSellerShopChoices(getDatabase(), user);
  const rememberedShop = selectedShop(user, shops, parseShopPreference((await cookies()).get(SELECTED_SHOP_COOKIE)?.value));
  const intakeAccess = await hasIntakePermission(getDatabase(), user);
  const handoverWorkspaceIds = await getHandoverService().navigation(user);
  const governanceWorkspaceIds = await getGovernanceService().navigation(user);
  const transactionWorkspaceIds = await getTransactionService().navigation(user);
  const caseWorkspaceIds = await getCustomerCaseService().navigation(user);
  const fulfilmentWorkspaceIds = await getSupplierOrderService().navigation(user);
  const portfolioWorkspaceIds = await getPortfolioService().navigation(user);
  const servicePlanAccess = await getServicePlanService().navigation(user);
  // Pilot services apply the existing membership and responsible-person checks.
  // Owners enter through shop setup; assigned operators get that exact shop URL.
  const pilotLinks: SellerPilotLink[] = (await Promise.all(workspaces.filter(({ role }) => role === "operator").map(async ({ id }) => {
    const groups = await Promise.all([
      optionalPilotLinks(async () => (await getEbayPilotService().list(user, id)).shops.map((shop) => ({ workspaceId: id, label: `${shop.name}: eBay pilot`, href: shop.href }))),
      optionalPilotLinks(async () => (await getStorefrontPilotService().list(user, id)).map((shop) => ({ workspaceId: id, label: `${shop.shopName}: storefront pilot`, href: shop.href }))),
    ]);
    return groups.flat();
  }))).flat();
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-background text-foreground">
      <a href="#main-content" className="absolute top-2 left-4 z-50 -translate-y-24 rounded-lg bg-primary px-4 py-3 text-sm font-medium text-primary-foreground focus:translate-y-0">
        Skip to dashboard
      </a>
      <SellerHeader shops={shops} rememberedShop={rememberedShop ? { id: rememberedShop.id, workspaceId: rememberedShop.workspaceId } : undefined} portfolioWorkspaceIds={portfolioWorkspaceIds} workspaces={workspaces.map(({ id, name, role }) => ({ id, name, role }))} pilotLinks={pilotLinks} platformRole={user.role} intakeAccess={intakeAccess} servicePlanAccess={servicePlanAccess} fulfilmentWorkspaceIds={fulfilmentWorkspaceIds} caseWorkspaceIds={caseWorkspaceIds} transactionWorkspaceIds={transactionWorkspaceIds} governanceWorkspaceIds={governanceWorkspaceIds} handoverWorkspaceIds={handoverWorkspaceIds}>
        {children}
        <SellerFooter />
      </SellerHeader>
    </div>
  );
}

export default function SellerLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p role="status" className="p-6 text-muted-foreground">Checking your account…</p>}><SellerLayoutContent>{children}</SellerLayoutContent></Suspense>;
}
