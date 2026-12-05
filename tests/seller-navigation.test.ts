import assert from "node:assert/strict";
import test from "node:test";

import { buildSellerNavigation } from "../lib/seller-navigation";

type NavigationInput = Parameters<typeof buildSellerNavigation>[0];
type Navigation = ReturnType<typeof buildSellerNavigation>;

const personal = { id: "personal", name: "My studio", role: "owner" as const };
const client = { id: "client", name: "Client shop", role: "operator" as const };

function links(navigation: Navigation) {
  return [...navigation.primary, ...navigation.more, navigation.account].flatMap((group) => group.links);
}

function group(navigation: Navigation, label: string) {
  const result = [...navigation.primary, ...navigation.more, navigation.account].find((item) => item.label === label);
  assert.ok(result, `Expected the ${label} navigation group`);
  return result;
}

function destination(navigation: Navigation, href: string) {
  const result = links(navigation).find((link) => link.href === href);
  assert.ok(result, `Expected a destination for ${href}`);
  return result;
}

test("a new self-service seller sees the five starting groups and pilots stay out of the global menu", () => {
  const navigation = buildSellerNavigation({ pathname: "/dashboard", platformRole: "seller", workspaces: [personal] });

  assert.deepEqual(navigation.primary.map(({ label }) => label), ["Home", "Studio", "Catalogue", "Listings", "Shops"]);
  assert.ok(group(navigation, "Studio").links.some(({ href }) => href === "/studio/artwork"));
  assert.ok(group(navigation, "Studio").links.some(({ href }) => href === "/studio/mockup-templates"));
  assert.ok(group(navigation, "Catalogue").links.some(({ href }) => href === "/products"));
  assert.ok(group(navigation, "Catalogue").links.some(({ href }) => href === "/pricing"));
  assert.ok(group(navigation, "Listings").links.some(({ href }) => href === "/listing-profiles"));
  assert.ok(group(navigation, "Shops").links.some(({ href }) => href === "/connections"));
  assert.equal(navigation.workProminent, false);
  assert.ok(navigation.more.some(({ label }) => label === "Work"));
  assert.equal(links(navigation).some(({ href }) => /ebay-pilot|storefront-pilot/.test(href)), false);
  assert.equal(navigation.activeWorkspace?.id, personal.id);
  assert.equal(navigation.homeHref, "/dashboard");
  assert.ok(navigation.account.links.some(({ label }) => label === "People and permissions"));
});

test("personal Home and draft anchors retain dashboard URLs while shared workspaces retain explicit URLs", () => {
  const input = { platformRole: "seller", workspaces: [personal, client] };
  const owner = buildSellerNavigation({ ...input, pathname: "/workspaces/personal/products" });
  assert.equal(owner.homeHref, "/dashboard");
  destination(owner, "/dashboard#create-draft");
  assert.equal(owner.workspaceChoices.find(({ id }) => id === "personal")?.href, "/dashboard");
  assert.equal(owner.workspaceChoices.find(({ id }) => id === "client")?.href, "/workspaces/client");

  const shared = buildSellerNavigation({ ...input, pathname: "/workspaces/client" });
  assert.equal(shared.homeHref, "/workspaces/client");
  destination(shared, "/workspaces/client#create-draft");
  destination(shared, "/workspaces/client/products");
  assert.equal(shared.activeWorkspace?.id, "client");

  const draft = buildSellerNavigation({ ...input, pathname: "/workspaces/client", hash: "#create-draft" });
  assert.equal(destination(draft, "/workspaces/client#create-draft").active, true);
  assert.equal(group(draft, "Listings").active, true);
  assert.equal(links(draft).filter(({ active }) => active).length, 1);
});

test("direct links identify a single current destination and its containing group", () => {
  const cases = [
    ["/workspaces/personal/artwork/art-1/prints/print-1", "Studio", "/workspaces/personal/artwork"],
    ["/workspaces/personal/mockup-templates/template-1", "Studio", "/workspaces/personal/mockup-templates"],
    ["/workspaces/personal/products/product-1", "Catalogue", "/workspaces/personal/products"],
    ["/workspaces/personal/listing-profiles/profile-1", "Listings", "/workspaces/personal/listing-profiles"],
    ["/workspaces/personal/etsy-imports/import-1", "Listings", "/workspaces/personal/listings"],
    ["/workspaces/personal/shops/shop-1/connections", "Shops", "/workspaces/personal/connections"],
  ];
  for (const [pathname, label, href] of cases) {
    const navigation = buildSellerNavigation({ pathname, platformRole: "seller", workspaces: [personal] });
    assert.equal(destination(navigation, href).active, true, pathname);
    assert.equal(group(navigation, label).active, true, pathname);
    assert.equal(links(navigation).filter(({ active }) => active).length, 1, pathname);
  }
});

test("switching workspace recomputes grants, package visibility and destination URLs", () => {
  const input: Omit<NavigationInput, "pathname"> = {
    platformRole: "seller",
    workspaces: [personal, client, { id: "other", name: "Other client", role: "operator" }],
    transactionWorkspaceIds: ["client"],
    caseWorkspaceIds: ["client"],
    fulfilmentWorkspaceIds: ["client"],
    portfolioWorkspaceIds: ["client"],
    governanceWorkspaceIds: ["client"],
    handoverWorkspaceIds: ["client"],
    servicePlanAccess: { hasPlans: true, isRepresentative: false, workspaceIds: ["client"] },
  };
  const permitted = buildSellerNavigation({ ...input, pathname: "/workspaces/client" });
  const other = buildSellerNavigation({ ...input, pathname: "/workspaces/other" });

  for (const path of ["transactions", "customer-cases", "supplier-orders", "portfolio", "activity", "handovers"]) {
    destination(permitted, `/workspaces/client/${path}`);
    assert.equal(links(other).some(({ href }) => href === `/workspaces/other/${path}`), false, path);
  }
  destination(permitted, "/work/service-plan?workspace=client");
  destination(permitted, "/work/service-invoices?workspace=client");
  assert.equal(links(other).some(({ href }) => href.startsWith("/work/service-plan") || href.startsWith("/work/service-invoices")), false);
  destination(permitted, "/workspaces/client/products");
  destination(other, "/workspaces/other/products");
  assert.equal(links(other).some(({ href }) => href.startsWith("/workspaces/client/")), false);
  assert.equal(permitted.workProminent, true);
  assert.ok(permitted.primary.some(({ label }) => label === "Work"));
});

test("an active managed service package promotes Work for an owner", () => {
  const input = { pathname: "/dashboard", platformRole: "seller", workspaces: [personal] };
  const managed = buildSellerNavigation({
    ...input, servicePlanAccess: { hasPlans: true, isRepresentative: false, workspaceIds: ["personal"] },
  });
  assert.equal(managed.workProminent, true);
  assert.ok(managed.primary.some(({ label }) => label === "Work"));
  destination(managed, "/work/service-plan?workspace=personal");

  const inactive = buildSellerNavigation({
    ...input, servicePlanAccess: { hasPlans: false, isRepresentative: false, workspaceIds: [] },
  });
  assert.equal(inactive.workProminent, false);
  assert.equal(links(inactive).some(({ href }) => href.startsWith("/work/service-plan")), false);
});

test("reviewers lose editing and shop tools when switching from an operator workspace", () => {
  const workspaces = [client, { id: "review", name: "Review only", role: "reviewer" as const }];
  const operator = buildSellerNavigation({ pathname: "/workspaces/client", platformRole: "admin", workspaces });
  const reviewer = buildSellerNavigation({ pathname: "/workspaces/review", platformRole: "admin", workspaces });
  destination(operator, "/workspaces/client/artwork");
  destination(operator, "/workspaces/client/products");
  destination(reviewer, "/workspaces/review/listings");
  destination(reviewer, "/workspaces/review/approvals");
  assert.equal(links(reviewer).some(({ href }) => /\/(?:artwork|products|listing-profiles|connections|shops)$/.test(href)), false);
  assert.equal(links(reviewer).some(({ href }) => href.endsWith("#create-draft")), false);
  assert.equal(links(reviewer).some(({ href }) => href === "/workspaces/review/work"), false);
});

test("cover users land on scoped Work without general workspace tools", () => {
  const navigation = buildSellerNavigation({
    pathname: "/workspaces/cover/work/task-1", platformRole: "admin",
    workspaces: [{ id: "cover", name: "Cover shift", role: "cover" }],
  });
  assert.equal(navigation.homeHref, "/workspaces/cover/work");
  assert.equal(navigation.workspaceChoices[0]?.href, "/workspaces/cover/work");
  assert.equal(navigation.workProminent, true);
  assert.equal(destination(navigation, "/workspaces/cover/work").active, true);
  assert.equal(navigation.primary.some(({ label }) => ["Home", "Studio", "Catalogue", "Listings", "Shops"].includes(label)), false);
  assert.equal(links(navigation).some(({ href }) => /approvals|create-draft|notifications/.test(href)), false);
  assert.ok(links(navigation).some(({ href }) => href === "/admin"));

  const global = buildSellerNavigation({
    pathname: "/service/assigned-work", platformRole: "admin",
    workspaces: [{ id: "cover", name: "Cover shift", role: "cover" }],
  });
  destination(global, "/workspaces/cover/work");
  assert.equal(links(global).some(({ href }) => href === "/work"), false);
});

test("admin routing and representative service access do not imply seller-owned tools", () => {
  const navigation = buildSellerNavigation({
    pathname: "/service/assigned-work/client-1", platformRole: "admin", workspaces: [], intakeAccess: true,
    servicePlanAccess: { hasPlans: true, isRepresentative: true, workspaceIds: [] },
  });
  destination(navigation, "/admin");
  destination(navigation, "/service/enquiries");
  destination(navigation, "/work/service-plan");
  destination(navigation, "/work/service-invoices");
  assert.equal(destination(navigation, "/service/assigned-work").active, true);
  assert.equal(navigation.workProminent, true);
  assert.equal(links(navigation).some(({ href }) => ["/dashboard", "/products", "/connections", "/shops"].includes(href)), false);
});

test("workspace query destinations use an authorised context without accepting arbitrary workspace IDs", () => {
  const input = {
    platformRole: "seller", workspaces: [personal, client],
    servicePlanAccess: { hasPlans: true, isRepresentative: false, workspaceIds: ["client"] },
  };
  for (const pathname of ["/work/service-plan", "/work/service-invoices", "/settings/people"]) {
    const navigation = buildSellerNavigation({ ...input, pathname, workspaceId: "client" });
    assert.equal(navigation.activeWorkspace?.id, "client", pathname);
    assert.equal(navigation.homeHref, "/workspaces/client", pathname);
    const unknown = buildSellerNavigation({ ...input, pathname, workspaceId: "unrelated" });
    assert.notEqual(unknown.activeWorkspace?.id, "unrelated", pathname);
    assert.equal(links(unknown).some(({ href }) => href.includes("unrelated")), false, pathname);
  }
});

test("service enquiries require an explicit intake grant", () => {
  const input = { pathname: "/dashboard", platformRole: "seller", workspaces: [personal] };
  for (const intakeAccess of [undefined, false]) {
    const navigation = buildSellerNavigation({ ...input, intakeAccess });
    assert.equal(links(navigation).some(({ href }) => href === "/service/enquiries"), false);
  }
  destination(buildSellerNavigation({ ...input, intakeAccess: true }), "/service/enquiries");
});

test("owner pilot indexes retain Shops context without adding global pilot destinations", () => {
  for (const pathname of ["/workspaces/personal/ebay-pilots", "/workspaces/personal/storefront-pilots"]) {
    const navigation = buildSellerNavigation({ pathname, platformRole: "seller", workspaces: [personal] });
    assert.equal(group(navigation, "Shops").active, true);
    assert.equal(destination(navigation, "/workspaces/personal/shops").active, true);
    assert.equal(links(navigation).some(({ href }) => /ebay-pilot|storefront-pilot/.test(href)), false);
    assert.equal(links(navigation).filter(({ active }) => active).length, 1);
  }
});

test("assigned pilots are shop-level links scoped to the authorised operator workspace", () => {
  const ebayHref = "/workspaces/client/shops/shop-1/connections/ebay-pilot";
  const storefrontHref = "/workspaces/client/shops/shop-1/storefront-pilot";
  const input = {
    platformRole: "seller", workspaces: [personal, client, { id: "other", name: "Other client", role: "operator" as const }],
    pilotLinks: [
      { workspaceId: "client", label: "Shop 1 eBay pilot", href: ebayHref },
      { workspaceId: "client", label: "Shop 1 owned storefront", href: storefrontHref },
    ],
  };
  for (const pathname of [ebayHref, storefrontHref]) {
    const navigation = buildSellerNavigation({ ...input, pathname });
    assert.equal(destination(navigation, pathname).active, true);
    assert.equal(group(navigation, "Shops").active, true);
    assert.equal(links(navigation).filter(({ active }) => active).length, 1);
  }
  for (const pathname of ["/workspaces/personal", "/workspaces/other"]) {
    const navigation = buildSellerNavigation({ ...input, pathname });
    assert.equal(links(navigation).some(({ href }) => href === ebayHref || href === storefrontHref), false);
  }
  const owner = buildSellerNavigation({
    ...input, pathname: "/workspaces/client", workspaces: [{ ...client, role: "owner" }],
  });
  assert.equal(links(owner).some(({ href }) => href === ebayHref || href === storefrontHref), false);
});
