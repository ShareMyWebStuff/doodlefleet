import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import test from "node:test";
import { getDatabase } from "../lib/db";
import { createEtsySyncService } from "../lib/etsy-sync/service";
import { createEtsySyncWorker } from "../lib/etsy-sync/worker";
import { createEtsyImportService } from "../lib/etsy-imports/service";
import type { EtsySyncDecision, EtsySyncFieldRecord, EtsySyncJobDetail, EtsySyncListing, EtsySyncPreview } from "../lib/etsy-sync/policy";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createTestDatabase } from "./helpers/database";
import { listingEditorActors, type ListingEditorIdentity } from "./helpers/listing-editor-fixtures";
import { readyEtsySyncCatalogue, etsySyncConnectionFixture } from "./helpers/etsy-sync-fixtures";
import { setFixtureEtsySyncService } from "./helpers/etsy-sync-runtime";
import { setFixtureListingLibraryService } from "./helpers/listing-editor-runtime";
import { renderFixtureStorage } from "./helpers/render-storage";

register(new URL("./helpers/etsy-sync-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
const money = (minor: number) => ({ minor, currency: "GBP" });

test("PP029 three-way decisions preserve reviewed local content, independent Etsy fields and confirmed per-field history", async (t) => {
  const database = await createTestDatabase(), keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], saved = Object.fromEntries(keys.map((key) => [key, process.env[key]])), originalFetch = globalThis.fetch, secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const { owner, operator, reviewer, stranger, admin, workspace, foreignWorkspace, personalWorkspace, shopA } = await listingEditorActors(database, baseURL, secret);
  const attempts: string[] = []; globalThis.fetch = async (input) => { attempts.push(input instanceof Request ? input.url : String(input)); throw new Error("PP029 uses only local Etsy fixtures and never calls live marketplaces or suppliers."); };
  const store = renderFixtureStorage(), now = () => new Date("2026-12-03T02:00:00Z"), context = { database: database.prisma, actor: owner, workspaceId: workspace.id, store, now };
  const retained = await readyEtsySyncCatalogue(context, shopA.id), sync = etsySyncConnectionFixture(context, retained.connection), remote = sync.remote;
  const service = createEtsySyncService({ database: database.prisma, withSession: sync.withSession, checkConnection: (actor, wid, shopId) => sync.connection.assertSyncAllowed(actor, wid, shopId), now });
  const worker = () => createEtsySyncWorker({ database: database.prisma, withSession: sync.withSession, now, leaseMs: 1000, retryDelayMs: 0 });
  setFixtureEtsySyncService(service); setFixtureListingLibraryService(retained.library);
  const listRoute = await import("../app/api/workspaces/[workspaceId]/sync-conflicts/route"), listingRoute = await import("../app/api/workspaces/[workspaceId]/sync-conflicts/[listingId]/route"), checkRoute = await import("../app/api/workspaces/[workspaceId]/sync-conflicts/[listingId]/check/route"), prepareRoute = await import("../app/api/workspaces/[workspaceId]/sync-conflicts/[listingId]/prepare/route"), localRoute = await import("../app/api/workspaces/[workspaceId]/sync-conflicts/[listingId]/local/route"), previewRoute = await import("../app/api/workspaces/[workspaceId]/sync-conflicts/[listingId]/preview/route"), applyRoute = await import("../app/api/workspaces/[workspaceId]/sync-conflicts/[listingId]/apply/route"), jobRoute = await import("../app/api/workspaces/[workspaceId]/sync-jobs/[jobId]/route"), retryRoute = await import("../app/api/workspaces/[workspaceId]/sync-jobs/[jobId]/retry/route");
  const path = (id = "", action = "", wid = workspace.id) => `/api/workspaces/${wid}/sync-conflicts${id ? "/" + id : ""}${action ? "/" + action : ""}`, jobPath = (id: string, action = "", wid = workspace.id) => `/api/workspaces/${wid}/sync-jobs/${id}${action ? "/" + action : ""}`;
  function request(person: ListingEditorIdentity | null, pathname: string, method = "GET", body?: unknown, origin = baseURL) { return new Request(baseURL + pathname, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method === "GET" ? {} : { origin, "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
  const listingContext = (listingId: string, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, listingId }) }), jobContext = (jobId: string, wid = workspace.id) => ({ params: Promise.resolve({ workspaceId: wid, jobId }) });
  async function check(id: string) { const response = await checkRoute.POST(request(owner, path(id, "check"), "POST", { requestKey: randomUUID() }), listingContext(id)); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); const data = await response.json() as EtsySyncListing; assert.ok(data.review); return data; }
  async function get(id: string) { const response = await listingRoute.GET(request(owner, path(id)), listingContext(id)); assert.equal(response.status, 200); return response.json() as Promise<EtsySyncListing>; }
  function field(data: EtsySyncListing, kind: EtsySyncFieldRecord["field"], sku?: string) { const selected = data.review?.fields.find((row) => row.field === kind && (!sku || row.sku === sku)); assert.ok(selected, `The review retains the ${kind} field for ${sku ?? "this listing"}.`); return selected; }
  async function prepare(id: string) { const response = await prepareRoute.POST(request(owner, path(id, "prepare"), "POST", { requestKey: randomUUID() }), listingContext(id)); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); return check(id); }
  async function save(data: EtsySyncListing, selected: EtsySyncFieldRecord, value: unknown) { assert.ok(data.review); const response = await localRoute.POST(request(owner, path(data.listing.id, "local"), "POST", { reviewId: data.review.id, fingerprint: data.review.fingerprint, fieldKey: selected.fieldKey, value, requestKey: randomUUID() }), listingContext(data.listing.id)); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); return check(data.listing.id); }
  async function approve(id: string) { const current = await retained.publication.get(owner, workspace.id, id); assert.deepEqual(current.validation.blocking, []); return retained.publication.signoff(owner, workspace.id, id, { fingerprint: current.fingerprint, requestKey: randomUUID(), note: "Owner approves the exact local field revision for PP029." }); }
  function decisionBody(data: EtsySyncListing, decisions: EtsySyncDecision[], changes: Record<string, unknown> = {}) { assert.ok(data.review); return { reviewId: data.review.id, fingerprint: data.review.fingerprint, decisions, requestKey: randomUUID(), confirmed: true, ...changes }; }
  async function preview(data: EtsySyncListing, decisions: EtsySyncDecision[]) { assert.ok(data.review); const response = await previewRoute.POST(request(owner, path(data.listing.id, "preview"), "POST", { reviewId: data.review.id, fingerprint: data.review.fingerprint, decisions }), listingContext(data.listing.id)); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); return response.json() as Promise<EtsySyncPreview>; }
  async function apply(data: EtsySyncListing, decisions: EtsySyncDecision[], changes: Record<string, unknown> = {}) { const response = await applyRoute.POST(request(owner, path(data.listing.id, "apply"), "POST", decisionBody(data, decisions, changes)), listingContext(data.listing.id)); assert.equal(response.status, 200, JSON.stringify(await response.clone().json())); return response.json() as Promise<EtsySyncJobDetail>; }
  async function job(id: string) { const response = await jobRoute.GET(request(owner, jobPath(id)), jobContext(id)); assert.equal(response.status, 200); return response.json() as Promise<EtsySyncJobDetail>; }
  async function run(id: string) { await worker().runOnce(); return job(id); }
  const a4 = retained.product.variants.find((variant) => variant.sku === "TREX-A4-UNFRAMED")!; assert.ok(a4);
  const mainId = retained.draft.listing.id, mainRemoteId = retained.published.job.externalListingId!;
  let main!: EtsySyncListing, mainJobId = "";

  await t.test("a verified PP028 common version supplies GBP24 baseline without inventing a new Etsy write", async () => {
    main = await check(mainId); const price = field(main, "price", a4.sku); assert.deepEqual(price.baseline, money(2400)); assert.deepEqual(price.local, money(2400)); assert.deepEqual(price.remote, money(2400)); assert.equal(price.classification, "unchanged"); assert.equal(remote.writes.length, 0);
    const refreshed = await get(mainId); assert.equal(refreshed.review?.id, main.review?.id); assert.deepEqual(field(refreshed, "price", a4.sku), price); assert.equal(refreshed.shop.id, shopA.id);
  });

  await t.test("GBP24 common, GBP25 local and GBP26 Etsy remain distinct until an explicit accept-Etsy decision", async () => {
    main = await prepare(mainId); main = await save(main, field(main, "price", a4.sku), money(2500)); const approved = await approve(mainId); assert.equal(approved.snapshot.variants.find((variant) => variant.sku === a4.sku)?.netPriceMinor, 2500);
    remote.setPrice(mainRemoteId, a4.sku, 2600); main = await check(mainId); const price = field(main, "price", a4.sku);
    assert.equal(price.classification, "conflict"); assert.deepEqual([price.baseline, price.local, price.remote], [money(2400), money(2500), money(2600)]);
    const sourcePrices = await database.prisma.pricingVersion.findMany({ where: { workspaceId: workspace.id }, orderBy: { id: "asc" } }), writes = remote.writes.length;
    const decisions: EtsySyncDecision[] = [{ fieldKey: price.fieldKey, choice: "accept_remote" }], compared = await preview(main, decisions); assert.equal(compared.canApply, true); assert.equal(compared.effects[0].etsyChanges, false); assert.equal(compared.effects[0].localChanges, true);
    const queued = await apply(main, decisions); mainJobId = queued.job.id; const completed = await run(queued.job.id); assert.equal(completed.job.items[0].status, "confirmed"); assert.equal(completed.job.items[0].baselineAdvanced, true); assert.ok(completed.job.items[0].confirmedAt); assert.equal(remote.writes.length, writes);
    assert.deepEqual(await database.prisma.pricingVersion.findMany({ where: { workspaceId: workspace.id }, orderBy: { id: "asc" } }), sourcePrices);
    const local = await retained.library.get(owner, workspace.id, mainId); assert.equal(local.assessment.variants.find((variant) => variant.id === a4.id)?.salePrice?.netPriceMinor, 2600); assert.equal((await retained.publication.get(owner, workspace.id, mainId)).currentApproval, null, "Accepting a different local retail price invalidates a fresh PP026 approval.");
    main = await check(mainId); const updated = field(main, "price", a4.sku); assert.deepEqual([updated.baseline, updated.local, updated.remote], [money(2600), money(2600), money(2600)]); assert.equal(updated.classification, "unchanged"); assert.ok(updated.baselineVersion > price.baselineVersion);
    const history = (await job(mainJobId)).job.history, confirmed = history.find((event) => event.event === "field_confirmed"); assert.ok(confirmed); assert.equal(confirmed.actorName, (await database.prisma.user.findUniqueOrThrow({ where: { id: owner.id } })).name); assert.ok(Number.isFinite(Date.parse(String(confirmed.createdAt)))); assert.equal(confirmed.details.choice, "accept_remote"); assert.deepEqual(confirmed.details.before, { baseline: money(2400), local: money(2500), etsy: money(2600) }); assert.deepEqual(confirmed.details.after, { local: money(2600), etsy: money(2600) }); assert.equal(attempts.length, 0);
  });

  await t.test("a selected approved local description preserves a separate Etsy-only stock change", async () => {
    const target = await retained.another("Kingfisher independent stock and description"), id = target.draft.listing.id, externalId = target.published.job.externalListingId!;
    let current = await check(id); const stock = field(current, "stock", a4.sku); remote.setStock(externalId, a4.sku, Number(stock.remote) + 7);
    current = await prepare(id); current = await save(current, field(current, "description"), "The exact new owner-approved Kingfisher description.");
    const unapproved = await preview(current, [{ fieldKey: field(current, "description").fieldKey, choice: "keep_local" }]); assert.equal(unapproved.canApply, false, "A saved local material edit is not authority to write Etsy.");
    await approve(id); current = await check(id); const priceHistory = await database.prisma.pricingVersion.count(), before = remote.snapshot(externalId), writes = remote.writes.length;
    const queued = await apply(current, [{ fieldKey: field(current, "description").fieldKey, choice: "keep_local" }]), completed = await run(queued.job.id); assert.equal(completed.job.items[0].status, "confirmed");
    const after = remote.snapshot(externalId); assert.equal(after.listing.description, "The exact new owner-approved Kingfisher description."); assert.deepEqual(after.inventory, before.inventory); assert.equal(remote.writes.length, writes + 1); assert.equal(await database.prisma.pricingVersion.count(), priceHistory);
    const refreshed = await check(id); assert.equal(field(refreshed, "stock", a4.sku).baselineVersion, stock.baselineVersion, "An unselected stock observation does not advance its common version.");
  });

  await t.test("identical independently changed values are both-same rather than a conflict", async () => {
    const target = await retained.another("Kingfisher identical concurrent wording"), id = target.draft.listing.id, externalId = target.published.job.externalListingId!;
    let current = await prepare(id); current = await save(current, field(current, "description"), "The same independently saved wording."); remote.setDescription(externalId, "The same independently saved wording."); current = await check(id);
    const description = field(current, "description"); assert.equal(description.classification, "both_same"); const writes = remote.writes.length;
    const queued = await apply(current, [{ fieldKey: description.fieldKey, choice: "accept_remote" }]); assert.equal((await run(queued.job.id)).job.items[0].status, "confirmed"); assert.equal(remote.writes.length, writes);
  });

  await t.test("a material merge must first become a local proposal and receive exact PP026 approval before Etsy can change", async () => {
    const target = await retained.another("Kingfisher explicitly reviewed merged description"), id = target.draft.listing.id, externalId = target.published.job.externalListingId!, merged = "Kingfisher description merged after explicit local review.";
    let current = await check(id); const original = field(current, "description"), writes = remote.writes.length;
    const outboundMerge: EtsySyncDecision[] = [{ fieldKey: original.fieldKey, choice: "merge", value: merged, target: "etsy" }];
    const blockedMerge = await preview(current, outboundMerge); assert.equal(blockedMerge.canApply, false); assert.equal(blockedMerge.effects[0].requiresApproval, true); assert.ok(blockedMerge.effects[0].error); assert.equal(remote.writes.length, writes);
    const localMerge: EtsySyncDecision[] = [{ fieldKey: original.fieldKey, choice: "merge", value: merged, target: "local" }], proposal = await apply(current, localMerge), saved = await run(proposal.job.id);
    assert.equal(saved.job.items[0].status, "local_saved"); assert.equal(saved.job.items[0].baselineAdvanced, false); assert.equal(remote.writes.length, writes); assert.equal(remote.snapshot(externalId).listing.description, original.remote); assert.equal((await retained.library.get(owner, workspace.id, id)).editor.description, merged); assert.equal((await retained.publication.get(owner, workspace.id, id)).currentApproval, null);
    current = await check(id); const proposed = field(current, "description"); assert.equal(proposed.baselineVersion, original.baselineVersion); assert.equal(proposed.baseline, original.baseline); assert.equal(proposed.classification, "local_changed");
    const keepLocal: EtsySyncDecision[] = [{ fieldKey: proposed.fieldKey, choice: "keep_local" }]; assert.equal((await preview(current, keepLocal)).canApply, false);
    const rejected = await applyRoute.POST(request(owner, path(id, "apply"), "POST", decisionBody(current, keepLocal)), listingContext(id)); assert.equal(rejected.status, 409); assert.equal(remote.writes.length, writes);
    const approved = await approve(id); assert.equal(approved.snapshot.listing.description, merged); current = await check(id); const allowed = await preview(current, keepLocal); assert.equal(allowed.canApply, true); assert.equal(allowed.effects[0].requiresApproval, true); assert.equal(allowed.effects[0].approvalId, approved.currentApproval!.id);
    const queued = await apply(current, keepLocal), confirmed = await run(queued.job.id); assert.equal(confirmed.job.items[0].status, "confirmed"); assert.equal(confirmed.job.items[0].baselineAdvanced, true); assert.equal(remote.writes.length, writes + 1); assert.equal(remote.snapshot(externalId).listing.description, merged);
    const final = field(await check(id), "description"); assert.equal(final.baselineVersion, original.baselineVersion + 1); assert.deepEqual([final.baseline, final.local, final.remote], [merged, merged, merged]);
  });

  await t.test("a changed Etsy value after review rejects stale confirmation without an overwrite or baseline advance", async () => {
    const target = await retained.another("Kingfisher stale remote browser tab"), id = target.draft.listing.id, externalId = target.published.job.externalListingId!;
    let current = await prepare(id); current = await save(current, field(current, "price", a4.sku), money(2500)); await approve(id); remote.setPrice(externalId, a4.sku, 2600); current = await check(id); const price = field(current, "price", a4.sku), writes = remote.writes.length;
    remote.setPrice(externalId, a4.sku, 2700);
    const response = await applyRoute.POST(request(owner, path(id, "apply"), "POST", decisionBody(current, [{ fieldKey: price.fieldKey, choice: "keep_local" }])), listingContext(id)); assert.equal(response.status, 409, JSON.stringify(await response.clone().json())); assert.equal(remote.writes.length, writes); assert.equal(remote.snapshot(externalId).inventory.products.find((product) => product.sku === a4.sku)?.offerings[0].priceMinor, 2700);
    const refreshed = await check(id); assert.equal(field(refreshed, "price", a4.sku).baselineVersion, price.baselineVersion); assert.deepEqual(field(refreshed, "price", a4.sku).baseline, money(2400));
  });

  await t.test("a partial three-SKU job retries unknown outcomes by reading them and never resends confirmed fields", async () => {
    const target = await retained.another("Kingfisher durable partial variant sync"), id = target.draft.listing.id, externalId = target.published.job.externalListingId!;
    let current = await prepare(id); const initial = current.review!.fields.filter((row) => row.field === "price"); assert.equal(initial.length, 3);
    for (const original of initial) { const selected = field(current, "price", original.sku!); current = await save(current, selected, money((selected.local as { minor: number }).minor + 100)); }
    await approve(id); current = await check(id); const prices = current.review!.fields.filter((row) => row.field === "price"), decisions: EtsySyncDecision[] = prices.map((selected) => ({ fieldKey: selected.fieldKey, choice: "keep_local" }));
    const queued = await apply(current, decisions); remote.fail(prices[1].sku!, "priceMinor", { afterApply: true }); remote.removeVariant(externalId, prices[2].sku!);
    const partial = await run(queued.job.id), first = partial.job.items.find((item) => item.fieldKey === prices[0].fieldKey)!, second = partial.job.items.find((item) => item.fieldKey === prices[1].fieldKey)!, third = partial.job.items.find((item) => item.fieldKey === prices[2].fieldKey)!;
    assert.equal(first.status, "confirmed"); assert.equal(first.baselineAdvanced, true); assert.notEqual(second.status, "confirmed"); assert.equal(second.baselineAdvanced, false); assert.notEqual(third.status, "confirmed"); assert.equal(third.baselineAdvanced, false);
    const firstAttempts = remote.attempts.filter((attempt) => attempt.listingId === externalId && attempt.sku === prices[0].sku).length, secondAttempts = remote.attempts.filter((attempt) => attempt.listingId === externalId && attempt.sku === prices[1].sku).length;
    const response = await retryRoute.POST(request(owner, jobPath(partial.job.id, "retry"), "POST", { requestKey: randomUUID() }), jobContext(partial.job.id)); assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    const resumed = await run(partial.job.id); assert.equal(resumed.job.items.find((item) => item.fieldKey === first.fieldKey)?.status, "confirmed"); assert.equal(resumed.job.items.find((item) => item.fieldKey === second.fieldKey)?.status, "confirmed"); assert.notEqual(resumed.job.items.find((item) => item.fieldKey === third.fieldKey)?.status, "confirmed");
    assert.equal(remote.attempts.filter((attempt) => attempt.listingId === externalId && attempt.sku === prices[0].sku).length, firstAttempts); assert.equal(remote.attempts.filter((attempt) => attempt.listingId === externalId && attempt.sku === prices[1].sku).length, secondAttempts, "The timeout happened after Etsy applied the change; readback confirms it without a second PUT.");
    const refreshed = await check(id); assert.deepEqual(field(refreshed, "price", prices[0].sku!).baseline, prices[0].local); assert.deepEqual(field(refreshed, "price", prices[1].sku!).baseline, prices[1].local); assert.deepEqual(field(refreshed, "price", prices[2].sku!).baseline, prices[2].baseline); assert.ok((await job(resumed.job.id)).job.history.length);
  });

  await t.test("replayed and concurrent conflicting decisions produce one reviewed outcome and one common-version advance", async () => {
    const target = await retained.another("Kingfisher concurrent reviewed decisions"), id = target.draft.listing.id, externalId = target.published.job.externalListingId!;
    let current = await prepare(id); current = await save(current, field(current, "price", a4.sku), money(2500)); await approve(id); remote.setPrice(externalId, a4.sku, 2600); current = await check(id); const price = field(current, "price", a4.sku), body = decisionBody(current, [{ fieldKey: price.fieldKey, choice: "accept_remote" }]);
    const calls = await Promise.all([applyRoute.POST(request(owner, path(id, "apply"), "POST", body), listingContext(id)), applyRoute.POST(request(owner, path(id, "apply"), "POST", body), listingContext(id))]); for (const response of calls) assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    const first = await calls[0].json() as EtsySyncJobDetail; assert.equal((await calls[1].json()).job.id, first.job.id);
    const opposite = await applyRoute.POST(request(owner, path(id, "apply"), "POST", decisionBody(current, [{ fieldKey: price.fieldKey, choice: "keep_local" }])), listingContext(id)); assert.equal(opposite.status, 409);
    assert.equal((await run(first.job.id)).job.items[0].status, "confirmed"); assert.equal((await check(id)).review!.fields.find((row) => row.fieldKey === price.fieldKey)?.baselineVersion, price.baselineVersion + 1);
    assert.equal((await applyRoute.POST(request(owner, path(id, "apply"), "POST", body), listingContext(id))).status, 200);
  });

  await t.test("owner authority, workspace isolation and current consent protect direct reads, decisions, jobs and already-open forms", async () => {
    const target = await retained.another("Kingfisher private sync authority"), id = target.draft.listing.id; let current = await prepare(id); current = await save(current, field(current, "description"), "Owner-only sync decision wording."); await approve(id); current = await check(id); const selected: EtsySyncDecision[] = [{ fieldKey: field(current, "description").fieldKey, choice: "keep_local" }];
    for (const person of [null, operator, reviewer, stranger, admin]) { const expected = person ? 403 : 401; assert.equal((await listRoute.GET(request(person, path()), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, expected); assert.equal((await listingRoute.GET(request(person, path(id)), listingContext(id))).status, expected); assert.equal((await checkRoute.POST(request(person, path(id, "check"), "POST", { requestKey: randomUUID() }), listingContext(id))).status, expected); assert.equal((await applyRoute.POST(request(person, path(id, "apply"), "POST", decisionBody(current, selected)), listingContext(id))).status, expected); assert.equal((await jobRoute.GET(request(person, jobPath(mainJobId)), jobContext(mainJobId))).status, expected); }
    assert.equal((await listingRoute.GET(request(owner, path(id, "", foreignWorkspace.id)), listingContext(id, foreignWorkspace.id))).status, 403);
    assert.equal((await listingRoute.GET(request(stranger, path(id, "", foreignWorkspace.id)), listingContext(id, foreignWorkspace.id))).status, 404);
    assert.equal((await jobRoute.GET(request(stranger, jobPath(mainJobId, "", foreignWorkspace.id)), jobContext(mainJobId, foreignWorkspace.id))).status, 404);
    assert.equal((await applyRoute.POST(request(stranger, path(id, "apply", foreignWorkspace.id), "POST", decisionBody(current, selected)), listingContext(id, foreignWorkspace.id))).status, 404);
    assert.equal((await applyRoute.POST(request(owner, path(id, "apply"), "POST", decisionBody(current, selected), "https://untrusted.example.test"), listingContext(id))).status, 403);
    assert.equal((await applyRoute.POST(request(owner, path(id, "apply"), "POST", decisionBody(current, selected, { confirmed: false })), listingContext(id))).status, 400);
    assert.equal((await applyRoute.POST(request(owner, path(id, "apply"), "POST", decisionBody(current, selected, { externalShopId: "99999" })), listingContext(id))).status, 400);
    const queued = await apply(current, selected), writes = remote.writes.length; await database.prisma.user.update({ where: { id: owner.id }, data: { banned: true } }); try { await worker().runOnce(); assert.equal(remote.writes.length, writes); } finally { await database.prisma.user.update({ where: { id: owner.id }, data: { banned: false } }); }
    assert.notEqual((await job(queued.job.id)).job.items[0].status, "confirmed"); const personal = await createDraftRepository(database.prisma).create(operator, personalWorkspace.id, { title: "Operator personal workspace survives unrelated sync authority loss" }); assert.equal((await database.prisma.listing.findUniqueOrThrow({ where: { id: personal.id } })).ownerId, operator.id); assert.equal(attempts.length, 0); assert.equal(await database.prisma.order.count(), 0);
  });

  await t.test("legacy imported listings without a proven common version require explicit review", async () => {
    const existing = retained.remote, externalId = "99887766", clone = structuredClone(existing); clone.listing.listingId = externalId; clone.listing.url = "https://www.etsy.com/listing/" + externalId; clone.listing.title = "Legacy Kingfisher without a PP028 publication"; clone.inventory.products.forEach((product, index) => { product.productId = String(9700001 + index * 2); product.offerings[0].offeringId = String(9700002 + index * 2); }); retained.connection.remote.records.set(externalId, clone);
    const importer = createEtsyImportService({ database: database.prisma, checkConnection: (actor, wid, shopId) => retained.connection.connection.assertReadListingsAllowed(actor, wid, shopId), fetchListings: async () => ({ ...retained.connection.context, listings: [{ listingId: externalId, title: clone.listing.title, state: "active", type: "physical", inventoryAvailable: true, variations: clone.inventory.products.map((product) => ({ variationId: product.productId, sku: product.sku, properties: product.properties.flatMap((property) => property.values.map((value) => ({ name: property.propertyName, value }))) })) }] }), now });
    const compared = await importer.preview(owner, workspace.id, { shopId: shopA.id, requestKey: randomUUID() }), selected = compared.items[0];
    const imported = await importer.confirmItem(owner, workspace.id, compared.batch.id, selected.id, { fingerprint: selected.fingerprint, requestKey: randomUUID(), action: "create", listingId: null, productId: retained.product.product.id, variations: selected.variations.map((variation) => ({ externalVariationId: variation.externalVariationId, variantId: variation.proposedVariantId })) });
    const listingId = imported.items[0].resultListingId!; assert.ok(listingId); const checked = await check(listingId); assert.ok(checked.review!.fields.some((row) => row.classification === "no_baseline")); const writes = remote.writes.length;
    const price = field(checked, "price", a4.sku); assert.equal(price.available, false); assert.match(price.reason ?? "", /approved price source/iu); assert.equal(price.baselineVersion, 0);
    const blocked = await preview(checked, [{ fieldKey: price.fieldKey, choice: "accept_remote" }]); assert.equal(blocked.canApply, false, "Importing never silently selects or approves a retail-price source.");
    const chosen = field(checked, "description"); assert.equal(chosen.classification, "no_baseline"); const queued = await apply(checked, [{ fieldKey: chosen.fieldKey, choice: "accept_remote" }]); assert.equal((await run(queued.job.id)).job.items[0].status, "confirmed"); assert.equal(remote.writes.length, writes);
    const refreshed = await check(listingId); assert.equal(field(refreshed, "description").classification, "unchanged"); assert.equal(field(refreshed, "price", a4.sku).available, false); assert.equal((await retained.library.get(owner, workspace.id, listingId)).assessment.complete, false);
  });
});
