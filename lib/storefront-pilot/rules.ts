export const STOREFRONT_RULES_VERSION = "shopify-storefront-pilot-2026-12-04";
export const STOREFRONT_SOURCES = {
  authentication: "https://shopify.dev/docs/apps/build/authentication-authorization",
  scopes: "https://shopify.dev/docs/apps/build/authentication-authorization/manage-access-scopes",
  accessTokens: "https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens",
  store: "https://shopify.dev/docs/api/admin-graphql/2026-10/objects/Shop",
  development: "https://shopify.dev/docs/api/admin-graphql/2026-10/objects/ShopPlan",
  appPermissions: "https://shopify.dev/docs/api/admin-graphql/2026-10/queries/currentAppInstallation",
  orders: "https://shopify.dev/docs/api/admin-graphql/2026-10/objects/Order",
  fulfilments: "https://shopify.dev/docs/api/admin-graphql/2026-10/objects/Fulfillment",
  shipmentEvents: "https://shopify.dev/docs/api/admin-graphql/2026-10/objects/FulfillmentEvent",
  testOrders: "https://help.shopify.com/en/manual/checkout-settings/test-orders",
  clientTransferStores: "https://help.shopify.com/en/partners/manage-clients-stores/client-transfer-stores",
  clientTransferTestOrders: "https://help.shopify.com/en/partners/manage-clients-stores/test-orders",
} as const;
export const STOREFRONT_CAPABILITIES = [
  "The Shopify adapter performs Admin GraphQL 2026-10 queries only. It never creates a product, order, payment, fulfilment or customer notification, or changes domains, ownership or payment settings.",
  "A merchant supplies a token from an appropriately installed app. New admin-created custom apps are no longer available; use Shopify's current Dev Dashboard installation and access-token instructions. Tokens stay encrypted on the server.",
  "Only read_orders and read_products are required by this verifier. Order and fulfillment reads are subject to granted scopes and protected-customer-data requirements. Orders older than the default 60-day window require separate Shopify-approved access; this workflow requests no read_all_orders scope.",
  "Client-transfer stores have separate restrictions: real transactions, custom/draft app installation and functional shipping labels can be unavailable. A Partner store label does not establish that an app or checkout route is permitted.",
  "Shopify's development-store flag and immutable order test flag determine test provenance. Injected transports always produce fixture evidence. A test or fixture label cannot establish a confirmed live journey.",
  "A normal buyer test must use the actual storefront checkout. An API-created or draft order does not prove that journey. The verifier checks the retained order's web source, exact SKU, quantity, price and authorised observation window.",
  "A successful fulfillment record or shipping-label creation is not physical dispatch. Confirmed transit or delivery evidence, carrier, tracking and the exact fulfilled quantities are checked separately from payment.",
  "The selected order query does not establish that an order-confirmation email was delivered or read. A manual external email reference remains operator-reported evidence, separate from provider-confirmed payment and tracking.",
] as const;
