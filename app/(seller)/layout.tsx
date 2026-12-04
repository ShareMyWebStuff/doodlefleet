import { Suspense } from "react";

import { SellerFooter } from "@/components/seller/seller-footer";
import { SellerHeader } from "@/components/seller/seller-header";
import { requireWorkspacePageSession } from "@/lib/workspaces/pages";
import { getDatabase } from "@/lib/db";
import { listAccessibleWorkspaces } from "@/lib/workspaces/access";
import { hasIntakePermission } from "@/lib/service-desk/access";
import { getHandoverService } from "@/lib/handover/runtime";
import { getGovernanceService } from "@/lib/governance/runtime";
import { getPortfolioService } from "@/lib/portfolio/runtime";
import { getTransactionService } from "@/lib/transactions/runtime";
import { getCustomerCaseService } from "@/lib/customer-cases/runtime";
import { getSupplierOrderService } from "@/lib/supplier-orders/runtime";
import { getServicePlanService } from "@/lib/service-plans/runtime";

async function SellerLayoutContent({ children }: { children: React.ReactNode }) {
  const { user } = await requireWorkspacePageSession();
  const workspaces = await listAccessibleWorkspaces(getDatabase(), user, { includeCover: true });
  const workspaceRoles = Object.fromEntries(workspaces.map(({ id, role }) => [id, role]));
  const intakeAccess = await hasIntakePermission(getDatabase(), user);
  const handoverWorkspaceIds = await getHandoverService().navigation(user);
  const governanceWorkspaceIds = await getGovernanceService().navigation(user);
  const transactionWorkspaceIds = await getTransactionService().navigation(user);
  const caseWorkspaceIds = await getCustomerCaseService().navigation(user);
  const fulfilmentWorkspaceIds = await getSupplierOrderService().navigation(user);
  const portfolioWorkspaceIds = await getPortfolioService().navigation(user);
  const servicePlanAccess = await getServicePlanService().navigation(user);
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-background text-foreground">
      <a href="#main-content" className="absolute top-2 left-4 z-50 -translate-y-24 rounded-lg bg-primary px-4 py-3 text-sm font-medium text-primary-foreground focus:translate-y-0">
        Skip to dashboard
      </a>
      <SellerHeader portfolioWorkspaceIds={portfolioWorkspaceIds} workspaceRoles={workspaceRoles} platformRole={user.role} intakeAccess={intakeAccess} servicePlanAccess={servicePlanAccess} fulfilmentWorkspaceIds={fulfilmentWorkspaceIds} caseWorkspaceIds={caseWorkspaceIds} transactionWorkspaceIds={transactionWorkspaceIds} governanceWorkspaceIds={governanceWorkspaceIds} handoverWorkspaceIds={handoverWorkspaceIds} />
      <div className="flex flex-1 flex-col">{children}</div>
      <SellerFooter />
    </div>
  );
}

export default function SellerLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<p role="status" className="p-6 text-muted-foreground">Checking your account…</p>}><SellerLayoutContent>{children}</SellerLayoutContent></Suspense>;
}
