import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createTestDatabase } from "./helpers/database";
import { readyEtsySyncCatalogue } from "./helpers/etsy-sync-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP029 additive field reviews preserve genuine PP028 publication, exact identities, owner approvals and private media", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261203000000_etsy_listing_publishing" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-etsy-sync-owner", name: "Existing sync merchant", email: "legacy-sync@example.test", emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, actor), store = renderFixtureStorage(), now = () => new Date("2026-12-03T01:00:00Z"), shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints before sync" });
  const retained = await readyEtsySyncCatalogue({ database: database.prisma, actor, workspaceId: workspace.id, store, now }, shop.id);
  const beforeListing = await retained.library.get(actor, workspace.id, retained.draft.listing.id), beforeJob = await retained.publisher.get(actor, workspace.id, retained.published.job.id); assert.equal(beforeJob.job.status, "published"); assert.equal(beforeListing.listing.status, "active");
  const approval = retained.approved.currentApproval!; assert.ok(approval);
  const beforeHistory = await retained.publication.history(actor, workspace.id, retained.draft.listing.id, approval.approvalId), hero = approval.snapshot.media.items[0], beforeBytes = await retained.publication.downloadHistoryMedia(actor, workspace.id, retained.draft.listing.id, approval.approvalId, hero.id);
  const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name)), columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => String(row.column_name)));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records();
  for (const replay of [false, true]) {
    try { await database.migrate(); } catch (error) { t.diagnostic(JSON.stringify((await database.pool.query("SELECT migration_name, logs FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL ORDER BY started_at")).rows)); throw error; }
    assert.deepEqual(await records(), before, replay ? "Migration replay preserves existing merchant evidence." : "Adding sync records cannot rewrite prior prices, connection grants, canonical IDs or publication receipts.");
  }
  assert.deepEqual(await retained.library.get(actor, workspace.id, retained.draft.listing.id), beforeListing);
  assert.deepEqual(await retained.publisher.get(actor, workspace.id, retained.published.job.id), beforeJob);
  assert.deepEqual(await retained.publication.history(actor, workspace.id, retained.draft.listing.id, approval.approvalId), beforeHistory);
  assert.deepEqual(await retained.publication.downloadHistoryMedia(actor, workspace.id, retained.draft.listing.id, approval.approvalId, hero.id), beforeBytes);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
