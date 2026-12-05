"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CalendarDays, ClipboardCheck, ClipboardList, FileImage, FilePlus2, Home, Inbox, LayoutList, ListChecks, Menu, Palette, Settings, ShieldCheck, Store, X } from "lucide-react";

import { Brand } from "@/components/brand";
import { SignOutButton } from "@/components/sign-out-button";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

const sellerLinks = [
  { label: "Home", href: "/dashboard", target: "main", icon: Home },
  { label: "Your listings", href: "/listings", target: "your-listings", icon: LayoutList },
  { label: "Listing profiles", href: "/listing-profiles", target: "listing-profiles", icon: ListChecks },
  { label: "Create a draft", href: "/dashboard#create-draft", target: "create-draft", icon: FilePlus2 },
  { label: "Pricing and margins", href: "/pricing", target: "pricing", icon: LayoutList },
  { label: "Collections and sets", href: "/collections", target: "collections", icon: LayoutList },
  { label: "Suppliers and samples", href: "/suppliers", target: "suppliers", icon: ClipboardCheck },
  { label: "Products", href: "/products", target: "products", icon: LayoutList },
  { label: "Product feeds", href: "/product-feeds", target: "product-feeds", icon: LayoutList },
  { label: "Email audience", href: "/email-audience", target: "email-audience", icon: Inbox },
  { label: "Shops", href: "/shops", target: "shops", icon: Store },
  { label: "Supplier submissions", href: "/work/supplier-orders", target: "supplier-orders", icon: ClipboardList },
  { label: "Proof queue", href: "/work/proofs", target: "proofs", icon: ClipboardCheck },
  { label: "All orders", href: "/orders", target: "orders", icon: ClipboardList },
  { label: "Customer cases", href: "/customer-cases", target: "customer-cases", icon: Inbox },
  { label: "Transactions and reconciliation", href: "/transactions", target: "transactions", icon: LayoutList },
  { label: "Portfolio examples", href: "/portfolio", target: "portfolio", icon: FileImage },
  { label: "Performance review", href: "/performance-reviews", target: "performance-reviews", icon: ClipboardList },
  { label: "Connections", href: "/connections", target: "connections", icon: ShieldCheck },
  { label: "Owned storefront", href: "/storefront-pilots", target: "storefront-pilots", icon: Store },
  { label: "eBay pilot", href: "/ebay-pilots", target: "ebay-pilots", icon: ShieldCheck },
  { label: "Studio · Artwork", href: "/studio/artwork", target: "artwork", icon: FileImage },
  { label: "Mockup templates", href: "/studio/mockup-templates", target: "mockups", icon: FileImage },
  { label: "Scene images", href: "/studio/scene-images", target: "scenes", icon: FileImage },
  { label: "Media packs", href: "/studio/media-packs", target: "media-packs", icon: FileImage },
  { label: "Personalisation templates", href: "/studio/personalisation-templates", target: "personalisation", icon: FileImage },
  { label: "Work", href: "/work", target: "work", icon: ClipboardList },
  { label: "Assigned client work", href: "/service/assigned-work", target: "assigned-client-work", icon: ClipboardList },
  { label: "Jobs and alerts", href: "/work/jobs", target: "jobs", icon: ClipboardList },
  { label: "Content calendar", href: "/work/content-calendar", target: "content-calendar", icon: CalendarDays },
  { label: "Paid campaigns", href: "/paid-campaigns", target: "paid-campaigns", icon: ClipboardCheck },
  { label: "Brand and range", href: "/work/brand-range", target: "brand-range", icon: Palette },
  { label: "Shop checks", href: "/work/shop-checklists", target: "shop-checklists", icon: ShieldCheck },
  { label: "Service plan", href: "/work/service-plan", target: "service-plan", icon: ListChecks },
  { label: "Service invoices", href: "/work/service-invoices", target: "service-invoices", icon: ListChecks },
  { label: "Approvals", href: "/approvals", target: "approvals", icon: ClipboardCheck },
  { label: "Service enquiries", href: "/service/enquiries", target: "intake", icon: Inbox },
  { label: "Exports and handover", href: "/handovers", target: "handovers", icon: ClipboardCheck },
  { label: "Activity and retention", href: "/activity", target: "activity", icon: ShieldCheck },
  { label: "Settings", href: "/settings/people", target: "people", icon: Settings },
  { label: "Notification preferences", href: "/settings/notifications", target: "notification-preferences", icon: Settings },
] as const;

export type SellerTarget = (typeof sellerLinks)[number]["target"];
type Destination = SellerTarget | "public-page";
type NavigationDestinations = { storefrontPilotsHref?: string; ebayPilotsHref?: string; paidCampaignsHref?: string; emailAudienceHref?: string; productFeedsHref?: string; contentCalendarHref?: string; homeHref?: string; listingsHref?: string; listingProfilesHref?: string; workHref?: string; assignedClientWorkHref?: string; approvalsHref?: string; servicePlanHref?: string; serviceInvoicesHref?: string; brandRangeHref?: string; shopChecklistsHref?: string; shopsHref?: string; connectionsHref?: string; artworkHref?: string; jobsHref?: string; mockupsHref?: string; scenesHref?: string; mediaPacksHref?: string; personalisationHref?: string; productsHref?: string; suppliersHref?: string; collectionsHref?: string; pricingHref?: string; ordersHref?: string; proofsHref?: string; supplierOrdersHref?: string; customerCasesHref?: string; transactionsHref?: string; performanceReviewsHref?: string; portfolioHref?: string; activityHref?: string; handoversHref?: string; notificationPreferencesHref?: string };
type SellerNavigationProps = NavigationDestinations & {
  activeTarget: SellerTarget | null; onSelect: (target: SellerTarget) => void; canCreateDraft?: boolean; canViewWork?: boolean; canViewHome?: boolean; canViewApprovals?: boolean; intakeAccess?: boolean;
};

function navigationHref(target: SellerTarget, fallback: string, { storefrontPilotsHref = "/storefront-pilots", ebayPilotsHref = "/ebay-pilots", paidCampaignsHref = "/paid-campaigns", emailAudienceHref = "/email-audience", productFeedsHref = "/product-feeds", contentCalendarHref = "/work/content-calendar", homeHref = "/dashboard", listingsHref = "/listings", listingProfilesHref = "/listing-profiles", workHref = "/work", assignedClientWorkHref = "/service/assigned-work", approvalsHref = "/approvals", servicePlanHref = "/work/service-plan", serviceInvoicesHref = "/work/service-invoices", brandRangeHref = "/work/brand-range", shopChecklistsHref = "/work/shop-checklists", shopsHref = "/shops", connectionsHref = "/connections", artworkHref = "/studio/artwork", jobsHref = "/work/jobs", mockupsHref = "/studio/mockup-templates", scenesHref = "/studio/scene-images", mediaPacksHref = "/studio/media-packs", personalisationHref = "/studio/personalisation-templates", productsHref = "/products", suppliersHref = "/suppliers", collectionsHref = "/collections", pricingHref = "/pricing", ordersHref = "/orders", proofsHref = "/work/proofs", supplierOrdersHref = "/work/supplier-orders", customerCasesHref = "/customer-cases", transactionsHref = "/transactions", performanceReviewsHref = "/performance-reviews", portfolioHref = "/portfolio", activityHref = "/activity", handoversHref = "/handovers", notificationPreferencesHref = "/settings/notifications" }: NavigationDestinations) {
  if (target === "storefront-pilots") return storefrontPilotsHref;
  if (target === "ebay-pilots") return ebayPilotsHref;
  if (target === "paid-campaigns") return paidCampaignsHref;
  if (target === "notification-preferences") return notificationPreferencesHref;
  if (target === "content-calendar") return contentCalendarHref;
  if (target === "product-feeds") return productFeedsHref;
  if (target === "email-audience") return emailAudienceHref;
  if (target === "main") return homeHref;
  if (target === "your-listings") return listingsHref;
  if (target === "listing-profiles") return listingProfilesHref;
  if (target === "create-draft") return `${homeHref}#${target}`;
  if (target === "pricing") return pricingHref;
  if (target === "handovers") return handoversHref;
  if (target === "activity") return activityHref;
  if (target === "portfolio") return portfolioHref;
  if (target === "performance-reviews") return performanceReviewsHref;
  if (target === "transactions") return transactionsHref;
  if (target === "customer-cases") return customerCasesHref;
  if (target === "supplier-orders") return supplierOrdersHref;
  if (target === "proofs") return proofsHref;
  if (target === "orders") return ordersHref;
  if (target === "collections") return collectionsHref;
  if (target === "suppliers") return suppliersHref;
  if (target === "products") return productsHref;
  if (target === "connections") return connectionsHref;
  if (target === "shops") return shopsHref;
  if (target === "artwork") return artworkHref;
  if (target === "jobs") return jobsHref;
  if (target === "mockups") return mockupsHref;
  if (target === "scenes") return scenesHref;
  if (target === "media-packs") return mediaPacksHref;
  if (target === "personalisation") return personalisationHref;
  if (target === "work") return workHref;
  if (target === "assigned-client-work") return assignedClientWorkHref;
  if (target === "approvals") return approvalsHref;
  if (target === "service-plan") return servicePlanHref;
  if (target === "service-invoices") return serviceInvoicesHref;
  if (target === "brand-range") return brandRangeHref;
  if (target === "shop-checklists") return shopChecklistsHref;
  return fallback;
}

export function SellerDesktopNavigation({ activeTarget, onSelect, canCreateDraft = true, canViewWork = true, canViewHome = true, canViewApprovals = true, intakeAccess = false, ...destinations }: SellerNavigationProps) {
  const links = sellerLinks.filter((link) => link.target === "main" ? canViewHome : link.target === "approvals" ? canViewApprovals : link.target === "storefront-pilots" ? Boolean(destinations.storefrontPilotsHref) : link.target === "ebay-pilots" ? Boolean(destinations.ebayPilotsHref) : link.target === "paid-campaigns" ? Boolean(destinations.paidCampaignsHref) : link.target === "email-audience" ? Boolean(destinations.emailAudienceHref) : link.target === "product-feeds" ? Boolean(destinations.productFeedsHref) : link.target === "content-calendar" ? Boolean(destinations.contentCalendarHref) : link.target === "notification-preferences" ? Boolean(destinations.notificationPreferencesHref) : link.target === "handovers" ? Boolean(destinations.handoversHref) : link.target === "activity" ? Boolean(destinations.activityHref) : link.target === "portfolio" ? Boolean(destinations.portfolioHref) : link.target === "performance-reviews" ? Boolean(destinations.performanceReviewsHref) : link.target === "transactions" ? Boolean(destinations.transactionsHref) : link.target === "customer-cases" ? Boolean(destinations.customerCasesHref) : link.target === "listing-profiles" ? Boolean(destinations.listingProfilesHref) : link.target === "your-listings" ? Boolean(destinations.listingsHref) : link.target === "create-draft" ? canCreateDraft : link.target === "assigned-client-work" ? Boolean(destinations.assignedClientWorkHref) : link.target === "work" ? canViewWork : link.target === "intake" ? intakeAccess : link.target === "service-invoices" ? Boolean(destinations.serviceInvoicesHref) : link.target === "service-plan" ? Boolean(destinations.servicePlanHref) : link.target === "brand-range" ? Boolean(destinations.brandRangeHref) : link.target === "shop-checklists" ? Boolean(destinations.shopChecklistsHref) : link.target === "supplier-orders" ? Boolean(destinations.supplierOrdersHref) : link.target === "proofs" ? Boolean(destinations.proofsHref) : link.target === "orders" ? Boolean(destinations.ordersHref) : link.target === "connections" ? Boolean(destinations.connectionsHref) : link.target === "shops" ? Boolean(destinations.shopsHref) : link.target === "artwork" ? Boolean(destinations.artworkHref) : link.target === "jobs" ? Boolean(destinations.jobsHref) : link.target === "mockups" ? Boolean(destinations.mockupsHref) : link.target === "scenes" ? Boolean(destinations.scenesHref) : link.target === "media-packs" ? Boolean(destinations.mediaPacksHref) : link.target === "personalisation" ? Boolean(destinations.personalisationHref) : link.target === "products" ? Boolean(destinations.productsHref) : link.target === "suppliers" ? Boolean(destinations.suppliersHref) : link.target === "collections" ? Boolean(destinations.collectionsHref) : link.target === "pricing" ? Boolean(destinations.pricingHref) : true);
  return (
    <nav aria-label="Seller navigation" className="hidden flex-wrap items-center gap-2 pb-1 md:flex">
      {links.map(({ label, href, target, icon: Icon }) => (
        <Link key={href} href={navigationHref(target, href, destinations)} prefetch={target === "storefront-pilots" || target === "ebay-pilots" || target === "paid-campaigns" || target === "email-audience" || target === "product-feeds" || target === "listing-profiles" || target === "your-listings" || target === "work" || target === "assigned-client-work" || target === "approvals" || target === "intake" || target === "service-plan" || target === "service-invoices" || target === "brand-range" || target === "shop-checklists" || target === "shops" || target === "connections" || target === "artwork" || target === "jobs" || target === "mockups" || target === "scenes" || target === "media-packs" || target === "personalisation" || target === "products" || target === "suppliers" || target === "collections" || target === "pricing" || target === "orders" || target === "proofs" || target === "supplier-orders" || target === "customer-cases" || target === "transactions" || target === "performance-reviews" || target === "portfolio" || target === "activity" || target === "handovers" || target === "notification-preferences" ? false : undefined} onNavigate={() => onSelect(target)} aria-current={activeTarget === target ? (target === "storefront-pilots" || target === "ebay-pilots" || target === "paid-campaigns" || target === "email-audience" || target === "product-feeds" || target === "main" || target === "listing-profiles" || target === "your-listings" || target === "people" || target === "work" || target === "assigned-client-work" || target === "approvals" || target === "intake" || target === "service-plan" || target === "service-invoices" || target === "brand-range" || target === "shop-checklists" || target === "shops" || target === "connections" || target === "artwork" || target === "jobs" || target === "mockups" || target === "scenes" || target === "media-packs" || target === "personalisation" || target === "products" || target === "suppliers" || target === "collections" || target === "pricing" || target === "orders" || target === "proofs" || target === "supplier-orders" || target === "customer-cases" || target === "transactions" || target === "performance-reviews" || target === "portfolio" || target === "activity" || target === "handovers" || target === "notification-preferences" ? "page" : "location") : undefined} className="inline-flex min-h-12 items-center gap-2 rounded-t-lg border-b-2 border-transparent px-4 py-3 text-sm font-medium hover:bg-accent hover:text-primary aria-[current]:border-secondary aria-[current]:text-secondary">
          <Icon className="size-4 shrink-0" aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function SellerMobileNavigation({ activeTarget, onSelect, canCreateDraft = true, canViewWork = true, canViewHome = true, canViewApprovals = true, intakeAccess = false, ...destinations }: SellerNavigationProps) {
  const links = sellerLinks.filter((link) => link.target === "main" ? canViewHome : link.target === "approvals" ? canViewApprovals : link.target === "storefront-pilots" ? Boolean(destinations.storefrontPilotsHref) : link.target === "ebay-pilots" ? Boolean(destinations.ebayPilotsHref) : link.target === "paid-campaigns" ? Boolean(destinations.paidCampaignsHref) : link.target === "email-audience" ? Boolean(destinations.emailAudienceHref) : link.target === "product-feeds" ? Boolean(destinations.productFeedsHref) : link.target === "content-calendar" ? Boolean(destinations.contentCalendarHref) : link.target === "notification-preferences" ? Boolean(destinations.notificationPreferencesHref) : link.target === "handovers" ? Boolean(destinations.handoversHref) : link.target === "activity" ? Boolean(destinations.activityHref) : link.target === "portfolio" ? Boolean(destinations.portfolioHref) : link.target === "performance-reviews" ? Boolean(destinations.performanceReviewsHref) : link.target === "transactions" ? Boolean(destinations.transactionsHref) : link.target === "customer-cases" ? Boolean(destinations.customerCasesHref) : link.target === "listing-profiles" ? Boolean(destinations.listingProfilesHref) : link.target === "your-listings" ? Boolean(destinations.listingsHref) : link.target === "create-draft" ? canCreateDraft : link.target === "assigned-client-work" ? Boolean(destinations.assignedClientWorkHref) : link.target === "work" ? canViewWork : link.target === "intake" ? intakeAccess : link.target === "service-invoices" ? Boolean(destinations.serviceInvoicesHref) : link.target === "service-plan" ? Boolean(destinations.servicePlanHref) : link.target === "brand-range" ? Boolean(destinations.brandRangeHref) : link.target === "shop-checklists" ? Boolean(destinations.shopChecklistsHref) : link.target === "supplier-orders" ? Boolean(destinations.supplierOrdersHref) : link.target === "proofs" ? Boolean(destinations.proofsHref) : link.target === "orders" ? Boolean(destinations.ordersHref) : link.target === "connections" ? Boolean(destinations.connectionsHref) : link.target === "shops" ? Boolean(destinations.shopsHref) : link.target === "artwork" ? Boolean(destinations.artworkHref) : link.target === "jobs" ? Boolean(destinations.jobsHref) : link.target === "mockups" ? Boolean(destinations.mockupsHref) : link.target === "scenes" ? Boolean(destinations.scenesHref) : link.target === "media-packs" ? Boolean(destinations.mediaPacksHref) : link.target === "personalisation" ? Boolean(destinations.personalisationHref) : link.target === "products" ? Boolean(destinations.productsHref) : link.target === "suppliers" ? Boolean(destinations.suppliersHref) : link.target === "collections" ? Boolean(destinations.collectionsHref) : link.target === "pricing" ? Boolean(destinations.pricingHref) : true);
  const [open, setOpen] = useState(false);
  const destination = useRef<Destination | null>(null);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 48rem)");
    const closeOnDesktop = () => {
      if (desktop.matches) {
        destination.current = null;
        setOpen(false);
      }
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  function navigate(target: Destination) {
    destination.current = target;
    if (target !== "public-page") onSelect(target);
    setOpen(false);
  }

  return (
    <Sheet open={open} onOpenChange={(nextOpen) => {
      if (nextOpen) destination.current = null;
      setOpen(nextOpen);
    }}>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" aria-label="Open seller menu" className="h-11 gap-2 border-input px-3 text-sm md:hidden">
          <Menu className="size-4" aria-hidden="true" />
          Menu
        </Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="seller-workspace-chrome h-dvh gap-0 overflow-y-auto data-[side=right]:w-[min(100%,24rem)] motion-reduce:animate-none motion-reduce:transition-none"
        onCloseAutoFocus={(event) => {
          const target = destination.current;
          destination.current = null;
          if (!target) return;

          // Escape and the close button retain Radix's normal trigger restore.
          // Link selection instead moves focus after the modal trap is removed.
          event.preventDefault();
          if (target === "public-page") return;
          requestAnimationFrame(() => {
            const section = target === "storefront-pilots" || target === "ebay-pilots" || target === "paid-campaigns" || target === "email-audience" || target === "product-feeds" || target === "main" || target === "listing-profiles" || target === "your-listings" || target === "people" || target === "work" || target === "assigned-client-work" || target === "approvals" || target === "intake" || target === "service-plan" || target === "service-invoices" || target === "brand-range" || target === "shop-checklists" || target === "shops" || target === "connections" || target === "artwork" || target === "jobs" || target === "mockups" || target === "scenes" || target === "media-packs" || target === "personalisation" || target === "products" || target === "suppliers" || target === "collections" || target === "pricing" || target === "orders"
              ? document.querySelector<HTMLElement>("main")
              : document.getElementById(target);
            section?.focus({ preventScroll: true });
            section?.scrollIntoView({ block: "start", inline: "nearest" });
          });
        }}
      >
        <SheetHeader className="gap-3 border-b px-5 pt-5 pb-5">
          <div className="flex items-center justify-between gap-2">
            <Brand className="gap-0 [&>span]:text-2xl" onClick={() => navigate("public-page")} />
            <SheetClose asChild>
              <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Close seller menu">
                <X className="size-5" aria-hidden="true" />
              </Button>
            </SheetClose>
          </div>
          <SheetTitle className="text-lg font-semibold">Seller workspace</SheetTitle>
          <SheetDescription>Your listings, drafts, work, approvals and account.</SheetDescription>
        </SheetHeader>

        <nav aria-label="Seller mobile navigation" className="flex-1 space-y-2 px-5 py-5">
          {links.map(({ label, href, target, icon: Icon }) => (
            <Link key={href} href={navigationHref(target, href, destinations)} prefetch={target === "storefront-pilots" || target === "ebay-pilots" || target === "paid-campaigns" || target === "email-audience" || target === "product-feeds" || target === "listing-profiles" || target === "your-listings" || target === "work" || target === "assigned-client-work" || target === "approvals" || target === "intake" || target === "service-plan" || target === "service-invoices" || target === "brand-range" || target === "shop-checklists" || target === "shops" || target === "connections" || target === "artwork" || target === "jobs" || target === "mockups" || target === "scenes" || target === "media-packs" || target === "personalisation" || target === "products" || target === "suppliers" || target === "collections" || target === "pricing" || target === "orders" || target === "proofs" || target === "supplier-orders" || target === "customer-cases" || target === "transactions" || target === "performance-reviews" || target === "portfolio" || target === "activity" || target === "handovers" || target === "notification-preferences" ? false : undefined} onNavigate={() => navigate(target)} aria-current={activeTarget === target ? (target === "storefront-pilots" || target === "ebay-pilots" || target === "paid-campaigns" || target === "email-audience" || target === "product-feeds" || target === "main" || target === "listing-profiles" || target === "your-listings" || target === "people" || target === "work" || target === "assigned-client-work" || target === "approvals" || target === "intake" || target === "service-plan" || target === "service-invoices" || target === "brand-range" || target === "shop-checklists" || target === "shops" || target === "connections" || target === "artwork" || target === "jobs" || target === "mockups" || target === "scenes" || target === "media-packs" || target === "personalisation" || target === "products" || target === "suppliers" || target === "collections" || target === "pricing" || target === "orders" || target === "proofs" || target === "supplier-orders" || target === "customer-cases" || target === "transactions" || target === "performance-reviews" || target === "portfolio" || target === "activity" || target === "handovers" || target === "notification-preferences" ? "page" : "location") : undefined} className="flex min-h-12 items-center gap-3 rounded-t-lg border-b-2 border-transparent px-3 py-3 text-base font-medium hover:bg-accent hover:text-primary aria-[current]:border-secondary aria-[current]:text-secondary">
              <Icon className="size-5 shrink-0" aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>

        <SheetFooter className="border-t bg-background px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] [&>div]:items-stretch [&_button]:w-full [&_p]:text-left">
          <SignOutButton />
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
