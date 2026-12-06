import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client";
import type { WorkspaceActor } from "../../lib/workspaces/access";
import type { EtsyConfiguration } from "../../lib/etsy/config";
import { createEtsyConnectionService } from "../../lib/etsy/connections";
import { createEtsyCrypto } from "../../lib/etsy/crypto";
import { createEtsyProvider } from "../../lib/etsy/provider";
import { createEtsyImportProvider } from "../../lib/etsy/import-provider";
import { readyListingPublicationDraft } from "./listing-publication-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

export type EtsyFixtureVariation = { id: string; sku: string | null; properties?: { name: string; value: string }[] };
export type EtsyFixtureListing = { id: string; title: string; state?: string; type?: "physical" | "digital"; variations: EtsyFixtureVariation[]; unavailable?: boolean };

/** Actual PP024 data, including edits that an import must never overwrite. */
export async function readyEtsyImportDraft(context: SceneFixtureContext, shopId: string) {
  return readyListingPublicationDraft(context, shopId);
}

/** Real PP012 consent, encrypted credentials and verified shop; all Etsy bytes are local. */
export async function etsyImportConnectionFixture(input: {
  database: PrismaClient; actor: WorkspaceActor; workspaceId: string; shopId: string;
  baseURL?: string; externalShopId?: string; externalShopName?: string;
  now?: () => Date; rows: EtsyFixtureListing[];
}) {
  const baseURL = input.baseURL ?? "https://doodlefleet.example.test";
  const externalShopId = input.externalShopId ?? "10101", externalShopName = input.externalShopName ?? "CosyHousePrints";
  const identity = { userId: "424242", shopId: externalShopId, shopName: externalShopName };
  const configuration: EtsyConfiguration = {
    clientId: "fixture-import-keystring", sharedSecret: "fixture-import-shared-secret", redirectUri: baseURL + "/api/etsy/callback", encryptionKey: randomBytes(32).toString("base64"),
    deployment: { accessLevel: "commercial", approvalReference: "PP027 fixture app approval only; never a live provider claim", approvedAt: "2026-11-20", approvedScopes: ["shops_r", "listings_r"], allowedUserIds: [], allowedEtsyUserIds: [] },
  };
  let rows = structuredClone(input.rows), challenge = "", code = "", tokenSerial = 0;
  let revoked = false, transient = false;
  let beforeRead: ((url: URL) => Promise<void>) | null = null;
  const accessTokens = new Set<string>(), refreshTokens = new Set<string>();
  const requests: { method: string; path: string; state: string | null; offset: string | null; limit: string | null }[] = [];
  function tokens() {
    const access = `${identity.userId}.fixture-import-access-${++tokenSerial}`, refresh = `${identity.userId}.fixture-import-refresh-${tokenSerial}`;
    accessTokens.add(access); refreshTokens.add(refresh);
    return { access_token: access, refresh_token: refresh, expires_in: 3600, token_type: "Bearer", scope: "shops_r listings_r" };
  }
  const transport: typeof fetch = async (request, init = {}) => {
    const url = new URL(request instanceof Request ? request.url : String(request));
    assert.equal(url.origin, "https://api.etsy.com", "Only the intercepted Etsy API fixture can be called.");
    const method = init.method ?? "GET";
    requests.push({ method, path: url.pathname, state: url.searchParams.get("state"), offset: url.searchParams.get("offset"), limit: url.searchParams.get("limit") });
    const fields = new URLSearchParams(typeof init.body === "string" ? init.body : "");
    if (url.pathname.endsWith("/oauth/token")) {
      assert.equal(method, "POST");
      if (fields.get("grant_type") === "authorization_code") {
        assert.equal(fields.get("code"), code); assert.equal(createHash("sha256").update(fields.get("code_verifier") ?? "").digest("base64url"), challenge);
        code = ""; return Response.json(tokens());
      }
      if (revoked || !refreshTokens.delete(fields.get("refresh_token") ?? "")) return Response.json({ error: "invalid_grant" }, { status: 400 });
      return Response.json(tokens());
    }
    assert.equal(method, "GET", "PP027 must never write a listing, inventory item, order or supplier submission.");
    const access = new Headers(init.headers).get("authorization")?.replace(/^Bearer /u, "");
    if (revoked || !access || !accessTokens.has(access)) return Response.json({ error: "fixture_invalid_access" }, { status: 401 });
    if (transient) return Response.json({ error: "fixture_retryable_provider" }, { status: 429, headers: { "retry-after": "1" } });
    await beforeRead?.(url);
    if (url.pathname.endsWith("/users/me")) return Response.json({ user_id: Number(identity.userId), shop_id: Number(externalShopId) });
    if (url.pathname === `/v3/application/shops/${externalShopId}`) return Response.json({ user_id: Number(identity.userId), shop_id: Number(externalShopId), shop_name: externalShopName });
    if (url.pathname === `/v3/application/shops/${externalShopId}/listings`) {
      const state = url.searchParams.get("state") ?? "active", offset = Number(url.searchParams.get("offset") ?? 0), limit = Number(url.searchParams.get("limit") ?? 100);
      const filtered = rows.filter((row) => (row.state ?? "active") === state);
      return Response.json({ count: filtered.length, results: filtered.slice(offset, offset + limit).map((row) => ({ listing_id: Number(row.id), shop_id: Number(externalShopId), title: row.title, state: row.state ?? "active", type: row.type === "digital" ? "download" : "physical" })) });
    }
    const inventoryId = url.pathname.match(/^\/v3\/application\/listings\/([1-9]\d*)\/inventory$/u)?.[1];
    const row = rows.find((candidate) => candidate.id === inventoryId);
    if (row) {
      if (row.unavailable) return Response.json({ error: "fixture_legacy_inventory_unavailable" }, { status: 404 });
      return Response.json({ products: row.variations.map((variation) => ({ product_id: Number(variation.id), sku: variation.sku ?? "", is_deleted: false,
        property_values: (variation.properties ?? []).map((property, index) => ({ property_id: 500 + index, property_name: property.name, values: [property.value], value_ids: [] })),
        offerings: [{ offering_id: Number(variation.id) + 1_000_000, price: { amount: 2000, divisor: 100, currency_code: "GBP" }, quantity: 10, is_enabled: true, is_deleted: false }],
      })), price_on_property: [], quantity_on_property: [], sku_on_property: [] });
    }
    throw new Error("Unexpected read-only Etsy fixture endpoint.");
  };
  const reader = createEtsyImportProvider(configuration, { fetch: transport, pageSize: 2 });
  const connection = createEtsyConnectionService({ database: input.database, configuration, provider: createEtsyProvider(configuration, { fetch: transport }), crypto: createEtsyCrypto(configuration.encryptionKey), listingReader: reader, now: input.now });
  const session = await input.database.session.findFirst({ where: { userId: input.actor.id }, orderBy: { createdAt: "desc" } });
  const sessionId = session?.id ?? "fixture-import-session-" + randomUUID();
  const started = await connection.start(input.actor, input.workspaceId, input.shopId, sessionId);
  const consent = new URL(started.authorizationUrl); challenge = consent.searchParams.get("code_challenge")!; code = "fixture-import-code-" + randomUUID();
  const callback = await connection.callback(input.actor, sessionId, { state: consent.searchParams.get("state")!, code });
  assert.equal(callback.outcome, "confirmation_required");
  await connection.confirm(input.actor, input.workspaceId, input.shopId, sessionId, { attemptId: started.attemptId });
  assert.equal((await connection.get(input.actor, input.workspaceId, input.shopId)).connection.status, "connected");
  requests.length = 0;
  return { configuration, connection, reader, transport, requests, externalShopId, externalShopName,
    setRows(value: EtsyFixtureListing[]) { rows = structuredClone(value); },
    setRevoked(value: boolean) { revoked = value; }, setTransient(value: boolean) { transient = value; },
    blockSecondListingPage() {
      let entered!: () => void, release!: () => void;
      const started = new Promise<void>((resolve) => { entered = resolve; });
      const released = new Promise<void>((resolve) => { release = resolve; });
      const timer = setTimeout(() => release(), 5000);
      beforeRead = async (url) => { if (url.pathname.endsWith("/listings") && url.searchParams.get("offset") === "2") { beforeRead = null; entered(); await released; } };
      return { started, release() { clearTimeout(timer); release(); } };
    },
  };
}
