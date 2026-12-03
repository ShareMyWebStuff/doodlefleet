import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createTestDatabase } from "./helpers/database";
import { readySupplierOrderCatalogue } from "./helpers/supplier-order-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP035 migration preserves the genuine submitted PP034 order, production capabilities, buyer decisions and earlier receipt history", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261203060000_supplier_order_submission" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-supplier-tracking-owner", name: "Existing dispatch merchant", email: "legacy-supplier-tracking@example.test", emailVerified: true, role: "seller", banned: false } }), workspace = await resolvePersonalWorkspace(database.prisma, actor), store = renderFixtureStorage(), now = () => new Date("2026-12-03T12:00:00Z"), shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints before supplier tracking" }), fixture = await readySupplierOrderCatalogue({ database: database.prisma, actor, workspaceId: workspace.id, store, now }, shop.id);
  const review = await fixture.supplierOrders.review(actor, workspace.id, fixture.current.orderId);
  await fixture.supplierOrders.confirm(actor, workspace.id, fixture.current.orderId, { fingerprint: review.fingerprint, confirmed: true, requestKey: randomUUID() });
  await fixture.worker().runOnce();
  const submitted = await fixture.supplierOrders.review(actor, workspace.id, fixture.current.orderId); assert.equal(submitted.intent!.status, "submitted"); assert.ok(submitted.intent!.supplierOrderId); assert.equal(submitted.etsyStatus, "paid");
  const file = await database.prisma.supplierSubmissionFile.findFirstOrThrow({ where: { intentId: submitted.intent!.id, lineId: fixture.current.lineId } }), cap = fixture.transport.submissions[0].products[0].image!.artwork_url, token = new URL(cap).searchParams.get("token"), production = await fixture.delivery.file(submitted.intent!.id, fixture.current.lineId, token);
  assert.equal(production.sha256, fixture.current.production.sha256); assert.equal(file.checksum, production.sha256);
  const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name)), columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => String(row.column_name)));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records();
  for (const replay of [false, true]) { try { await database.migrate(); } catch (error) { t.diagnostic(JSON.stringify((await database.pool.query("SELECT migration_name, logs FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL ORDER BY started_at")).rows)); throw error; } assert.deepEqual(await records(), before, replay ? "Replay preserves earlier supplier, proof and receipt facts." : "Tracking records do not rewrite the previously submitted supplier order, its exact file or buyer approval."); }
  assert.deepEqual(await fixture.supplierOrders.review(actor, workspace.id, fixture.current.orderId), submitted); assert.deepEqual((await fixture.delivery.file(submitted.intent!.id, fixture.current.lineId, token)).bytes, production.bytes); assert.equal(fixture.transport.calls.filter((call) => call.method === "POST").length, 1);
  await assert.rejects(database.prisma.supplierTrackingState.create({ data: { workspaceId: workspace.id, intentId: submitted.intent!.id, requesterId: actor.id, requesterName: "Unscoped raw write", nextPollAt: now(), createdAt: now(), updatedAt: now() } }), "A caller without the authenticated transaction context cannot create private tracking records.");
  assert.equal(await database.prisma.supplierTrackingState.count({ where: { workspaceId: workspace.id } }), 0);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
