import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createTestDatabase } from "./helpers/database";
import { readyBuyerProofCatalogue, currentBuyerProof } from "./helpers/buyer-proof-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP034 preserves genuine PP033 buyer decisions, exact production files and earlier receipt/hold history through migration and replay", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261203050000_buyer_proofs" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-supplier-submit-owner", name: "Existing supplier merchant", email: "legacy-supplier-submit@example.test", emailVerified: true, role: "seller", banned: false } }), workspace = await resolvePersonalWorkspace(database.prisma, actor), store = renderFixtureStorage(), now = () => new Date("2026-12-03T12:00:00Z"), shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints before supplier submission" }), fixture = await readyBuyerProofCatalogue({ database: database.prisma, actor, workspaceId: workspace.id, store, now }, shop.id);
  await fixture.generate(null); const detail = await fixture.drain(), version = currentBuyerProof(detail), link = await fixture.share(detail);
  await fixture.proofService.decide(link.token, fixture.lineId, version.id, { decision: "approved", comment: "Existing buyer explicitly approved the retained exact production file.", confirmed: true, requestKey: randomUUID() });
  const approved = await fixture.proofService.getLine(actor, workspace.id, fixture.lineId), reference = await fixture.proofService.fulfilmentReference(actor, workspace.id, fixture.lineId), file = await fixture.proofService.productionFile(actor, workspace.id, fixture.lineId, { versionId: version.id }); assert.equal(approved.versions[0].decision!.contentHash, file.sha256); assert.equal(reference.sha256, file.sha256);
  const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name)), columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => String(row.column_name)));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records();
  for (const replay of [false, true]) { try { await database.migrate(); } catch (error) { t.diagnostic(JSON.stringify((await database.pool.query("SELECT migration_name, logs FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL ORDER BY started_at")).rows)); throw error; } assert.deepEqual(await records(), before, replay ? "Replay retains exact earlier buyer consent and receipt snapshots." : "Supplier intents/grants do not rewrite PP033 files, decisions, original buyer answers, holdings or tasks."); }
  assert.deepEqual(await fixture.proofService.getLine(actor, workspace.id, fixture.lineId), approved); assert.deepEqual(await fixture.proofService.fulfilmentReference(actor, workspace.id, fixture.lineId), reference); assert.deepEqual((await fixture.proofService.productionFile(actor, workspace.id, fixture.lineId, { versionId: version.id })).bytes, file.bytes);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
