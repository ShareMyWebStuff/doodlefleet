import assert from "node:assert/strict";
import test from "node:test";
import { createShopifyStorefrontProvider, StorefrontProviderError } from "../lib/storefront-pilot/provider";
import { createStorefrontBuyerFixture } from "./helpers/storefront-pilot-shop";

test("PP059 the real fixture buyer checkout determines A3 quantities, totals, one paid receipt and one captured confirmation", async t => {
  let instant = new Date("2026-12-04T13:00:00.000Z"); const now = () => new Date(instant);
  const shop = await createStorefrontBuyerFixture({ now, variants: [{ id: "gid://shopify/ProductVariant/590001", sku: "KINGFISHER-A4-UNFRAMED", size: "A4", priceMinor: 4000 }, { id: "gid://shopify/ProductVariant/590003", sku: "KINGFISHER-A3-UNFRAMED", size: "A3", priceMinor: 5500 }] }); t.after(() => shop.close());
  const product = await fetch(shop.productUrl); assert.equal(product.status, 200); const html = await product.text(); assert.match(html, /A4 unframed/u); assert.match(html, /A3 unframed/u); assert.equal(shop.orders.size, 0);
  const cart = await fetch(shop.origin + "/cart", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ variantId: shop.variants[1].id, quantity: "2", priceMinor: "1" }) }); assert.equal(cart.status, 303); const cookie = cart.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
  const basket = await fetch(shop.origin + "/cart", { headers: { cookie } }); const basketHtml = await basket.text(); assert.match(basketHtml, /GBP 113\.00/u); assert.match(basketHtml, /KINGFISHER-A3-UNFRAMED/u); const requestKey = /name="requestKey" value="([^"]+)"/u.exec(basketHtml)?.[1]; assert.ok(requestKey);
  const checkout = () => fetch(shop.origin + "/checkout", { method: "POST", redirect: "manual", headers: { cookie, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ requestKey, email: "pp059-buyer@example.test", totalMinor: "1" }) });
  shop.setPaymentFailure(true); assert.equal((await checkout()).status, 402); assert.equal(shop.orders.size, 0); assert.equal(shop.confirmationEmails.length, 0);
  shop.setPaymentFailure(false); const results = await Promise.all([checkout(), checkout()]); assert.ok(results.every(result => result.status === 303)); assert.equal(results[0].headers.get("location"), results[1].headers.get("location")); assert.equal(shop.orders.size, 1); assert.equal(shop.confirmationEmails.length, 1);
  const email = shop.confirmationEmails[0]; assert.match(email.text, /KINGFISHER-A3-UNFRAMED × 2/u); assert.match(email.text, /GBP 113\.00/u); const confirmation = await fetch(shop.origin + results[0].headers.get("location"), { headers: { cookie } }); assert.match(await confirmation.text(), /Awaiting fulfilment/iu); assert.equal((await fetch(shop.origin + results[0].headers.get("location"))).status, 404);
  const graphQLQueries: string[] = [];
  const transport: typeof fetch = async (input, init) => { const request = new Request(input, init), url = new URL(request.url); assert.equal(url.hostname, shop.shopDomain); assert.equal(url.pathname, "/admin/api/2026-10/graphql.json"); assert.equal(request.redirect, "error"); const body = await request.text(); graphQLQueries.push(body); return fetch(shop.origin + url.pathname, { method: "POST", headers: request.headers, body, redirect: "error", signal: request.signal }); };
  const provider = createShopifyStorefrontProvider({ shopDomain: shop.shopDomain, accessToken: shop.accessToken, fetch: transport, now });
  const paid = await provider.readOrder({ orderId: email.orderId }); assert.ok(paid); assert.equal(paid.origin, "fixture"); assert.equal(paid.totalMinor, 11300); assert.equal(paid.subtotalMinor, 11000); assert.equal(paid.deliveryMinor, 300); assert.deepEqual(paid.lines.map(line => [line.sku, line.quantity, line.unitPriceMinor]), [["KINGFISHER-A3-UNFRAMED", 2, 5500]]);
  shop.label(email.orderId); assert.equal((await provider.readOrder({ orderId: email.orderId }))!.fulfilments[0].dispatchedAt, null);
  instant = new Date(instant.getTime() + 1000); shop.dispatch(email.orderId); const tracked = await provider.readOrder({ orderId: email.orderId }); assert.ok(tracked?.fulfilments[0].dispatchedAt); assert.equal(tracked.fulfilments[0].tracking[0].number, "PP059FIXTURETRACKING"); assert.equal(tracked.fulfilments[0].lines[0].quantity, 2);
  shop.setPartnerDevelopment(false); shop.orders.get(email.orderId)!.test = false; assert.equal((await provider.readOrder({ orderId: email.orderId }))!.origin, "fixture");
  const projected = JSON.stringify(tracked); for (const secret of [email.to, shop.accessToken, "buyerAddress", "personalisation"]) assert.ok(!projected.includes(secret)); assert.ok(graphQLQueries.every(query => !/\b(?:email|shippingAddress|billingAddress|customer)\b/u.test(query)));
});

test("PP059 Shopify read configuration rejects arbitrary hosts and a missing read scope", async () => {
  for (const host of ["localhost", "https://pp059-cosy.myshopify.com", "pp059-cosy.myshopify.com/evil", "pp059-cosy.myshopify.com.evil.test"]) assert.throws(() => createShopifyStorefrontProvider({ shopDomain: host, accessToken: "fixture-private-token" }), StorefrontProviderError);
  const provider = createShopifyStorefrontProvider({ shopDomain: "pp059-cosy.myshopify.com", accessToken: "fixture-private-token", fetch: async () => Response.json({ data: { shop: { id: "gid://shopify/Shop/5900001", name: "Fixture", myshopifyDomain: "pp059-cosy.myshopify.com", primaryDomain: { url: "https://cosyhouseprints.example.test", sslEnabled: true }, plan: { partnerDevelopment: true } }, currentAppInstallation: { accessScopes: [{ handle: "read_products" }] } } }) });
  await assert.rejects(provider.verifyStore(), (error: unknown) => error instanceof StorefrontProviderError && error.kind === "permission");
});
