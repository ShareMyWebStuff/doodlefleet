import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createEtsySyncService } from "../lib/etsy-sync/service";
import { createEtsySyncWorker } from "../lib/etsy-sync/worker";
import { createShopRepository } from "../lib/workspaces/shops";
import { createTestDatabase } from "./helpers/database";
import { readyLaunchChecklistCatalogue } from "./helpers/launch-checklist-fixtures";
import { etsySyncConnectionFixture } from "./helpers/etsy-sync-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP030 adds launch evidence without rewriting genuine PP029 common versions, decisions or earlier publication proof", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261203010000_etsy_listing_sync" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-launch-owner", name: "Existing launch merchant", email: "legacy-launch@example.test", emailVerified: true, role: "seller", banned: false } }), workspace = await resolvePersonalWorkspace(database.prisma, actor), store = renderFixtureStorage(), now = () => new Date("2026-12-03T06:00:00Z"), context = { database: database.prisma, actor, workspaceId: workspace.id, store, now };
  const shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints before launch checklist" }), retained = await readyLaunchChecklistCatalogue(context, shop.id), connection = etsySyncConnectionFixture(context, retained.connection);
  const sync = createEtsySyncService({ database: database.prisma, withSession: connection.withSession, checkConnection: (person, wid, id) => connection.connection.assertSyncAllowed(person, wid, id), now });
  let current = await sync.check(actor, workspace.id, retained.draft.listing.id, { requestKey: randomUUID() }); assert.ok(current.review);
  const stock = current.review.fields.find((field) => field.field === "stock" && field.available)!; assert.ok(stock);
  await sync.saveLocal(actor, workspace.id, current.listing.id, { reviewId: current.review.id, fingerprint: current.review.fingerprint, fieldKey: stock.fieldKey, value: Number(stock.local) + 1, requestKey: randomUUID() });
  current = await sync.check(actor, workspace.id, current.listing.id, { requestKey: randomUUID() }); assert.ok(current.review);
  const queued = await sync.apply(actor, workspace.id, current.listing.id, { reviewId: current.review.id, fingerprint: current.review.fingerprint, decisions: [{ fieldKey: stock.fieldKey, choice: "accept_remote" }], confirmed: true, requestKey: randomUUID() });
  await createEtsySyncWorker({ database: database.prisma, withSession: connection.withSession, now }).runOnce(); assert.equal((await sync.job(actor, workspace.id, queued.job.id)).job.items[0].status, "confirmed");
  await sync.check(actor, workspace.id, current.listing.id, { requestKey: randomUUID() });
  const beforeSync = await sync.get(actor, workspace.id, current.listing.id), beforeJob = await sync.job(actor, workspace.id, queued.job.id), beforePublished = await retained.publisher.get(actor, workspace.id, retained.published.job.id);
  assert.ok(beforeSync.review!.fields.some((field) => field.baselineVersion > 1));
  const approval = retained.approved.currentApproval!; assert.ok(approval); const hero = approval.snapshot.media.items[0], beforeBytes = await retained.publication.downloadHistoryMedia(actor, workspace.id, retained.draft.listing.id, approval.approvalId, hero.id);
  const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name)), columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => String(row.column_name)));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records();
  for (const replay of [false, true]) { try { await database.migrate(); } catch (error) { t.diagnostic(JSON.stringify((await database.pool.query("SELECT migration_name, logs FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL ORDER BY started_at")).rows)); throw error; } assert.deepEqual(await records(), before, replay ? "Migration replay retains all earlier evidence." : "Launch readiness records cannot alter existing sync decisions, supplier history or encrypted credentials."); }
  assert.deepEqual(await sync.get(actor, workspace.id, current.listing.id), beforeSync); assert.deepEqual(await sync.job(actor, workspace.id, queued.job.id), beforeJob); assert.deepEqual(await retained.publisher.get(actor, workspace.id, retained.published.job.id), beforePublished); assert.deepEqual(await retained.publication.downloadHistoryMedia(actor, workspace.id, retained.draft.listing.id, approval.approvalId, hero.id), beforeBytes);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
