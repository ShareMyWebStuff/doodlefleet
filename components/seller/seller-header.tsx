"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { Brand } from "@/components/brand";
import { SignOutButton } from "@/components/sign-out-button";
import { SellerDesktopNavigation, SellerMobileNavigation, type SellerTarget } from "@/components/seller/seller-navigation";

export function SellerHeader({ workspaceRoles = {}, platformRole, intakeAccess = false, servicePlanAccess, fulfilmentWorkspaceIds = [], caseWorkspaceIds = [], transactionWorkspaceIds = [], governanceWorkspaceIds = [], handoverWorkspaceIds = [], portfolioWorkspaceIds = [] }: {
  workspaceRoles?: Record<string, "owner" | "operator" | "reviewer" | "cover">; platformRole?: string | null; intakeAccess?: boolean;
  portfolioWorkspaceIds?: string[]; fulfilmentWorkspaceIds?: string[]; caseWorkspaceIds?: string[]; transactionWorkspaceIds?: string[]; governanceWorkspaceIds?: string[]; handoverWorkspaceIds?: string[];
  servicePlanAccess?: { hasPlans: boolean; isRepresentative: boolean; workspaceIds: string[] };
} = {}) {
  const pathname = usePathname();
  const [target, setTarget] = useState<SellerTarget>("main");

  useEffect(() => {
    function syncTarget() {
      const hash = window.location.hash;
      setTarget(hash === "#your-listings" ? "main" : hash === "#create-draft" ? "create-draft" : "main");
    }

    syncTarget();
    window.addEventListener("hashchange", syncTarget);
    window.addEventListener("popstate", syncTarget);
    return () => {
      window.removeEventListener("hashchange", syncTarget);
      window.removeEventListener("popstate", syncTarget);
    };
  }, [pathname]);

  const listingProfilesRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/listing-profiles(?:\/|$)/);
  const etsyImportRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/etsy-imports(?:\/|$)/);
  const listingsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/listings(?:\/|$)/);
  const workRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/work(?:\/[a-zA-Z0-9_-]+)?$/);
  const approvalRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/approvals(?:\/[a-zA-Z0-9_-]+)?$/);
  const storefrontPilotsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/(?:storefront-pilots|shops\/[a-zA-Z0-9_-]+\/storefront-pilot)(?:\/|$)/);
  const ebayPilotsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/(?:ebay-pilots|shops\/[a-zA-Z0-9_-]+\/connections\/ebay-pilot)(?:\/|$)/);
  const paidCampaignsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/paid-campaigns(?:\/|$)/);
  const emailAudienceRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/(?:email-audience|email-campaigns)(?:\/|$)/);
  const productFeedsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/(?:product-feeds(?:\/|$)|shops\/[a-zA-Z0-9_-]+\/product-feeds(?:\/|$))/);
  const contentCalendarRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/content-calendar(?:\/|$)/);
  const brandRangeRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/brand-range(?:\/[a-zA-Z0-9_-]+)?$/);
  const shopChecklistsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/(?:shop-checklists|shops\/[a-zA-Z0-9_-]+\/checklist(?:\/[a-zA-Z0-9_-]+)?)$/);
  const shopsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/shops(?:\/setup|\/[a-zA-Z0-9_-]+\/(?:setup|connections))?$/);
  const handoversRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/handovers(?:\/|$)/);
  const activityRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/activity(?:\/|$)/);
  const portfolioRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/portfolio(?:\/|$)/);
  const performanceReviewRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/performance-reviews(?:\/|$)/);
  const transactionsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/(?:transactions(?:\/|$)|orders\/[^/]+\/transactions(?:\/|$)|shops\/[^/]+\/finance-access(?:\/|$))/);
  const customerCasesRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/(?:customer-cases(?:\/|$)|shops\/[a-zA-Z0-9_-]+\/case-access(?:\/|$))/);
  const supplierOrdersRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/(?:supplier-orders(?:\/|$)|orders\/[a-zA-Z0-9_-]+\/(?:submit|tracking)(?:\/|$)|shops\/[a-zA-Z0-9_-]+\/(?:fulfilment-access|dispatch-access)(?:\/|$))/);
  const proofsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/proofs(?:\/|$)/);
  const ordersRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/orders(?:\/|$)/);
  const connectionsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/(?:connections(?:\/|$)|shops\/[a-zA-Z0-9_-]+\/connections(?:\/|$))/);
  const artworkRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/artwork(?:\/[a-zA-Z0-9_-]+(?:\/prints\/[a-zA-Z0-9_-]+)?)?$/);
  const jobsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/(?:jobs|alerts|publishing|sync-conflicts|sync-jobs|launch-checklists)(?:\/[a-zA-Z0-9_-]+)?$/);
  const mockupRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/mockup-templates(?:\/[a-zA-Z0-9_-]+)?$/);
  const scenesRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/scene-images(?:\/|$)/);
  const mediaPackRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/media-packs(?:\/|$)/);
  const pricingRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/pricing(?:\/|$)/);
  const collectionsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/collections(?:\/|$)/);
  const suppliersRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/suppliers(?:\/|$)/);
  const productsRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/products(?:\/|$)/);
  const personalisationRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)\/personalisation-templates(?:\/|$)/);
  const workspaceRoute = pathname.match(/^\/workspaces\/([a-zA-Z0-9_-]+)(?:\/|$)/);
  const homeHref = workspaceRoute ? workspaceRoles[workspaceRoute[1]] === "cover" ? `/workspaces/${workspaceRoute[1]}/work` : `/workspaces/${workspaceRoute[1]}` : "/dashboard";
  const role = workspaceRoute ? workspaceRoles[workspaceRoute[1]] : platformRole === "seller" ? "owner" : undefined;
  const activeWorkspaceId = workspaceRoute?.[1] ?? Object.entries(workspaceRoles).find(([, role]) => role === "owner")?.[0];
  const listingsHref = workspaceRoute ? role && role !== "cover" ? `/workspaces/${workspaceRoute[1]}/listings` : undefined : platformRole === "seller" || Object.keys(workspaceRoles).length > 0 ? "/listings" : undefined;
  const listingProfilesHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/listing-profiles` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/listing-profiles" : undefined;
  const storefrontPilotsHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/storefront-pilots` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/storefront-pilots" : undefined;
  const ebayPilotsHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/ebay-pilots` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/ebay-pilots" : undefined;
  const paidCampaignsHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/paid-campaigns` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/paid-campaigns" : undefined;
  const emailAudienceHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/email-audience` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/email-audience" : undefined;
  const productFeedsHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/product-feeds` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/product-feeds" : undefined;
  const contentCalendarHref = workspaceRoute ? role && role !== "cover" ? `/workspaces/${workspaceRoute[1]}/content-calendar` : undefined : platformRole === "seller" || Object.keys(workspaceRoles).length > 0 ? "/work/content-calendar" : undefined;
  const brandRangeHref = workspaceRoute
    ? role && role !== "cover" ? `/workspaces/${workspaceRoute[1]}/brand-range` : undefined
    : platformRole === "seller" || Object.keys(workspaceRoles).length > 0 ? "/work/brand-range" : undefined;
  const shopChecklistsHref = workspaceRoute
    ? role === "owner" || role === "reviewer" ? `/workspaces/${workspaceRoute[1]}/shop-checklists` : undefined
    : platformRole === "seller" || Object.values(workspaceRoles).includes("reviewer") ? "/work/shop-checklists" : undefined;
  const shopsHref = workspaceRoute ? role === "owner" ? `/workspaces/${workspaceRoute[1]}/shops` : undefined : platformRole === "seller" ? "/shops" : undefined;
  const handoversHref = workspaceRoute ? role === "owner" || handoverWorkspaceIds.includes(workspaceRoute[1]) ? `/workspaces/${workspaceRoute[1]}/handovers` : undefined : platformRole === "seller" || handoverWorkspaceIds.length ? "/handovers" : undefined;
  const activityHref = workspaceRoute ? role === "owner" || governanceWorkspaceIds.includes(workspaceRoute[1]) ? `/workspaces/${workspaceRoute[1]}/activity` : undefined : platformRole === "seller" || governanceWorkspaceIds.length ? "/activity" : undefined;
  const transactionsHref = workspaceRoute ? role === "owner" || transactionWorkspaceIds.includes(workspaceRoute[1]) ? `/workspaces/${workspaceRoute[1]}/transactions` : undefined : platformRole === "seller" || transactionWorkspaceIds.length ? "/transactions" : undefined;
  const customerCasesHref = workspaceRoute ? role === "owner" || caseWorkspaceIds.includes(workspaceRoute[1]) ? `/workspaces/${workspaceRoute[1]}/customer-cases` : undefined : platformRole === "seller" || caseWorkspaceIds.length ? "/customer-cases" : undefined;
  const supplierOrdersHref = workspaceRoute ? role === "owner" || fulfilmentWorkspaceIds.includes(workspaceRoute[1]) ? `/workspaces/${workspaceRoute[1]}/supplier-orders` : undefined : platformRole === "seller" || fulfilmentWorkspaceIds.length ? "/work/supplier-orders" : undefined;
  const proofsHref = workspaceRoute ? role === "owner" ? `/workspaces/${workspaceRoute[1]}/proofs` : undefined : platformRole === "seller" ? "/work/proofs" : undefined;
  const ordersHref = workspaceRoute ? role === "owner" ? `/workspaces/${workspaceRoute[1]}/orders` : undefined : platformRole === "seller" ? "/orders" : undefined;
  const connectionsHref = workspaceRoute ? role === "owner" ? `/workspaces/${workspaceRoute[1]}/connections` : undefined : platformRole === "seller" ? "/connections" : undefined;
  const artworkHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/artwork` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/studio/artwork" : undefined;
  const jobsHref = workspaceRoute ? role && role !== "cover" ? `/workspaces/${workspaceRoute[1]}/jobs` : undefined : platformRole === "seller" || Object.keys(workspaceRoles).length > 0 ? "/work/jobs" : undefined;
  const notificationPreferencesHref = workspaceRoute ? role && role !== "cover" ? `/workspaces/${workspaceRoute[1]}/settings/notifications` : undefined : platformRole === "seller" || Object.keys(workspaceRoles).length > 0 ? "/settings/notifications" : undefined;
  const mockupsHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/mockup-templates` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/studio/mockup-templates" : undefined;
  const scenesHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/scene-images` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/studio/scene-images" : undefined;
  const mediaPacksHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/media-packs` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/studio/media-packs" : undefined;
  const personalisationHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/personalisation-templates` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/studio/personalisation-templates" : undefined;
  const productsHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/products` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/products" : undefined;
  const pricingHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/pricing` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/pricing" : undefined;
  const collectionsHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/collections` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/collections" : undefined;
  const suppliersHref = workspaceRoute ? role === "owner" || role === "operator" ? `/workspaces/${workspaceRoute[1]}/suppliers` : undefined : platformRole === "seller" || Object.values(workspaceRoles).includes("operator") ? "/suppliers" : undefined;
  const servicePlanHref = servicePlanAccess?.hasPlans && (servicePlanAccess.isRepresentative || (activeWorkspaceId && servicePlanAccess.workspaceIds.includes(activeWorkspaceId)))
    ? `/work/service-plan${servicePlanAccess.isRepresentative ? "" : `?workspace=${encodeURIComponent(activeWorkspaceId!)}`}` : undefined;
  const serviceInvoicesHref = servicePlanHref?.replace("/work/service-plan", "/work/service-invoices");
  const assignedClientWorkHref = servicePlanAccess?.isRepresentative || Object.values(workspaceRoles).some((role) => role === "operator" || role === "reviewer" || role === "cover") ? "/service/assigned-work" : undefined;
  const navigation = {
    activeTarget: storefrontPilotsRoute || pathname === "/storefront-pilots" ? "storefront-pilots" as const : ebayPilotsRoute || pathname === "/ebay-pilots" ? "ebay-pilots" as const : paidCampaignsRoute || pathname === "/paid-campaigns" ? "paid-campaigns" as const : emailAudienceRoute || pathname === "/email-audience" ? "email-audience" as const : productFeedsRoute || pathname === "/product-feeds" ? "product-feeds" as const : contentCalendarRoute || pathname === "/work/content-calendar" ? "content-calendar" as const : portfolioRoute || pathname === "/portfolio" ? "portfolio" as const : performanceReviewRoute || pathname === "/performance-reviews" ? "performance-reviews" as const : pathname.startsWith("/service/assigned-work") ? "assigned-client-work" as const : pathname.startsWith("/work/service-invoices") ? "service-invoices" as const : pathname.endsWith("/settings/notifications") ? "notification-preferences" as const : handoversRoute || pathname === "/handovers" ? "handovers" as const : activityRoute || pathname === "/activity" ? "activity" as const : transactionsRoute || pathname === "/transactions" ? "transactions" as const : customerCasesRoute || pathname === "/customer-cases" ? "customer-cases" as const : supplierOrdersRoute || pathname === "/work/supplier-orders" ? "supplier-orders" as const : proofsRoute || pathname === "/work/proofs" ? "proofs" as const : ordersRoute || pathname === "/orders" ? "orders" as const : listingProfilesRoute || pathname === "/listing-profiles" ? "listing-profiles" as const : listingsRoute || etsyImportRoute || pathname === "/listings" ? "your-listings" as const : connectionsRoute || pathname === "/connections" ? "connections" as const : pricingRoute || pathname === "/pricing" ? "pricing" as const : collectionsRoute || pathname === "/collections" ? "collections" as const : suppliersRoute || pathname === "/suppliers" ? "suppliers" as const : productsRoute || pathname === "/products" ? "products" as const : personalisationRoute || pathname === "/studio/personalisation-templates" ? "personalisation" as const : mediaPackRoute || pathname === "/studio/media-packs" ? "media-packs" as const : scenesRoute || pathname === "/studio/scene-images" ? "scenes" as const : mockupRoute || pathname === "/studio/mockup-templates" ? "mockups" as const : jobsRoute || pathname === "/work/jobs" ? "jobs" as const : artworkRoute || pathname === "/studio/artwork" ? "artwork" as const : shopsRoute || pathname === "/shops" ? "shops" as const : shopChecklistsRoute || pathname === "/work/shop-checklists" ? "shop-checklists" as const : brandRangeRoute || pathname === "/work/brand-range" ? "brand-range" as const : pathname === "/work/service-plan" || pathname.startsWith("/work/service-plan/") ? "service-plan" as const : pathname === "/service/enquiries" || pathname.startsWith("/service/enquiries/") ? "intake" as const : approvalRoute || pathname === "/approvals" ? "approvals" as const : workRoute || pathname === "/work" ? "work" as const : pathname === "/settings/people" ? "people" as const : pathname === homeHref ? target : null,
    onSelect: setTarget,
    homeHref,
    listingsHref,
    listingProfilesHref,
    assignedClientWorkHref,
    workHref: workspaceRoute ? `/workspaces/${workspaceRoute[1]}/work` : "/work",
    approvalsHref: workspaceRoute ? `/workspaces/${workspaceRoute[1]}/approvals` : "/approvals",
    canCreateDraft: role === "owner" || role === "operator",
    canViewWork: role === "owner" || role === "operator" || role === "cover",
    canViewHome: role !== "cover",
    canViewApprovals: role !== "cover",
    intakeAccess,
    servicePlanHref,
    serviceInvoicesHref,
    contentCalendarHref,
    productFeedsHref,
    emailAudienceHref,
    paidCampaignsHref,
    storefrontPilotsHref,
    ebayPilotsHref,
    brandRangeHref,
    shopChecklistsHref,
    shopsHref,
    connectionsHref,
    ordersHref,
    proofsHref,
    supplierOrdersHref,
    customerCasesHref,
    transactionsHref,
    portfolioHref: workspaceRoute ? role === "owner" || portfolioWorkspaceIds.includes(workspaceRoute[1]) ? `/workspaces/${workspaceRoute[1]}/portfolio` : undefined : platformRole === "seller" || portfolioWorkspaceIds.length ? "/portfolio" : undefined,
    performanceReviewsHref: transactionsHref?.replace(/\/transactions$/u, "/performance-reviews"),
    activityHref,
    handoversHref,
    notificationPreferencesHref,
    artworkHref,
    jobsHref,
    mockupsHref,
    scenesHref,
    mediaPacksHref,
    personalisationHref,
    productsHref,
    suppliersHref,
    collectionsHref,
    pricingHref,
  };

  return (
    <header className="seller-workspace-chrome shrink-0 border-b">
      <div className="mx-auto flex min-h-20 w-full max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex min-w-0 flex-col items-start gap-y-1 sm:flex-row sm:items-center sm:gap-x-5">
          <Brand />
          <span className="pl-1.5 text-sm font-medium text-muted-foreground sm:border-l sm:pl-5">Seller workspace</span>
        </div>
        <div className="hidden md:block"><SignOutButton /></div>
        <SellerMobileNavigation {...navigation} />
      </div>
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8"><SellerDesktopNavigation {...navigation} /></div>
    </header>
  );
}
