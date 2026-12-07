import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createDoodleFleetAuth, type AuthEmail } from "../../lib/auth/config";
import { resolvePersonalWorkspace } from "../../lib/data/workspaces";
import { createShopRepository } from "../../lib/workspaces/shops";
import type { TestDatabase } from "./database";

export async function shopFirstBrowserFixtures(database: TestDatabase, baseURL: string, secret: string) {
  const emails: AuthEmail[] = [], password = "ShopFirstBrowser1234!";
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, trustRailwayProxy: true, sendEmail: async (message) => { emails.push(message); } });
  let account = 0;
  async function person(name: string) {
    const email = `shop-first-${++account}@example.test`, ip = `192.0.2.${account}`;
    const signup = await auth.handler(new Request(baseURL + "/api/auth/sign-up/email", { method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify({ name, email, password, callbackURL: "/seller-home" }) }));
    assert.equal(signup.status, 200); const { user } = await signup.json();
    const url = emails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/u)?.[0]; assert.ok(url);
    const verified = await auth.handler(new Request(url, { headers: { origin: baseURL, "x-real-ip": ip } })); assert.equal(verified.status, 302);
    const identity = { id: user.id as string, email, name, role: "seller", emailVerified: true, cookie: verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ") };
    const workspace = await resolvePersonalWorkspace(database.prisma, identity);
    return { identity, workspace };
  }
  const mobile = await person("Mobile shop owner"), desktop = await person("Desktop shop owner"), existing = await person("Existing local shop owner"), foreign = await person("Another seller");
  const existingShop = await createShopRepository(database.prisma).create(existing.identity, existing.workspace.id, { name: "My saved local shop" });
  return { mobile, desktop, existing, foreign, existingShop, password };
}

type Listing = { listing_id: number; shop_id: number; user_id: string; title: string; state: string; description: string; tags: string[]; quantity: number; price: { amount: number; divisor: number; currency_code: string }; type: string; url: string; images: { listing_image_id: number; url_170x135: string }[]; ending_timestamp: number; sku: string; deleted?: boolean };

/** In-memory Etsy HTTP transport for a disposable app process, never live Etsy. */
export function shopFirstEtsyFixture() {
  const requests: { method: string; path: string; state?: string; fields?: string[] }[] = [];
  const codes = new Map<string, { userId: string; scopes: string[]; challenge: string }>(), grants = new Map<string, string[]>();
  const listings = new Map<string, Listing>();
  const ending = Math.floor(Date.now() / 1000) + 30 * 86400;
  const shopId = (userId: string) => String(600000 + Number(userId));
  const shopName = (userId: string) => `Fixture Etsy shop ${Number(userId) - 100000}`;
  for (const userId of ["100001", "100002", "100003", "100004", "100005"]) {
    if (userId === "100004") continue; // The desktop owner's second shop is empty.
    for (const index of [1, 2]) {
      const listingId = 800000 + Number(userId) * 10 + index;
      listings.set(String(listingId), { listing_id: listingId, shop_id: Number(shopId(userId)), user_id: userId, title: index === 1 ? `Sunshine nursery print ${userId}` : `Forest nursery print ${userId}`, state: index === 1 ? "active" : "inactive", description: "Fixture listing copy retained during explicit lifecycle changes.", tags: ["nursery", "print"], quantity: 10, price: { amount: 2000, divisor: 100, currency_code: "GBP" }, type: "physical", url: `https://www.etsy.com/listing/${listingId}/fixture-nursery-print`, images: [{ listing_image_id: listingId + 100000, url_170x135: `https://i.etsystatic.com/fixture/${listingId}.png` }], ending_timestamp: ending, sku: index === 1 ? "" : `FOREST-${userId}` });
    }
  }
  let failImport = false, uncertainPatch = false;
  const json = (response: import("node:http").ServerResponse, payload: unknown, status = 200) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(payload)); };
  return {
    requests, shopId, shopName,
    firstListingId(userId: string) { return String(800000 + Number(userId) * 10 + 1); },
    secondListingId(userId: string) { return String(800000 + Number(userId) * 10 + 2); },
    register(code: string, userId: string, scopes: string[], challenge: string) { codes.set(code, { userId, scopes, challenge }); },
    interruptNextImport() { failImport = true; },
    makeNextPatchUncertain() { uncertainPatch = true; },
    writes() { return requests.filter((request) => request.method !== "GET" && !request.path.endsWith("/oauth/token")); },
    listing(id: string) { return structuredClone(listings.get(id)); },
    async handle(request: import("node:http").IncomingMessage, response: import("node:http").ServerResponse) {
      const url = new URL(request.url ?? "/", "http://fixture.invalid"), method = request.method ?? "GET";
      let raw = ""; for await (const chunk of request) { raw += String(chunk); if (raw.length > 65536) throw new Error("Fixture request exceeds its limit"); }
      const fields = new URLSearchParams(raw);
      requests.push({ method, path: url.pathname, ...(url.searchParams.has("state") ? { state: url.searchParams.get("state")! } : {}), ...(method !== "GET" && !url.pathname.endsWith("/oauth/token") ? { fields: [...fields.keys()].sort() } : {}) });
      if (url.pathname.endsWith("/oauth/token")) {
        if (fields.get("grant_type") === "authorization_code") {
          const code = fields.get("code") ?? "", grant = codes.get(code); codes.delete(code);
          if (!grant || createHash("sha256").update(fields.get("code_verifier") ?? "").digest("base64url") !== grant.challenge) return json(response, { error: "invalid_grant" }, 400);
          grants.set(grant.userId, grant.scopes);
          return json(response, { access_token: `${grant.userId}.fixture-access`, refresh_token: `${grant.userId}.fixture-refresh`, token_type: "Bearer", expires_in: 3600, scope: grant.scopes.join(" ") });
        }
        const userId = fields.get("refresh_token")?.split(".")[0], scopes = userId ? grants.get(userId) : undefined;
        return userId && scopes ? json(response, { access_token: `${userId}.fixture-access`, refresh_token: `${userId}.fixture-refresh`, token_type: "Bearer", expires_in: 3600, scope: scopes.join(" ") }) : json(response, { error: "invalid_grant" }, 400);
      }
      const userId = /^Bearer ([1-9]\d*)\.fixture-access$/u.exec(String(request.headers.authorization ?? ""))?.[1];
      if (!userId || !grants.has(userId)) return json(response, { error: "fixture_invalid_access" }, 401);
      if (url.pathname.endsWith("/users/me")) return json(response, { user_id: Number(userId), shop_id: Number(shopId(userId)) });
      if (url.pathname === `/v3/application/shops/${shopId(userId)}`) return json(response, { user_id: Number(userId), shop_id: Number(shopId(userId)), shop_name: shopName(userId) });
      if (url.pathname === `/v3/application/shops/${shopId(userId)}/listings` && method === "GET") {
        await new Promise((resolve) => setTimeout(resolve, 120));
        if (failImport) { failImport = false; response.setHeader("retry-after", "1"); return json(response, { error: "fixture_interrupted_import" }, 429); }
        const rows = [...listings.values()].filter((listing) => listing.user_id === userId && !listing.deleted && listing.state === url.searchParams.get("state"));
        const offset = Number(url.searchParams.get("offset") ?? 0), limit = Number(url.searchParams.get("limit") ?? 100);
        return json(response, { count: rows.length, results: rows.slice(offset, offset + limit) });
      }
      const id = /^\/v3\/application\/(?:shops\/[1-9]\d*\/)?listings\/([1-9]\d*)/u.exec(url.pathname)?.[1], listing = id ? listings.get(id) : undefined;
      if (!listing || listing.user_id !== userId || listing.deleted) return json(response, { error: "fixture_listing_not_found" }, 404);
      if (url.pathname.endsWith("/inventory")) return json(response, { products: [{ product_id: listing.listing_id + 200000, sku: listing.sku, is_deleted: false, property_values: [], offerings: [{ offering_id: listing.listing_id + 300000, price: listing.price, quantity: listing.quantity, is_enabled: true, is_deleted: false }] }], price_on_property: [], quantity_on_property: [], sku_on_property: [] });
      if (url.pathname.endsWith("/images")) return json(response, { results: listing.images });
      if (method === "PATCH") {
        assert.deepEqual([...fields.keys()], ["state"]); assert.ok(grants.get(userId)!.includes("listings_w"));
        const state = fields.get("state"); assert.ok(state === "active" || state === "inactive"); listing.state = state;
        if (uncertainPatch) { uncertainPatch = false; response.destroy(); return; }
        return json(response, listing);
      }
      if (method === "DELETE") { if (!grants.get(userId)!.includes("listings_d")) return json(response, { error: "fixture_missing_delete_consent" }, 403); listing.deleted = true; response.writeHead(204); response.end(); return; }
      return json(response, listing);
    },
  };
}
