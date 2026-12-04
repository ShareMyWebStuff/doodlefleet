import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client";
import type { WorkspaceActor } from "../../lib/workspaces/access";
import { createEtsyConnectionService } from "../../lib/etsy/connections";
import { createEtsyCrypto } from "../../lib/etsy/crypto";
import { createEtsyProvider } from "../../lib/etsy/provider";
import { createEtsyReceiptProvider } from "../../lib/etsy/receipt-provider";
import { createProductService } from "../../lib/products/service";
import { createEtsyImportService } from "../../lib/etsy-imports/service";
import { catalogueArtwork } from "./product-fixtures";
import { etsyImportConnectionFixture, type EtsyFixtureListing } from "./etsy-import-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

export const receiptFixtureIds = {
  kingfisherListing: "62001", kingfisherA4: "6200101", kingfisherA3: "6200102",
  botanicalListing: "62002", botanicalA4: "6200201", legacyListing: "62003", legacyVariation: "6200301",
  receipt: "32100001", kingfisherTransaction: "42100001", botanicalTransaction: "42100002",
};

/** Real private masters, catalogue SKUs and explicitly confirmed PP027 links. */
export async function readyEtsyReceiptCatalogue(context: SceneFixtureContext, shopId: string) {
  const { database, actor, workspaceId, now } = context, artwork = await catalogueArtwork(context, "Kingfisher receipt master"), products = createProductService({ database, now });
  let kingfisher = await products.createProduct(actor, workspaceId, { name: "Kingfisher print", type: "physical", artworkId: artwork.artworkId });
  kingfisher = await products.addVariant(actor, workspaceId, kingfisher.product.id, { sku: "KINGFISHER-RECEIPT-A4", size: "A4", frame: "Unframed", finish: "Matt", status: "active" });
  kingfisher = await products.addVariant(actor, workspaceId, kingfisher.product.id, { sku: "KINGFISHER-RECEIPT-A3-OAK", size: "A3", frame: "Light oak", finish: "Matt", status: "active" });
  const botanicalArtwork = await catalogueArtwork(context, "Botanical receipt master");
  let botanical = await products.createProduct(actor, workspaceId, { name: "Botanical print", type: "physical", artworkId: botanicalArtwork.artworkId });
  botanical = await products.addVariant(actor, workspaceId, botanical.product.id, { sku: "BOTANICAL-RECEIPT-A4", size: "A4", frame: "Unframed", finish: "Matt", status: "active" });
  const a4 = kingfisher.variants.find((row) => row.sku === "KINGFISHER-RECEIPT-A4")!, a3 = kingfisher.variants.find((row) => row.sku === "KINGFISHER-RECEIPT-A3-OAK")!, botanicalVariant = botanical.variants[0];
  const rows: EtsyFixtureListing[] = [
    { id: receiptFixtureIds.kingfisherListing, title: "Kingfisher Etsy print", variations: [{ id: receiptFixtureIds.kingfisherA4, sku: a4.sku }, { id: receiptFixtureIds.kingfisherA3, sku: a3.sku }] },
    { id: receiptFixtureIds.botanicalListing, title: "Botanical Etsy print", variations: [{ id: receiptFixtureIds.botanicalA4, sku: botanicalVariant.sku }] },
    { id: receiptFixtureIds.legacyListing, title: "Legacy Etsy print awaiting mapping", variations: [{ id: receiptFixtureIds.legacyVariation, sku: null }] },
  ];
  const connection = await etsyImportConnectionFixture({ database, actor, workspaceId, shopId, now, rows });
  const imports = createEtsyImportService({ database, fetchListings: (person, wid, id) => connection.connection.readListings(person, wid, id), checkConnection: (person, wid, id) => connection.connection.assertReadListingsAllowed(person, wid, id), now });
  let reviewed = await imports.preview(actor, workspaceId, { shopId, requestKey: randomUUID() });
  for (const item of reviewed.items) reviewed = await imports.confirmItem(actor, workspaceId, reviewed.batch.id, item.id, { fingerprint: item.fingerprint, requestKey: randomUUID(), action: "create", listingId: null, productId: item.proposedTarget?.productId ?? null, variations: item.variations.map((variation) => ({ externalVariationId: variation.externalVariationId, variantId: variation.proposedVariantId })) });
  const listingId = (externalId: string) => { const item = reviewed.items.find((row) => row.externalListingId === externalId); assert.ok(item?.resultListingId); return item.resultListingId; };
  return { artwork, botanicalArtwork, products, kingfisher, botanical, a4, a3, botanicalVariant, connection, imports, reviewed, rows,
    listings: { kingfisher: listingId(receiptFixtureIds.kingfisherListing), botanical: listingId(receiptFixtureIds.botanicalListing), legacy: listingId(receiptFixtureIds.legacyListing) } };
}

export const receiptPrivateSentinels = ["PRIVATE_BUYER_EMAIL@example.test", "PRIVATE_BUYER_FULL_NAME", "PRIVATE_ADDRESS_LINE", "PRIVATE_GIFT_MESSAGE"];
type RawReceipt = ReturnType<typeof etsyRawReceipt>;
type RawTransaction = ReturnType<typeof etsyRawTransaction>;
const fixtureMoney = (amount: number | string) => ({ amount: String(amount), divisor: 100, currency_code: "GBP" });

export function etsyRawTransaction(input: { id: string; receiptId?: string; listingId?: string; productId?: string; sku?: string; quantity?: number; priceMinor?: number; title?: string }) {
  return { transaction_id: Number(input.id), receipt_id: Number(input.receiptId ?? receiptFixtureIds.receipt), listing_id: Number(input.listingId ?? receiptFixtureIds.kingfisherListing), product_id: Number(input.productId ?? receiptFixtureIds.kingfisherA4), sku: input.sku ?? "KINGFISHER-RECEIPT-A4", title: input.title ?? "Kingfisher A4 unframed print", quantity: input.quantity ?? 2, is_digital: false, create_timestamp: 1796284800, created_timestamp: 1796284800, paid_timestamp: 1796284810, price: fixtureMoney(input.priceMinor ?? 2000), shipping_cost: fixtureMoney(300), variations: [{ property_id: 513, value_id: 1001, formatted_name: "Size", formatted_value: "A4" }], product_data: [], buyer_email: receiptPrivateSentinels[0], name: receiptPrivateSentinels[1] };
}

/** Deliberately includes forbidden personal fields: provider and storage must drop them. */
export function etsyRawReceipt(input: { id?: string; updated?: number; paid?: boolean; status?: string; transactions?: RawTransaction[]; refunded?: boolean } = {}) {
  const id = input.id ?? receiptFixtureIds.receipt;
  const transactions = input.transactions ?? [etsyRawTransaction({ id: receiptFixtureIds.kingfisherTransaction, receiptId: id }), etsyRawTransaction({ id: receiptFixtureIds.botanicalTransaction, receiptId: id, listingId: receiptFixtureIds.botanicalListing, productId: receiptFixtureIds.botanicalA4, sku: "BOTANICAL-RECEIPT-A4", title: "Botanical A4 print", quantity: 1, priceMinor: 1500 })];
  return { receipt_id: Number(id), seller_user_id: 424242, status: input.status ?? "paid", is_paid: input.paid ?? true, is_shipped: false, create_timestamp: 1796284800, created_timestamp: 1796284800, update_timestamp: input.updated ?? 1796284900, updated_timestamp: input.updated ?? 1796284900, country_iso: "GB", grandtotal: fixtureMoney(5800), subtotal: fixtureMoney(5500), total_price: fixtureMoney(5500), total_shipping_cost: fixtureMoney(300), total_tax_cost: fixtureMoney(0), total_vat_cost: fixtureMoney(0), discount_amt: fixtureMoney(0), gift_wrap_price: fixtureMoney(0), refunds: input.refunded ? [{ amount: fixtureMoney(2000), created_timestamp: input.updated ?? 1796285000, status: "refunded" }] : [], transactions,
    buyer_email: receiptPrivateSentinels[0], name: receiptPrivateSentinels[1], first_line: receiptPrivateSentinels[2], second_line: "PRIVATE_SECOND_ADDRESS", city: "PRIVATE_CITY", zip: "PRIVATE_POSTCODE", message_from_buyer: receiptPrivateSentinels[3], gift_message: receiptPrivateSentinels[3] };
}

/** Real explicit receipt OAuth consent and encrypted connection; all provider I/O is local GET fixtures. */
export async function etsyReceiptConnectionFixture(input: { database: PrismaClient; actor: WorkspaceActor; workspaceId: string; shopId: string; now?: () => Date }, retained: Awaited<ReturnType<typeof etsyImportConnectionFixture>>, initial: RawReceipt[] = [etsyRawReceipt()]) {
  const configuration = retained.configuration;
  configuration.deployment.approvedScopes = ["shops_r", "listings_r", "transactions_r"];
  let rows = structuredClone(initial), challenge = "", code = "", serial = 0, revoked = false, granted = true;
  let consentScopes = ["shops_r", "listings_r", "transactions_r"];
  const tokens = new Set<string>(), calls: { method: string; path: string; offset: number | null }[] = [];
  let failure: { offset: number | null; status: number; remaining: number } | null = null;
  let barrier: ((url: URL) => Promise<void>) | null = null;
  const transport: typeof fetch = async (request, init = {}) => {
    const url = new URL(request instanceof Request ? request.url : String(request)), method = init.method ?? "GET"; assert.equal(url.origin, "https://api.etsy.com");
    calls.push({ method, path: url.pathname, offset: url.searchParams.has("offset") ? Number(url.searchParams.get("offset")) : null });
    if (url.pathname.endsWith("/oauth/token")) {
      assert.equal(method, "POST"); const fields = new URLSearchParams(typeof init.body === "string" ? init.body : "");
      if (fields.get("grant_type") === "authorization_code") { assert.equal(fields.get("code"), code); assert.equal(createHash("sha256").update(fields.get("code_verifier") ?? "").digest("base64url"), challenge); code = ""; }
      if (revoked) return Response.json({ error: "invalid_grant" }, { status: 400 });
      const access = "424242.fixture-receipt-access-" + (++serial); tokens.add(access); return Response.json({ access_token: access, refresh_token: "424242.fixture-receipt-refresh-" + serial, expires_in: 3600, token_type: "Bearer", scope: (granted ? consentScopes : consentScopes.filter((scope) => scope !== "transactions_r" && scope !== "transactions_w")).join(" ") });
    }
    assert.equal(method, "GET", "Receipt ingestion cannot write Etsy listings, orders or supplier submissions.");
    const access = new Headers(init.headers).get("authorization")?.replace(/^Bearer /u, ""); if (revoked || !access || !tokens.has(access)) return Response.json({ error: "fixture_access_revoked" }, { status: 401 });
    if (url.pathname.endsWith("/users/me")) return Response.json({ user_id: 424242, shop_id: Number(retained.externalShopId) });
    if (url.pathname === "/v3/application/shops/" + retained.externalShopId) return Response.json({ user_id: 424242, shop_id: Number(retained.externalShopId), shop_name: retained.externalShopName, currency_code: "GBP" });
    await barrier?.(url);
    if (failure && failure.remaining > 0 && (failure.offset === null || Number(url.searchParams.get("offset") ?? -1) === failure.offset)) { failure.remaining--; return Response.json({ error: "fixture_transient_receipt_failure" }, { status: failure.status, headers: { "retry-after": "1" } }); }
    const prefix = "/v3/application/shops/" + retained.externalShopId + "/receipts";
    if (url.pathname === prefix) { const minimum = Number(url.searchParams.get("min_last_modified") ?? 0), maximum = Number(url.searchParams.get("max_last_modified") ?? Number.MAX_SAFE_INTEGER), offset = Number(url.searchParams.get("offset") ?? 0), limit = Number(url.searchParams.get("limit") ?? 100), selected = rows.filter((row) => row.update_timestamp >= minimum && row.update_timestamp <= maximum).sort((a, b) => a.update_timestamp - b.update_timestamp || a.receipt_id - b.receipt_id); return Response.json({ count: selected.length, results: selected.slice(offset, offset + limit) }); }
    const match = url.pathname.match(new RegExp("^" + prefix + "/([1-9]\\d*)(/transactions)?$", "u")), row = rows.find((candidate) => String(candidate.receipt_id) === match?.[1]);
    if (match && !row) return Response.json({ error: "fixture_receipt_not_found" }, { status: 404 });
    if (match && row) return match[2] ? Response.json({ count: row.transactions.length, results: row.transactions }) : Response.json(row);
    throw new Error("Unexpected read-only PP031 fixture endpoint: " + url.pathname);
  };
  const receiptProvider = createEtsyReceiptProvider(configuration, { fetch: transport });
  const connection = createEtsyConnectionService({ database: input.database, configuration, provider: createEtsyProvider(configuration, { fetch: transport }), receiptProvider, crypto: createEtsyCrypto(configuration.encryptionKey), now: input.now });
  const session = await input.database.session.findFirst({ where: { userId: input.actor.id }, orderBy: { createdAt: "desc" } }), sessionId = session?.id ?? "fixture-receipt-session-" + randomUUID();
  const started = await connection.startReceiptConsent(input.actor, input.workspaceId, input.shopId, sessionId), consent = new URL(started.authorizationUrl); consentScopes = consent.searchParams.get("scope")!.split(" "); assert.ok(consentScopes.includes("transactions_r")); challenge = consent.searchParams.get("code_challenge")!; code = "fixture-receipt-code-" + randomUUID();
  const callback = await connection.callback(input.actor, sessionId, { state: consent.searchParams.get("state")!, code }); assert.equal(callback.outcome, "confirmation_required"); await connection.confirm(input.actor, input.workspaceId, input.shopId, sessionId, { attemptId: started.attemptId });
  const context = await connection.assertReceiptReadAllowed(input.actor, input.workspaceId, input.shopId);
  const withSession: typeof connection.withReceiptSession = (...args) => connection.withReceiptSession(...args);
  calls.length = 0;
  return { connection, configuration, context, transport, withSession, calls,
    enableTrackingConsent() { if (!configuration.deployment.approvedScopes.includes("transactions_w")) configuration.deployment.approvedScopes.push("transactions_w"); configuration.deployment.shipmentEndpointApproval = { reference: "Local fixture approval; no live Etsy account or notification.", approvedAt: "2026-12-03" }; },
    authorizeAttempt(started: { authorizationUrl: string }) { const consent = new URL(started.authorizationUrl); consentScopes = consent.searchParams.get("scope")!.split(" "); challenge = consent.searchParams.get("code_challenge")!; code = "fixture-explicit-tracking-code-" + randomUUID(); return { state: consent.searchParams.get("state")!, code }; },
    rows: () => structuredClone(rows), setRows(value: RawReceipt[]) { rows = structuredClone(value); }, setRevoked(value: boolean) { revoked = value; }, setGranted(value: boolean) { granted = value; },
    failPage(offset: number | null, status = 429, times = 1) { failure = { offset, status, remaining: times }; },
    async expireCredential() { const row = await input.database.etsyShopConnection.findUniqueOrThrow({ where: { shopId: input.shopId } }); assert.ok(row.encryptedTokens); const crypto = createEtsyCrypto(configuration.encryptionKey), aad = JSON.stringify(["etsy", "tokens", input.workspaceId, input.shopId]), value = JSON.parse(crypto.decrypt(row.encryptedTokens, aad)) as Record<string, unknown>; value.expiresAt = new Date((input.now?.() ?? new Date()).getTime() - 1000).toISOString(); await input.database.etsyShopConnection.update({ where: { shopId: input.shopId }, data: { encryptedTokens: crypto.encrypt(JSON.stringify(value), aad), credentialVersion: { increment: 1 } } }); },
    blockReceiptPage(offset: number) { let entered!: () => void, release!: () => void; const started = new Promise<void>((resolve) => { entered = resolve; }), stopped = new Promise<void>((resolve) => { release = resolve; }); const timer = setTimeout(() => release(), 5000); barrier = async (url) => { if (url.pathname.endsWith("/receipts") && Number(url.searchParams.get("offset")) === offset) { barrier = null; entered(); await stopped; } }; return { started, release() { clearTimeout(timer); release(); } }; },
  };
}
