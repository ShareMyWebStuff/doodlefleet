import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client";
import { createEtsyConnectionService } from "../../lib/etsy/connections";
import { createEtsyCrypto } from "../../lib/etsy/crypto";
import { createEtsyProvider } from "../../lib/etsy/provider";
import type { EtsyConfiguration } from "../../lib/etsy/config";
import type { EtsyPublishingWithSession } from "../../lib/etsy-publishing/policy";
import type { WorkspaceActor } from "../../lib/workspaces/access";
import { EtsyPublishError, type EtsyDraftListingInput, type EtsyImageEvidence, type EtsyInventoryEvidence, type EtsyListingEvidence, type EtsyPropertyInput, type EtsyPublishContext, type EtsyPublishErrorKind, type EtsyPublishProvider, type EtsyPublishSession, type EtsyTaxonomyProperty } from "../../lib/etsy/publish-provider";
import { createListingPublicationService } from "../../lib/listing-publication/service";
import { createShopSetupService } from "../../lib/workspaces/shop-setup";
import { emptyShopSetupContent } from "../../lib/workspaces/shop-setup-policy";
import { publicationFixtureSettings, readyListingPublicationDraft } from "./listing-publication-fixtures";
import { listingProfileSaveFields } from "./listing-profile-fixtures";
import type { SceneFixtureContext } from "./scene-fixtures";

/** Real PP013/15/17/18 bytes and PP023 prices, approved through PP026. */
export async function readyEtsyPublishingDraft(context: SceneFixtureContext, shopId: string) {
  const retained = await readyListingPublicationDraft(context, shopId);
  const publication = createListingPublicationService({ database: context.database, storage: context.store.storage, now: context.now });
  const setup = createShopSetupService({ database: context.database });
  const { configuration: before } = await setup.get(context.actor, context.workspaceId, shopId);
  await setup.save(context.actor, context.workspaceId, shopId, { revision: before.revision, channel: "etsy", content: { ...before.content, delivery: { destinations: "GB", processingEstimate: "Dispatch in one to three business days." } } });
  async function approveDraft(listingId: string) {
    const review = await publication.saveSettings(context.actor, context.workspaceId, listingId, { expectedVersion: 0, requestKey: randomUUID(), content: { ...publicationFixtureSettings, categoryAttributes: "[]" } });
    assert.deepEqual(review.validation.blocking, []);
    const approved = await publication.signoff(context.actor, context.workspaceId, listingId, { fingerprint: review.fingerprint, requestKey: randomUUID(), note: "Owner accepts this exact Kingfisher revision for the local publication fixture." });
    assert.ok(approved.currentApproval);
    return approved;
  }
  const approved = await approveDraft(retained.draft.listing.id);
  async function another(title: string, destination = shopId) {
    if (destination !== shopId) {
      const { configuration: current } = await setup.get(context.actor, context.workspaceId, destination);
      await setup.save(context.actor, context.workspaceId, destination, { revision: current.revision, channel: "etsy", content: { ...emptyShopSetupContent(), ...current.content, delivery: { destinations: "GB", processingEstimate: "Dispatch in one to three business days." } } });
    }
    let draft = await retained.library.create(context.actor, context.workspaceId, { title, productId: retained.product.product.id, shopId: destination, channel: "etsy", market: "GB", currency: "GBP", requestKey: randomUUID() });
    const pack = await retained.approvedPack(draft.listing.id, destination);
    draft = await retained.library.save(context.actor, context.workspaceId, draft.listing.id, listingProfileSaveFields(draft, { description: "Kingfisher publication fixture wording for " + title, tags: ["Kingfisher", "botanical wall art"], mediaPackVersionId: pack.versions[0].id }));
    return { draft, pack, approved: await approveDraft(draft.listing.id) };
  }
  return { ...retained, publication, approved, another };
}

type FixtureOperation = Exclude<keyof EtsyPublishSession, "context">;
type RemoteFixtureListing = { listing: EtsyListingEvidence; inventory: EtsyInventoryEvidence; images: EtsyImageEvidence[]; properties: Record<string, EtsyPropertyInput>; input: EtsyDraftListingInput };

/** A private in-memory Etsy account, with observable writes and uncertain outcomes. */
export function etsyPublishingRemoteFixture(context: EtsyPublishContext, now: () => Date) {
  const records = new Map<string, RemoteFixtureListing>();
  const calls: { operation: FixtureOperation; listingId: string | null; detail: unknown }[] = [];
  const providerOperation: Record<FixtureOperation, string> = { getShop: "get_shop", getTaxonomyProperties: "taxonomy", createDraft: "create_draft", updateDraft: "update_draft", setProperty: "set_property", getProperties: "get_properties", replaceInventory: "replace_inventory", uploadImage: "upload_image", deleteImage: "delete_image", activate: "activate", getListing: "get_listing", getInventory: "get_inventory", getImages: "get_images", findDraftCandidates: "reconcile" };
  const failures = new Map<string, { kind: EtsyPublishErrorKind; afterApply: boolean }>();
  let serial = 910000, imageSerial = 810000, productSerial = 710000;
  let taxonomy: EtsyTaxonomyProperty[] = [];
  const copy = <T,>(value: T): T => structuredClone(value);
  function remote(listingId: string) { const row = records.get(listingId); if (!row) throw new EtsyPublishError("validation", "getListing", null, "listingId"); return row; }
  async function operation<T>(name: FixtureOperation, listingId: string | null, detail: unknown, action: () => T): Promise<T> {
    calls.push({ operation: name, listingId, detail: copy(detail) });
    const failure = failures.get(name + ":" + calls.filter((call) => call.operation === name).length);
    if (failure && !failure.afterApply) throw new EtsyPublishError(failure.kind, providerOperation[name], failure.kind === "retryable" ? 1 : null);
    const result = action();
    if (failure) throw new EtsyPublishError(failure.kind, providerOperation[name], failure.kind === "retryable" ? 1 : null);
    return copy(result);
  }
  function evidence(id: string, input: EtsyDraftListingInput): EtsyListingEvidence {
    return { listingId: id, shopId: context.externalShopId, state: "draft", type: "physical", title: input.title, description: input.description, tags: [...input.tags], quantity: input.quantity, priceMinor: input.priceMinor, currency: input.currency, taxonomyId: input.taxonomyId, whoMade: input.whoMade, whenMade: input.whenMade, isSupply: input.isSupply, shippingProfileId: input.shippingProfileId, readinessStateId: input.readinessStateId, returnPolicyId: input.returnPolicyId, createdTimestamp: Math.floor(now().getTime() / 1000), url: "https://www.etsy.com/listing/" + id };
  }
  const session: EtsyPublishSession = {
    context,
    getShop: () => operation("getShop", null, {}, () => ({ shopId: context.externalShopId, name: context.externalShopName, currency: "GBP" })),
    getTaxonomyProperties: (taxonomyId) => operation("getTaxonomyProperties", null, { taxonomyId }, () => taxonomy),
    createDraft: (input) => operation("createDraft", null, input, () => {
      const id = String(++serial), listing = evidence(id, input);
      records.set(id, { listing, input: copy(input), inventory: { products: [], priceOnProperty: [], quantityOnProperty: [], skuOnProperty: [], readinessStateOnProperty: [] }, images: [], properties: {} });
      return listing;
    }),
    updateDraft: (listingId, input) => operation("updateDraft", listingId, input, () => {
      const row = remote(listingId); if (row.listing.state !== "draft") throw new EtsyPublishError("validation", "updateDraft", null, "state");
      row.input = copy(input); row.listing = { ...evidence(listingId, input), createdTimestamp: row.listing.createdTimestamp }; return row.listing;
    }),
    setProperty: (listingId, input) => operation("setProperty", listingId, input, () => { remote(listingId).properties[input.propertyId] = copy(input); }),
    getProperties: (listingId) => operation("getProperties", listingId, {}, () => Object.values(remote(listingId).properties)),
    replaceInventory: (listingId, input) => operation("replaceInventory", listingId, input, () => {
      const row = remote(listingId); if (row.listing.state !== "draft") throw new EtsyPublishError("validation", "replaceInventory", null, "state");
      row.inventory = { ...copy(input), products: input.products.map((product) => ({ productId: String(++productSerial), sku: product.sku, properties: copy(product.properties), offerings: product.offerings.map((offer) => ({ ...copy(offer), offeringId: String(++productSerial), currency: input.currency })) })) };
      const enabled = row.inventory.products.flatMap((product) => product.offerings.filter((offering) => offering.enabled)); row.listing.quantity = enabled.reduce((total, offering) => total + offering.quantity, 0); row.listing.priceMinor = Math.min(...enabled.map((offering) => offering.priceMinor));
      return row.inventory;
    }),
    uploadImage: (listingId, input) => operation("uploadImage", listingId, "bytes" in input ? { rank: input.rank, altText: input.altText, checksum: createHash("sha256").update(input.bytes).digest("hex") } : input, () => {
      const row = remote(listingId); if (row.listing.state !== "draft") throw new EtsyPublishError("validation", "uploadImage", null, "state");
      if ("existingImageId" in input) { const image = row.images.find((candidate) => candidate.imageId === input.existingImageId); if (!image) throw new EtsyPublishError("validation", "uploadImage", null, "imageId"); Object.assign(image, { rank: input.rank, altText: input.altText }); return image; }
      const image: EtsyImageEvidence = { imageId: String(++imageSerial), listingId, rank: input.rank, altText: input.altText, width: 1200, height: 900, url: "https://fixture.invalid/private-etsy-image/" + imageSerial };
      row.images = row.images.filter((existing) => existing.rank !== input.rank);
      row.images.push(image); return image;
    }),
    deleteImage: (listingId, imageId) => operation("deleteImage", listingId, { imageId }, () => { const row = remote(listingId); row.images = row.images.filter((image) => image.imageId !== imageId); }),
    activate: (listingId) => operation("activate", listingId, {}, () => { const row = remote(listingId); if (!row.inventory.products.length || !row.images.length) throw new EtsyPublishError("validation", "activate", null, "media"); row.listing.state = "active"; return row.listing; }),
    getListing: (listingId) => operation("getListing", listingId, {}, () => remote(listingId).listing),
    getInventory: (listingId) => operation("getInventory", listingId, {}, () => remote(listingId).inventory),
    getImages: (listingId) => operation("getImages", listingId, {}, () => [...remote(listingId).images].sort((a, b) => a.rank - b.rank)),
    findDraftCandidates: (input) => operation("findDraftCandidates", null, input, () => ({ complete: true as const, automaticIdentityProven: false as const, candidates: [...records.values()].filter((row) => row.listing.state === "draft" && row.listing.createdTimestamp >= input.createdAfter && !input.excludedListingIds.includes(row.listing.listingId)).map((row) => { const mismatches = Object.keys(input.expected).filter((key) => JSON.stringify(row.input[key as keyof EtsyDraftListingInput]) !== JSON.stringify(input.expected[key as keyof EtsyDraftListingInput])); return { listing: row.listing, exactContent: mismatches.length === 0, mismatches }; }) })),
  };
  return { session, records, calls,
    count(name: FixtureOperation) { return calls.filter((call) => call.operation === name).length; },
    fail(name: FixtureOperation, input: { kind: EtsyPublishErrorKind; afterApply?: boolean; after?: number }) { failures.set(name + ":" + (calls.filter((call) => call.operation === name).length + (input.after ?? 1)), { kind: input.kind, afterApply: input.afterApply ?? false }); },
    setTaxonomy(properties: EtsyTaxonomyProperty[]) { taxonomy = copy(properties); },
    duplicate(listingId: string) { const row = copy(remote(listingId)), id = String(++serial); row.listing.listingId = id; row.listing.url = "https://www.etsy.com/listing/" + id; records.set(id, row); return id; },
  };
}

/** Fresh real PP012 consent and current grants surround the fake remote account. */
export async function etsyPublishingConnectionFixture(input: { database: PrismaClient; actor: WorkspaceActor; workspaceId: string; shopId: string; now: () => Date; baseURL?: string; externalShopId?: string }) {
  const baseURL = input.baseURL ?? "https://doodlefleet.example.test", externalShopId = input.externalShopId ?? "10101";
  const configuration: EtsyConfiguration = { clientId: "fixture-publishing-keystring", sharedSecret: "fixture-publishing-secret", redirectUri: baseURL + "/api/etsy/callback", encryptionKey: randomBytes(32).toString("base64"), deployment: { accessLevel: "commercial", approvalReference: "PP028 local fixture app approval only", approvedAt: "2026-11-20", approvedScopes: ["shops_r", "listings_r", "listings_w"], allowedUserIds: [], allowedEtsyUserIds: [] } };
  let challenge = "", code = "", serial = 0, revoked = false;
  const tokens = new Set<string>(), reads: string[] = [];
  const transport: typeof fetch = async (request, init = {}) => {
    const url = new URL(request instanceof Request ? request.url : String(request)); assert.equal(url.origin, "https://api.etsy.com");
    const method = init.method ?? "GET";
    if (url.pathname.endsWith("/oauth/token")) {
      assert.equal(method, "POST"); const fields = new URLSearchParams(typeof init.body === "string" ? init.body : "");
      if (fields.get("grant_type") === "authorization_code") { assert.equal(fields.get("code"), code); assert.equal(createHash("sha256").update(fields.get("code_verifier") ?? "").digest("base64url"), challenge); code = ""; }
      if (revoked) return Response.json({ error: "invalid_grant" }, { status: 400 });
      const access = "424242.fixture-publishing-access-" + (++serial); tokens.add(access);
      return Response.json({ access_token: access, refresh_token: "424242.fixture-publishing-refresh-" + serial, expires_in: 3600, token_type: "Bearer", scope: "shops_r listings_r listings_w" });
    }
    assert.equal(method, "GET", "Publishing writes use the private fake remote session, never this connection transport.");
    const access = new Headers(init.headers).get("authorization")?.replace(/^Bearer /u, ""); if (revoked || !access || !tokens.has(access)) return Response.json({ error: "invalid_access" }, { status: 401 });
    reads.push(url.pathname);
    if (url.pathname.endsWith("/users/me")) return Response.json({ user_id: 424242, shop_id: Number(externalShopId) });
    if (url.pathname === "/v3/application/shops/" + externalShopId) return Response.json({ user_id: 424242, shop_id: Number(externalShopId), shop_name: "CosyHousePrints", currency_code: "GBP" });
    throw new Error("Unexpected PP028 connection fixture endpoint.");
  };
  const publishingProvider: EtsyPublishProvider = { session(accessToken, sessionContext, hooks = {}) {
    assert.ok(tokens.has(accessToken)); assert.equal(sessionContext.externalShopId, remote.session.context.externalShopId);
    return new Proxy(remote.session, { get(target, key, receiver) { if (key === "context") return sessionContext; const member = Reflect.get(target, key, receiver) as unknown; if (typeof member !== "function") return member; return async (...args: unknown[]) => { await hooks.beforeRequest?.(); return Reflect.apply(member, target, args); }; } });
  } };
  const connection = createEtsyConnectionService({ database: input.database, configuration, provider: createEtsyProvider(configuration, { fetch: transport }), publishingProvider, crypto: createEtsyCrypto(configuration.encryptionKey), now: input.now });
  const session = await input.database.session.findFirst({ where: { userId: input.actor.id }, orderBy: { createdAt: "desc" } }), sessionId = session?.id ?? "fixture-publishing-session-" + randomUUID();
  const started = await connection.start(input.actor, input.workspaceId, input.shopId, sessionId), consent = new URL(started.authorizationUrl);
  assert.deepEqual(new Set(consent.searchParams.get("scope")?.split(" ")), new Set(["shops_r", "listings_r", "listings_w"]));
  challenge = consent.searchParams.get("code_challenge")!; code = "fixture-publishing-code-" + randomUUID();
  const callback = await connection.callback(input.actor, sessionId, { state: consent.searchParams.get("state")!, code }); assert.equal(callback.outcome, "confirmation_required");
  await connection.confirm(input.actor, input.workspaceId, input.shopId, sessionId, { attemptId: started.attemptId });
  const context = await connection.assertPublishAllowed(input.actor, input.workspaceId, input.shopId), remote = etsyPublishingRemoteFixture(context, input.now);
  const withSession: EtsyPublishingWithSession = (actor, workspaceId, shopId, expected, work, beforeRequest) => connection.withPublishSession(actor, workspaceId, shopId, expected, work, beforeRequest);
  return { connection, configuration, context, remote, withSession, transport, reads, setRevoked(value: boolean) { revoked = value; } };
}
