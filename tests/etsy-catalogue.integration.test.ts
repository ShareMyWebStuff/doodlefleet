import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { getDatabase } from "../lib/db";
import { createEtsyCatalogueService, etsyCatalogueFilters } from "../lib/etsy-imports/catalogue";
import { createEtsyImportService } from "../lib/etsy-imports/service";
import type { EtsyImportReadProgress } from "../lib/etsy/import-provider";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createTestDatabase } from "./helpers/database";
import { supplierConnectionActors, type SupplierConnectionIdentity } from "./helpers/supplier-connection-fixtures";
import { etsyImportConnectionFixture, type EtsyFixtureListing } from "./helpers/etsy-import-fixtures";
import { setFixtureEtsyCatalogueService } from "./helpers/etsy-catalogue-runtime";
import type { WorkspaceActor } from "../lib/workspaces/access";

register(new URL("./helpers/etsy-catalogue-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";

test("shop-first catalogue browses raw Etsy snapshots before local setup, refreshes idempotently and preserves independent editing state", async (t) => {
  const database = await createTestDatabase();
  const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]])), secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const actors = await supplierConnectionActors(database, baseURL, secret), { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, shopA, shopB } = actors;
  let clock = new Date("2026-12-07T12:00:00Z"); const now = () => clock;
  const rows: EtsyFixtureListing[] = Array.from({ length: 27 }, (_, index) => ({ id: String(910001 + index), title: `Etsy nursery print ${String(index + 1).padStart(2, "0")}`, state: index === 26 ? "inactive" : "active", variations: index === 0 ? [] : [{ id: String(810001 + index), sku: `NURSERY-${index + 1}` }] }));
  const provider = await etsyImportConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopA.id, rows, now });
  const emptyProvider = await etsyImportConnectionFixture({ database: database.prisma, actor: owner, workspaceId: workspace.id, shopId: shopB.id, externalShopId: "20202", externalShopName: "EmptyFixtureShop", rows: [], now });
  const choose = (shopId: string) => shopId === shopB.id ? emptyProvider.connection : provider.connection;
  const preview = (person: WorkspaceActor, workspaceId: string, shopId: string, requestKey: string, onProgress: (progress: EtsyImportReadProgress) => Promise<void>) => createEtsyImportService({
    database: database.prisma, fetchListings: (actor, wid, sid) => choose(sid).readListings(actor, wid, sid, { onProgress }), checkConnection: (actor, wid, sid) => choose(sid).assertReadListingsAllowed(actor, wid, sid), now,
  }).preview(person, workspaceId, { shopId, requestKey });
  const catalogue = createEtsyCatalogueService({
    database: database.prisma, now, preview,
    checkRead: (person, wid, sid) => choose(sid).assertReadListingsAllowed(person, wid, sid),
    readAccess: async (person, wid, sid) => (await choose(sid).get(person, wid, sid)).listingAccess,
  });
  setFixtureEtsyCatalogueService(catalogue);
  const api = await import("../app/api/workspaces/[workspaceId]/shops/[shopId]/etsy-catalogue/route");
  const context = (shopId = shopA.id, workspaceId = workspace.id) => ({ params: Promise.resolve({ workspaceId, shopId }) });
  function request(person: SupplierConnectionIdentity | null, method = "GET", body?: unknown, suffix = "", origin = baseURL) {
    return new Request(`${baseURL}/api/workspaces/${workspace.id}/shops/${shopA.id}/etsy-catalogue${suffix}`, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method !== "GET" ? { origin, "content-type": "application/json" } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  }

  await t.test("automatic import queues once without requiring a local draft, product or artwork", async () => {
    const before = await catalogue.get(owner, workspace.id, shopA.id);
    assert.equal(before.sync.autoStart, true); assert.equal(before.records.length, 0);
    const [first, duplicate] = await Promise.all([catalogue.ensure(owner, workspace.id, shopA.id), catalogue.ensure(owner, workspace.id, shopA.id)]);
    assert.equal(first.sync.status, "queued"); assert.equal(duplicate.sync.status, "queued");
    assert.equal(await database.prisma.etsyCatalogSync.count({ where: { shopId: shopA.id } }), 1);
    assert.equal(provider.requests.length, 0, "Queuing and viewing never contact the marketplace.");
    assert.deepEqual(await Promise.all([
      database.prisma.listing.count({ where: { workspaceId: workspace.id } }),
      database.prisma.product.count({ where: { workspaceId: workspace.id } }),
      database.prisma.artwork.count({ where: { workspaceId: workspace.id } }),
    ]), [0, 0, 0]);
  });

  await t.test("one leased read traverses remote pages while concurrent reopen keeps visible progress and creates no duplicate batch", async () => {
    const gate = provider.blockSecondListingPage(), running = catalogue.run(owner, workspace.id, shopA.id);
    await gate.started;
    const progress = await catalogue.get(owner, workspace.id, shopA.id);
    assert.equal(progress.sync.status, "running"); assert.equal(progress.sync.progress?.fetched, 2);
    const requestsBefore = provider.requests.length;
    assert.equal((await catalogue.run(owner, workspace.id, shopA.id)).sync.status, "running");
    assert.equal(provider.requests.length, requestsBefore);
    gate.release(); const result = await running;
    assert.equal(result.sync.status, "succeeded"); assert.equal(result.total, 27); assert.equal(result.records.length, 24); assert.equal(result.pageCount, 2);
    assert.equal(result.records[0].externalListingId, "910001"); assert.equal(result.records[0].state, "active"); assert.deepEqual(result.records[0].skus, []); assert.equal(result.records[0].localListing, null);
    assert.equal(await database.prisma.etsyImportBatch.count({ where: { shopId: shopA.id } }), 1);
    assert.equal(await database.prisma.etsyImportItem.count(), 27);
    assert.equal(await database.prisma.listing.count({ where: { workspaceId: workspace.id } }), 0);
    assert.ok(provider.requests.every((request) => request.method === "GET"), "Catalogue import sends no marketplace writes.");
    const reads = provider.requests.length; await catalogue.ensure(owner, workspace.id, shopA.id); await catalogue.run(owner, workspace.id, shopA.id);
    assert.equal(provider.requests.length, reads); assert.equal(await database.prisma.etsyCatalogSync.count({ where: { shopId: shopA.id } }), 1);
  });

  await t.test("search, status filters, page boundaries and shop scope operate on raw listings", async () => {
    assert.equal((await catalogue.get(owner, workspace.id, shopA.id, { q: "nursery-12" })).records[0].externalListingId, "910012");
    assert.equal((await catalogue.get(owner, workspace.id, shopA.id, { state: "inactive" })).total, 1);
    assert.equal((await catalogue.get(owner, workspace.id, shopA.id, { page: "2" })).records.length, 3);
    assert.equal((await catalogue.get(owner, workspace.id, shopA.id, { q: "missing" })).total, 0);
    assert.equal((await api.GET(request(owner, "GET", undefined, "?state=unsupported"), context())).status, 400);
    assert.equal((await api.GET(request(owner, "GET", undefined, "?page=1&page=2"), context())).status, 400);
    assert.throws(() => etsyCatalogueFilters({ q: ["ambiguous"] }));
    for (const person of [operator, reviewer, stranger, admin]) assert.ok([403, 404].includes((await api.GET(request(person), context())).status));
    assert.equal((await api.GET(request(null), context())).status, 401);
    assert.ok([403, 404].includes((await api.GET(request(owner), context(shopA.id, foreignWorkspace.id))).status));
    assert.equal((await api.POST(request(owner, "POST", { action: "refresh", requestKey: randomUUID() }, "", "https://untrusted.example.test"), context())).status, 403);
  });

  await t.test("mapping is explicit and a local draft remains independent from an active Etsy listing", async () => {
    const current = await catalogue.get(owner, workspace.id, shopA.id), service = createEtsyImportService({ database: database.prisma, fetchListings: (actor, wid, sid) => choose(sid).readListings(actor, wid, sid), checkConnection: (actor, wid, sid) => choose(sid).assertReadListingsAllowed(actor, wid, sid), now });
    const batch = await service.get(owner, workspace.id, current.sync.batchId!), item = batch.items.find((item) => item.externalListingId === "910001")!;
    const applied = await service.confirmItem(owner, workspace.id, batch.batch.id, item.id, { requestKey: randomUUID(), fingerprint: item.fingerprint, action: "create", listingId: null, productId: null, variations: [] });
    const listingId = applied.items.find((row) => row.id === item.id)!.resultListingId!;
    await createDraftRepository(database.prisma).update(owner, workspace.id, listingId, { title: "My independent DoodleFleet wording" });
    const row = (await catalogue.get(owner, workspace.id, shopA.id)).records[0];
    assert.equal(row.state, "active"); assert.equal(row.localListing?.status, "draft"); assert.equal(row.localListing?.id, listingId); assert.equal(row.localListing?.title, "My independent DoodleFleet wording"); assert.equal(row.title, rows[0].title);
    assert.equal(await database.prisma.product.count({ where: { workspaceId: workspace.id } }), 0);
  });

  await t.test("failed refresh retains the last successful catalogue and retry reuses the same durable request", async () => {
    const before = await catalogue.get(owner, workspace.id, shopA.id), key = randomUUID();
    await catalogue.refresh(owner, workspace.id, shopA.id, { requestKey: key }); provider.setTransient(true);
    const failed = await catalogue.run(owner, workspace.id, shopA.id);
    assert.equal(failed.sync.status, "failed"); assert.equal(failed.sync.batchId, before.sync.batchId); assert.equal(failed.sync.lastSuccessfulRefresh, before.sync.lastSuccessfulRefresh); assert.equal(failed.total, 27);
    assert.ok(failed.sync.lastError); assert.doesNotMatch(JSON.stringify(failed), /fixture-import-access|fixture-import-refresh|fixture-import-shared-secret/u);
    provider.setTransient(false); clock = new Date(clock.getTime() + 60_000);
    await catalogue.retry(owner, workspace.id, shopA.id);
    assert.equal((await database.prisma.etsyCatalogSync.findUniqueOrThrow({ where: { shopId: shopA.id } })).requestKey, key);
    const refreshed = await catalogue.run(owner, workspace.id, shopA.id);
    assert.equal(refreshed.sync.status, "succeeded"); assert.equal(refreshed.total, 27); assert.notEqual(refreshed.sync.batchId, before.sync.batchId);
    assert.equal(await database.prisma.etsyCatalogSync.count({ where: { shopId: shopA.id } }), 1); assert.equal(await database.prisma.etsyImportBatch.count({ where: { shopId: shopA.id } }), 2);
    await catalogue.refresh(owner, workspace.id, shopA.id, { requestKey: key }); await catalogue.run(owner, workspace.id, shopA.id);
    assert.equal(await database.prisma.etsyImportBatch.count({ where: { shopId: shopA.id } }), 2);
  });

  await t.test("only confirmed lifecycle outcomes newer than the snapshot change Etsy status and status-filter membership", async () => {
    const proof = await database.prisma.etsyShopConnection.findUniqueOrThrow({ where: { shopId: shopA.id } });
    clock = new Date(clock.getTime() + 60_000);
    const common = { workspaceId: workspace.id, shopId: shopA.id, externalShopId: provider.externalShopId, externalShopName: provider.externalShopName, externalListingId: "910001", title: rows[0].title, connectionId: proof.connectionId!, generation: proof.generation, snapshot: {}, fingerprint: "a".repeat(64), requesterId: owner.id, requesterName: "Fixture owner" };
    await database.prisma.etsyLifecycleJob.create({ data: { ...common, action: "deactivate", status: "completed", confirmedAt: clock, requestKey: randomUUID() } });
    const inactive = await catalogue.get(owner, workspace.id, shopA.id, { state: "inactive" });
    assert.equal(inactive.total, 2); assert.equal(inactive.records.find((row) => row.externalListingId === "910001")?.localListing?.status, "draft");
    clock = new Date(clock.getTime() + 60_000);
    await database.prisma.etsyLifecycleJob.create({ data: { ...common, action: "delete", status: "completed", confirmedAt: clock, requestKey: randomUUID() } });
    const deleted = await catalogue.get(owner, workspace.id, shopA.id, { state: "deleted" });
    assert.equal(deleted.total, 1); assert.equal(deleted.records[0].externalListingId, "910001"); assert.ok(deleted.records[0].localListing);
    assert.equal((await catalogue.get(owner, workspace.id, shopA.id, { state: "active" })).total, 25);
    provider.setRows(rows.slice(1)); clock = new Date(clock.getTime() + 60_000);
    await catalogue.refresh(owner, workspace.id, shopA.id, { requestKey: randomUUID() }); await catalogue.run(owner, workspace.id, shopA.id);
    const retained = await catalogue.get(owner, workspace.id, shopA.id, { state: "deleted" });
    assert.equal(retained.total, 1, "A successful later refresh retains the deleted listing's discoverable history.");
    assert.equal(retained.records[0].externalListingId, "910001"); assert.ok(retained.records[0].localListing); assert.equal(retained.records[0].state, "deleted");
  });

  await t.test("empty shops and expired import leases remain retryable without duplicate jobs", async () => {
    await catalogue.ensure(owner, workspace.id, shopB.id); const empty = await catalogue.run(owner, workspace.id, shopB.id);
    assert.equal(empty.shop.externalShopName, "EmptyFixtureShop"); assert.equal(empty.total, 0); assert.equal(empty.sync.status, "succeeded"); assert.ok(empty.sync.batchId); assert.ok(emptyProvider.requests.every((request) => request.method === "GET"));
    const requestKey = randomUUID(); await catalogue.refresh(owner, workspace.id, shopA.id, { requestKey });
    await database.prisma.etsyCatalogSync.update({ where: { shopId: shopA.id }, data: { status: "running", leaseId: randomUUID(), leaseExpiresAt: new Date(clock.getTime() - 1) } });
    assert.equal((await catalogue.get(owner, workspace.id, shopA.id)).sync.interrupted, true);
    await catalogue.retry(owner, workspace.id, shopA.id); const recovered = await catalogue.run(owner, workspace.id, shopA.id);
    assert.equal(recovered.sync.status, "succeeded"); assert.equal(await database.prisma.etsyCatalogSync.count({ where: { workspaceId: workspace.id } }), 2);
  });
});
