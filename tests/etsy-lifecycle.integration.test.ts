import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { withWorkspaceAccess, WorkspaceAccessError, type WorkspaceActor } from "../lib/workspaces/access";
import { publishConnection } from "../lib/etsy-publishing/service";
import { createEtsyLifecycleProvider, EtsyLifecycleProviderError } from "../lib/etsy/lifecycle-provider";
import { createEtsyLifecycleService } from "../lib/etsy-lifecycle/service";
import type { LifecycleConnectionCheck, LifecycleWithSession } from "../lib/etsy-lifecycle/policy";
import type { EtsyConfiguration } from "../lib/etsy/config";
import { createTestDatabase } from "./helpers/database";

test("existing Etsy listing lifecycle uses explicit owner decisions and fixture-only writes while retaining local history", async (t) => {
  const database = await createTestDatabase(); t.after(() => database.close());
  const clock = new Date("2026-12-07T12:00:00Z"), now = () => clock;
  async function person(name: string): Promise<WorkspaceActor & { name: string }> {
    return database.prisma.user.create({ data: { id: randomUUID(), name, email: `${randomUUID()}@example.test`, emailVerified: true, role: "seller" } });
  }
  const owner = await person("Fixture Etsy owner"), stranger = await person("Other seller"), reviewer = await person("Fixture reviewer");
  const workspace = await resolvePersonalWorkspace(database.prisma, owner), foreign = await resolvePersonalWorkspace(database.prisma, stranger);
  const shops = createShopRepository(database.prisma), shop = await shops.create(owner, workspace.id, { name: "Fixture nursery shop" }), otherShop = await shops.create(stranger, foreign.id, { name: "Other shop" });
  await database.prisma.workspaceMembership.create({ data: { workspaceId: workspace.id, userId: reviewer.id, role: "reviewer" } });
  const externalShopId = "71001", listingId = "91001", connectionId = randomUUID();
  await database.prisma.marketplaceConnection.create({ data: { id: connectionId, workspaceId: workspace.id, ownerId: owner.id, shopId: shop.id, marketplace: "etsy", externalShopId, status: "connected" } });
  await database.prisma.etsyShopConnection.create({ data: { shopId: shop.id, workspaceId: workspace.id, connectionId, verifiedShopId: externalShopId, verifiedShopName: shop.name, etsyUserId: "424242", appFingerprint: "c".repeat(64), status: "connected", encryptedTokens: "v1.fixture.encrypted.credentials", lastSuccessfulCheck: clock, generation: 1 } });
  let remote: Record<string, unknown> | null = { listing_id: Number(listingId), shop_id: Number(externalShopId), title: "Existing active listing without a SKU", state: "active", description: "Original Etsy copy", tags: ["nursery"], quantity: 7, price: { amount: 2500, divisor: 100, currency_code: "GBP" }, type: "physical", ending_timestamp: Math.floor(clock.getTime() / 1000) + 86400 * 30 };
  const inventory = { products: [{ product_id: 9100101, sku: "", offerings: [{ offering_id: 9100102, quantity: 7, price: { amount: 2500, divisor: 100, currency_code: "GBP" }, is_enabled: true }], property_values: [] }], price_on_property: [], quantity_on_property: [], sku_on_property: [] };
  const images = { count: 1, results: [{ listing_id: Number(listingId), listing_image_id: 51001, rank: 1, alt_text: "Original image", url_fullxfull: "https://i.etsystatic.com/fixture.jpg" }] };
  const originalInventory = structuredClone(inventory), originalImages = structuredClone(images);
  const batch = await database.prisma.etsyImportBatch.create({ data: { workspaceId: workspace.id, shopId: shop.id, shopName: shop.name, externalShopId, externalShopName: shop.name, connectionId, generation: 1, source: "etsy", requestKey: randomUUID(), requestFingerprint: "a".repeat(64), actorId: owner.id, actorName: owner.name!, createdAt: clock } });
  await database.prisma.etsyImportItem.create({ data: { workspaceId: workspace.id, batchId: batch.id, externalListingId: listingId, payload: { listingId, title: remote.title as string, state: "active", variations: [] }, snapshotHash: "b".repeat(64) } });
  const configuration: EtsyConfiguration = { clientId: "fixture-key", sharedSecret: "fixture-secret", redirectUri: "https://fixture.example.test/api/etsy/callback", encryptionKey: randomBytes(32).toString("base64"), deployment: { accessLevel: "commercial", approvalReference: "Fixture only, no live Etsy access", approvedAt: "2026-12-01", approvedScopes: ["shops_r", "listings_r", "listings_w", "listings_d"], allowedUserIds: [], allowedEtsyUserIds: [] } };
  let scopes = [...configuration.deployment.approvedScopes], requests = 0, writes = 0, mode: "normal" | "lost_after_write" | "lost_before_write" | "change_content" = "normal";
  const transport: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input)); assert.equal(url.hostname, "api.etsy.com"); requests++;
    const method = init.method ?? "GET";
    if (method === "GET") {
      if (url.pathname.endsWith("/inventory")) return Response.json({ ...inventory, listing: remote });
      if (url.pathname.endsWith("/images")) return Response.json(images);
      return remote ? Response.json(remote) : Response.json({ error: "not_found" }, { status: 404 });
    }
    writes++;
    if (mode === "lost_before_write") throw new DOMException("Fixture transport interruption", "AbortError");
    if (method === "PATCH") {
      const body = new URLSearchParams(String(init.body)); assert.deepEqual([...body.keys()], ["state"], "Lifecycle changes send only the selected Etsy state.");
      assert.equal(url.pathname, `/v3/application/shops/${externalShopId}/listings/${listingId}`); remote!.state = body.get("state");
      if (mode === "change_content") remote!.description = "Unexpected remote copy edit";
      if (mode === "lost_after_write") throw new DOMException("Fixture transport interruption", "AbortError");
      return Response.json(remote);
    }
    assert.equal(method, "DELETE"); assert.equal(url.pathname, `/v3/application/listings/${listingId}`); assert.equal(init.body, undefined); remote = null;
    if (mode === "lost_after_write") throw new DOMException("Fixture transport interruption", "AbortError");
    return new Response(null, { status: 204 });
  };
  const checkConnection: LifecycleConnectionCheck = (actor, workspaceId, shopId, purpose) => withWorkspaceAccess(database.prisma, actor, workspaceId, "manage", async (tx) => {
    const needed = ["shops_r", "listings_r", ...(purpose === "state" ? ["listings_w"] : purpose === "delete" ? ["listings_d"] : [])];
    if (!needed.every((scope) => configuration.deployment.approvedScopes.includes(scope) && scopes.includes(scope))) throw new EtsyLifecycleProviderError("permission");
    return { ...(await publishConnection(tx, workspaceId, shopId)).context, grantedScopes: [...scopes] };
  });
  const withSession: LifecycleWithSession = async (actor, wid, sid, expected, purpose, work, guard) => {
    const context = await checkConnection(actor, wid, sid, purpose); assert.equal(context.externalShopId, expected.externalShopId);
    const provider = createEtsyLifecycleProvider(configuration, { fetch: transport, now });
    return work(provider.session("424242.fixture-private-token", context, { grantedScopes: scopes, beforeRequest: async () => { await guard?.(); await checkConnection(actor, wid, sid, purpose); } }));
  };
  const service = createEtsyLifecycleService({ database: database.prisma, withSession, checkConnection, now });
  const preview = (action: "activate" | "deactivate" | "delete", requestKey = randomUUID()) => service.preview(owner, workspace.id, shop.id, listingId, { action, requestKey });
  const confirm = (job: Awaited<ReturnType<typeof preview>>) => service.confirm(owner, workspace.id, shop.id, listingId, job.id, { fingerprint: job.fingerprint, confirmed: true, ...(job.action === "delete" ? { confirmationTitle: job.title, confirmationShop: job.externalShopName } : {}) });
  await t.test("unmatched no-SKU listings deactivate/reactivate under the same external ID without creating a draft", async () => {
    const first = await preview("deactivate"), before = writes; const stopped = await confirm(first);
    assert.equal(stopped.status, "completed"); assert.equal(stopped.after?.state, "inactive"); assert.equal(writes, before + 1); assert.equal(remote?.listing_id, Number(listingId));
    const resumed = await confirm(await preview("activate")); assert.equal(resumed.status, "completed"); assert.equal(remote?.state, "active");
    assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), 0); assert.deepEqual(inventory, originalInventory); assert.deepEqual(images, originalImages); assert.equal(remote?.description, "Original Etsy copy");
  });
  await t.test("cancelled previews send no marketplace request and repeated previews retain their identity", async () => {
    const key = randomUUID(), draft = await preview("delete", key), before = requests;
    assert.equal((await preview("delete", key)).id, draft.id); assert.equal(requests, before);
    const cancelled = await service.cancel(owner, workspace.id, shop.id, listingId, draft.id); assert.equal(cancelled.status, "cancelled"); assert.equal(requests, before);
    await assert.rejects(confirm(draft));
  });
  await t.test("deletion requires separate deployment approval and seller grant before any provider request", async () => {
    const before = requests; scopes = scopes.filter((scope) => scope !== "listings_d"); await assert.rejects(preview("delete")); assert.equal(requests, before);
    scopes.push("listings_d"); configuration.deployment.approvedScopes = configuration.deployment.approvedScopes.filter((scope) => scope !== "listings_d"); await assert.rejects(preview("delete")); assert.equal(requests, before); configuration.deployment.approvedScopes.push("listings_d");
    const prepared = await preview("delete"), beforeConfirm = requests; scopes = scopes.filter((scope) => scope !== "listings_d"); await assert.rejects(confirm(prepared)); assert.equal(requests, beforeConfirm); scopes.push("listings_d"); await service.cancel(owner, workspace.id, shop.id, listingId, prepared.id);
  });
  await t.test("another seller, reviewer, shop or fabricated remote identity cannot operate the listing", async () => {
    const before = requests;
    for (const actor of [stranger, reviewer]) await assert.rejects(service.preview(actor, workspace.id, shop.id, listingId, { action: "delete", requestKey: randomUUID() }), (error) => error instanceof WorkspaceAccessError && error.status === 403);
    await assert.rejects(service.preview(owner, workspace.id, otherShop.id, listingId, { action: "delete", requestKey: randomUUID() }));
    await assert.rejects(service.preview(owner, workspace.id, shop.id, "999999", { action: "delete", requestKey: randomUUID() })); assert.equal(requests, before);
  });
  await t.test("stale tabs and concurrent double confirmations cannot issue a second state write", async () => {
    const stale = await preview("deactivate"); remote!.title = "Seller changed Etsy title"; const before = writes;
    assert.equal((await confirm(stale)).status, "requires_review"); assert.equal(writes, before); remote!.title = "Existing active listing without a SKU";
    const valid = await preview("deactivate"), both = await Promise.all([confirm(valid), confirm(valid)]);
    assert.ok(both.some((job) => job.status === "completed")); assert.equal(writes, before + 1); assert.equal((await confirm(valid)).status, "completed"); assert.equal(writes, before + 1);
    assert.equal((await confirm(await preview("activate"))).status, "completed");
  });
  await t.test("uncertain writes block further changes until read-only reconciliation confirms the result", async () => {
    mode = "lost_after_write"; const uncertain = await confirm(await preview("deactivate")); assert.equal(uncertain.status, "needs_attention"); assert.equal(remote?.state, "inactive");
    const before = writes; await assert.rejects(preview("activate")); assert.equal(writes, before);
    const checked = await service.reconcile(owner, workspace.id, shop.id, listingId, uncertain.id); assert.equal(checked.status, "completed"); assert.equal(writes, before); mode = "normal";
    assert.equal((await confirm(await preview("activate"))).status, "completed");
  });
  await t.test("a lost response without a write requires a fresh owner preview after reconciliation", async () => {
    mode = "lost_before_write"; const failed = await confirm(await preview("deactivate")); assert.equal(failed.status, "needs_attention"); const before = writes;
    assert.equal((await service.reconcile(owner, workspace.id, shop.id, listingId, failed.id)).status, "requires_review"); assert.equal(writes, before); mode = "normal";
  });
  await t.test("reactivation cannot renew expired stock or implicitly restock sold-out or draft listings", async () => {
    const before = writes, originalEnding = remote!.ending_timestamp;
    for (const state of ["expired", "sold_out", "draft"]) { remote!.state = state; await assert.rejects(preview("activate")); }
    remote!.state = "inactive"; remote!.ending_timestamp = Math.floor(clock.getTime() / 1000) - 1; await assert.rejects(preview("activate"));
    remote!.ending_timestamp = originalEnding; remote!.state = "active"; assert.equal(writes, before);
  });
  await t.test("a provider readback changing unselected copy stays uncertain instead of overwriting it or reporting success", async () => {
    mode = "change_content"; const changed = await confirm(await preview("deactivate")); assert.equal(changed.status, "needs_attention"); assert.equal(changed.lastError?.includes("other listing content"), true);
    remote!.description = "Original Etsy copy"; const before = writes; assert.equal((await service.reconcile(owner, workspace.id, shop.id, listingId, changed.id)).status, "completed"); assert.equal(writes, before); mode = "normal";
    assert.equal((await confirm(await preview("activate"))).status, "completed");
  });
  await t.test("permanent deletion names the exact shop/listing and retains local drafts, mappings, orders and audits", async () => {
    const draft = await createDraftRepository(database.prisma).create(owner, workspace.id, { title: "Local edits must survive Etsy deletion" });
    const mapping = await database.prisma.etsyExternalListing.create({ data: { workspaceId: workspace.id, shopId: shop.id, listingId: draft.id, externalShopId, externalShopName: shop.name, externalListingId: listingId, sourceSequence: batch.sequence, payload: { listingId, title: "Existing active listing without a SKU", state: "active", variations: [] }, payloadHash: "b".repeat(64), actorId: owner.id, actorName: owner.name! } });
    const order = await database.prisma.order.create({ data: { id: randomUUID(), workspaceId: workspace.id, ownerId: owner.id, shopId: shop.id, listingId: draft.id, reference: "LIFECYCLE-FIXTURE-ORDER", status: "pending" } });
    const original = await database.prisma.listing.findUniqueOrThrow({ where: { id: draft.id } }), deletion = await preview("delete"), before = writes;
    await assert.rejects(service.confirm(owner, workspace.id, shop.id, listingId, deletion.id, { fingerprint: deletion.fingerprint, confirmed: true, confirmationTitle: "Wrong title", confirmationShop: shop.name })); assert.equal(writes, before);
    const deleted = await confirm(deletion); assert.equal(deleted.status, "completed"); assert.equal(remote, null); assert.equal(writes, before + 1);
    assert.deepEqual(await database.prisma.listing.findUniqueOrThrow({ where: { id: draft.id } }), original); assert.deepEqual(await database.prisma.order.findUniqueOrThrow({ where: { id: order.id } }), order); assert.deepEqual(await database.prisma.etsyExternalListing.findUniqueOrThrow({ where: { id: mapping.id } }), mapping);
    assert.ok(deleted.history.some((entry) => entry.event === "provider_confirmed")); assert.equal((await confirm(deletion)).status, "completed"); assert.equal(writes, before + 1);
    const history = await service.get(owner, workspace.id, shop.id, listingId); assert.ok(history.jobs.some((job) => job.id === deleted.id && job.status === "completed"));
    await assert.rejects(database.prisma.etsyLifecycleJob.delete({ where: { id: deleted.id } }), "Lifecycle history cannot be deleted.");
  });
});
