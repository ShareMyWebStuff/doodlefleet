export type SellerWorkspace = {
  id: string;
  name: string;
  role: "owner" | "operator" | "reviewer" | "cover";
};

export type SellerPilotLink = { workspaceId: string; label: string; href: string };

export type SellerNavigationInput = {
  pathname: string;
  hash?: string;
  workspaceId?: string;
  shopId?: string;
  workspaces?: SellerWorkspace[];
  platformRole?: string | null;
  intakeAccess?: boolean;
  servicePlanAccess?: { hasPlans: boolean; isRepresentative: boolean; workspaceIds: string[] };
  fulfilmentWorkspaceIds?: string[];
  caseWorkspaceIds?: string[];
  transactionWorkspaceIds?: string[];
  governanceWorkspaceIds?: string[];
  handoverWorkspaceIds?: string[];
  portfolioWorkspaceIds?: string[];
  pilotLinks?: SellerPilotLink[];
};

export type SellerNavigationLink = {
  id: string;
  label: string;
  href: string;
  active: boolean;
  location?: boolean;
};

export type SellerNavigationGroup = {
  id: string;
  label: string;
  links: SellerNavigationLink[];
  active: boolean;
};

export type SellerNavigationModel = {
  primary: SellerNavigationGroup[];
  more: SellerNavigationGroup[];
  account: SellerNavigationGroup;
  activeWorkspace?: SellerWorkspace;
  workspaceChoices: (SellerWorkspace & { href: string })[];
  homeHref: string;
  workProminent: boolean;
};

function workspaceHome(workspace: SellerWorkspace) {
  const base = `/workspaces/${encodeURIComponent(workspace.id)}`;
  return workspace.role === "owner" ? "/dashboard" : workspace.role === "cover" ? `${base}/work` : base;
}

// Specific shop/order routes precede their broad parent destinations. The same
// result drives current-page marking and opening disclosures in both menus.
function currentDestination(pathname: string, localPath: string, hash: string): string | null {
  const path = localPath || pathname;
  const matches: [string, RegExp][] = [
    ["notification-preferences", /^\/(?:settings\/notifications)(?:\/|$)/u],
    ["people", /^\/settings\/people(?:\/|$)/u],
    ["assigned-client-work", /^\/service\/assigned-work(?:\/|$)/u],
    ["service-invoices", /^\/work\/service-invoices(?:\/|$)/u],
    ["service-plan", /^\/work\/service-plan(?:\/|$)/u],
    ["intake", /^\/service\/enquiries(?:\/|$)/u],
    ["transactions", /^\/(?:transactions(?:\/|$)|orders\/[^/]+\/transactions(?:\/|$)|shops\/[^/]+\/finance-access(?:\/|$))/u],
    ["customer-cases", /^\/(?:customer-cases(?:\/|$)|shops\/[^/]+\/case-access(?:\/|$))/u],
    ["supplier-orders", /^\/(?:supplier-orders(?:\/|$)|work\/supplier-orders(?:\/|$)|orders\/[^/]+\/(?:submit|tracking)(?:\/|$)|shops\/[^/]+\/(?:fulfilment-access|dispatch-access)(?:\/|$))/u],
    ["product-feeds", /^\/(?:product-feeds(?:\/|$)|shops\/[^/]+\/product-feeds(?:\/|$))/u],
    ["shop-checklists", /^\/(?:shop-checklists(?:\/|$)|work\/shop-checklists(?:\/|$)|shops\/[^/]+\/checklist(?:\/|$))/u],
    ["connections", /^\/(?:connections(?:\/|$)|shops\/[^/]+\/connections(?:\/|$))/u],
    ["shops", /^\/(?:storefront-pilots|ebay-pilots)(?:\/|$)/u],
    ["listing-profiles", /^\/listing-profiles(?:\/|$)/u],
    ["your-listings", /^\/(?:(?:listings|etsy-imports)(?:\/|$)|shops\/[^/]+\/listings(?:\/|$))/u],
    ["artwork", /^\/(?:studio\/)?artwork(?:\/|$)/u],
    ["mockups", /^\/(?:studio\/)?mockup-templates(?:\/|$)/u],
    ["scenes", /^\/(?:studio\/)?scene-images(?:\/|$)/u],
    ["media-packs", /^\/(?:studio\/)?media-packs(?:\/|$)/u],
    ["personalisation", /^\/(?:studio\/)?personalisation-templates(?:\/|$)/u],
    ["jobs", /^\/(?:work\/)?(?:jobs|alerts|publishing|sync-conflicts|sync-jobs|launch-checklists)(?:\/|$)/u],
    ["content-calendar", /^\/(?:work\/)?content-calendar(?:\/|$)/u],
    ["brand-range", /^\/(?:work\/)?brand-range(?:\/|$)/u],
    ["proofs", /^\/(?:work\/)?proofs(?:\/|$)/u],
    ["approvals", /^\/approvals(?:\/|$)/u],
    ["work", /^\/work(?:\/|$)/u],
    ...["products", "pricing", "collections", "suppliers", "shops", "orders", "paid-campaigns", "portfolio", "performance-reviews", "activity", "handovers"].map((id): [string, RegExp] => [id, new RegExp(`^/${id}(?:/|$)`, "u")]),
    ["email-audience", /^\/email-(?:audience|campaigns)(?:\/|$)/u],
    ["admin", /^\/admin(?:\/|$)/u],
  ];
  const destination = matches.find(([, expression]) => expression.test(path))?.[0];
  if (destination) return destination;
  if (pathname === "/dashboard" || localPath === "/") return hash === "#create-draft" ? "create-draft" : "main";
  return null;
}

/** Navigation hints only: destinations retain their server-side access checks. */
export function buildSellerNavigation(input: SellerNavigationInput): SellerNavigationModel {
  const { pathname, workspaces = [], platformRole, servicePlanAccess } = input;
  const workspaceRoute = pathname.match(/^\/workspaces\/([^/]+)(\/.*)?$/u);
  const queryContext = /^\/(?:settings\/|work\/service-(?:plan|invoices)(?:\/|$))/u.test(pathname)
    ? workspaces.find((workspace) => workspace.id === input.workspaceId) : undefined;
  const explicitWorkspaceId = workspaceRoute?.[1] ?? queryContext?.id;
  const activeWorkspace = explicitWorkspaceId
    ? workspaces.find((workspace) => workspace.id === explicitWorkspaceId)
    : workspaces.find((workspace) => workspace.role === "owner")
      ?? workspaces.find((workspace) => workspace.role !== "cover") ?? workspaces[0];
  const role = explicitWorkspaceId ? activeWorkspace?.role : platformRole === "seller" ? "owner" : undefined;
  const availableRoles = explicitWorkspaceId ? role ? [role] : [] : workspaces.map((workspace) => workspace.role);
  const hasRole = (...roles: SellerWorkspace["role"][]) => roles.some((entry) => availableRoles.includes(entry))
    || (!explicitWorkspaceId && platformRole === "seller" && roles.includes("owner"));
  const canEdit = hasRole("owner", "operator");
  const canRead = hasRole("owner", "operator", "reviewer");
  const canOwn = hasRole("owner");
  const canWork = hasRole("owner", "operator", "cover");
  const homeHref = activeWorkspace ? workspaceHome(activeWorkspace) : platformRole === "admin" ? "/admin" : "/dashboard";
  const base = explicitWorkspaceId ? `/workspaces/${encodeURIComponent(explicitWorkspaceId)}` : null;
  const href = (globalHref: string, localSuffix: string) => base ? `${base}/${localSuffix}` : globalHref;
  const listingsHref = input.shopId && activeWorkspace ? `/workspaces/${encodeURIComponent(activeWorkspace.id)}/shops/${encodeURIComponent(input.shopId)}/listings` : href("/listings", "listings");
  const grant = (ids: string[] = []) => canOwn || (explicitWorkspaceId ? ids.includes(explicitWorkspaceId) : ids.length > 0);
  const active = currentDestination(pathname, workspaceRoute ? workspaceRoute[2] ?? "/" : "", input.hash ?? "");
  const link = (id: string, label: string, destination: string, visible: boolean): SellerNavigationLink[] => visible
    ? [{ id, label, href: destination, active: active === id, ...(id === "create-draft" ? { location: true } : {}) }] : [];
  const group = (id: string, label: string, links: SellerNavigationLink[]): SellerNavigationGroup => ({ id, label, links, active: links.some((entry) => entry.active) });
  const planVisible = servicePlanAccess?.hasPlans === true && (servicePlanAccess.isRepresentative
    || !!activeWorkspace && servicePlanAccess.workspaceIds.includes(activeWorkspace.id));
  const planHref = `/work/service-plan${servicePlanAccess?.isRepresentative ? "" : activeWorkspace ? `?workspace=${encodeURIComponent(activeWorkspace.id)}` : ""}`;
  const isAssigned = servicePlanAccess?.isRepresentative === true || workspaces.some((workspace) => workspace.role !== "owner");
  const workProminent = isAssigned || planVisible;
  const assignedPilots = (input.pilotLinks ?? []).filter((pilot) =>
    (!explicitWorkspaceId || pilot.workspaceId === explicitWorkspaceId)
    && workspaces.some((workspace) => workspace.id === pilot.workspaceId && workspace.role === "operator"));
  const coverWorkspace = workspaces.find((workspace) => workspace.role === "cover");
  const globalWorkHref = coverWorkspace && !hasRole("owner", "operator")
    ? workspaceHome(coverWorkspace) : "/work";
  const work = group("work", "Work", [
    ...link("work", "My work", href(globalWorkHref, "work"), canWork),
    ...link("assigned-client-work", "Assigned client work", "/service/assigned-work", isAssigned),
    ...link("approvals", "Approvals", href("/approvals", "approvals"), canRead),
    ...link("jobs", "Jobs and alerts", href("/work/jobs", "jobs"), canRead),
    ...link("service-plan", "Service plan", planHref, planVisible),
    ...link("service-invoices", "Service invoices", planHref.replace("/work/service-plan", "/work/service-invoices"), planVisible),
    ...link("intake", "Service enquiries", "/service/enquiries", input.intakeAccess === true),
  ]);
  const primary = [
    group("home", "Home", link("main", "Home", homeHref, canRead)),
    ...(workProminent ? [work] : []),
    group("studio", "Studio", [
      ...link("artwork", "Artwork", href("/studio/artwork", "artwork"), canEdit),
      ...link("mockups", "Mockup templates", href("/studio/mockup-templates", "mockup-templates"), canEdit),
      ...link("scenes", "Scene images", href("/studio/scene-images", "scene-images"), canEdit),
      ...link("media-packs", "Media packs", href("/studio/media-packs", "media-packs"), canEdit),
      ...link("personalisation", "Personalisation templates", href("/studio/personalisation-templates", "personalisation-templates"), canEdit),
    ]),
    group("catalogue", "Catalogue", [
      ...link("products", "Products", href("/products", "products"), canEdit),
      ...link("pricing", "Pricing and margins", href("/pricing", "pricing"), canEdit),
      ...link("collections", "Collections and sets", href("/collections", "collections"), canEdit),
      ...link("suppliers", "Suppliers and samples", href("/suppliers", "suppliers"), canEdit),
    ]),
    group("listings", "Listings", [
      ...link("your-listings", "Your listings", listingsHref, canRead),
      ...link("listing-profiles", "Listing profiles", href("/listing-profiles", "listing-profiles"), canEdit),
      ...link("create-draft", "Create a draft", `${homeHref}#create-draft`, canEdit),
    ]),
    group("shops", "Shops", [
      ...link("shops", "Shops", href("/shops", "shops"), canOwn),
      ...link("connections", "Connections", href("/connections", "connections"), canOwn),
      ...assignedPilots.map((pilot): SellerNavigationLink => ({
        id: `pilot:${pilot.href}`, label: pilot.label, href: pilot.href,
        active: pathname === pilot.href || pathname.startsWith(`${pilot.href}/`),
      })),
    ]),
  ].filter((entry) => entry.links.length > 0);
  const more = [
    ...(!workProminent ? [work] : []),
    group("marketing", "Marketing and brand", [
      ...link("brand-range", "Brand and range", href("/work/brand-range", "brand-range"), canRead),
      ...link("content-calendar", "Content calendar", href("/work/content-calendar", "content-calendar"), canRead),
      ...link("product-feeds", "Product feeds", href("/product-feeds", "product-feeds"), canEdit),
      ...link("email-audience", "Email audience", href("/email-audience", "email-audience"), canEdit),
      ...link("paid-campaigns", "Paid campaigns", href("/paid-campaigns", "paid-campaigns"), canEdit),
    ]),
    group("orders", "Orders and fulfilment", [
      ...link("orders", "All orders", href("/orders", "orders"), canOwn),
      ...link("proofs", "Proof queue", href("/work/proofs", "proofs"), canOwn),
      ...link("supplier-orders", "Supplier submissions", href("/work/supplier-orders", "supplier-orders"), grant(input.fulfilmentWorkspaceIds)),
      ...link("customer-cases", "Customer cases", href("/customer-cases", "customer-cases"), grant(input.caseWorkspaceIds)),
    ]),
    group("finance", "Finance and performance", [
      ...link("transactions", "Transactions and reconciliation", href("/transactions", "transactions"), grant(input.transactionWorkspaceIds)),
      ...link("performance-reviews", "Performance review", href("/performance-reviews", "performance-reviews"), grant(input.transactionWorkspaceIds)),
    ]),
    group("workspace", "Workspace management", [
      ...link("shop-checklists", "Shop checks", href("/work/shop-checklists", "shop-checklists"), hasRole("owner", "reviewer")),
      ...link("portfolio", "Portfolio examples", href("/portfolio", "portfolio"), grant(input.portfolioWorkspaceIds)),
      ...link("handovers", "Exports and handover", href("/handovers", "handovers"), grant(input.handoverWorkspaceIds)),
      ...link("activity", "Activity and retention", href("/activity", "activity"), grant(input.governanceWorkspaceIds)),
    ]),
  ].filter((entry) => entry.links.length > 0);
  const account = group("settings", "Settings", [
    ...link("people", "People and permissions", `/settings/people${explicitWorkspaceId ? `?workspace=${encodeURIComponent(explicitWorkspaceId)}` : ""}`, canOwn),
    ...link("notification-preferences", "Notification preferences", href("/settings/notifications", "settings/notifications"), canRead),
    ...link("admin", "Admin home", "/admin", platformRole === "admin"),
  ]);
  return {
    primary, more, account, activeWorkspace, homeHref, workProminent,
    workspaceChoices: workspaces.map((workspace) => ({ ...workspace, href: workspaceHome(workspace) })),
  };
}
