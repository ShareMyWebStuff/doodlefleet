import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createTestDatabase } from "./helpers/database";
import { readyCustomerCaseCatalogue } from "./helpers/customer-case-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP036 preserves genuine PP035 delivered parcels, submitted files, buyer decisions and approval/task history through migration and replay", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261203120000_supplier_tracking_dispatch" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-customer-case-owner", name: "Existing support merchant", email: "legacy-customer-case@example.test", emailVerified: true, role: "seller", banned: false } }), workspace = await resolvePersonalWorkspace(database.prisma, actor), store = renderFixtureStorage(), now = () => new Date("2026-12-03T12:00:00Z"), shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints before customer cases" }), fixture = await readyCustomerCaseCatalogue({ database: database.prisma, actor, workspaceId: workspace.id, store, now }, shop.id);
  const beforeDelivery = await fixture.tracking.detail(actor, workspace.id, fixture.damagedOrder.order.id); assert.equal(beforeDelivery.allPhysicalDelivered, true); assert.equal(beforeDelivery.parcels.length, 2); assert.equal(fixture.kingfisherParcel.scope[0].quantity, 2);
  const delegate = await database.prisma.user.create({ data: { id: "legacy-support-operator", name: "Existing verified Operator", email: "legacy-support-operator@example.test", emailVerified: true, role: "seller", banned: false } }); await database.prisma.workspaceMembership.create({ data: { workspaceId: workspace.id, userId: delegate.id, role: "operator" } });
  const retainedFiles = new Map([...store.objects].map(([key, bytes]) => [key, Buffer.from(bytes)])), tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name)), columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => String(row.column_name)));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records();
  for (const replay of [false, true]) { try { await database.migrate(); } catch (error) { t.diagnostic(JSON.stringify((await database.pool.query("SELECT migration_name, logs FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL ORDER BY started_at")).rows)); throw error; } assert.deepEqual(await records(), before, replay ? "Replay retains delivered parcel and approval history." : "Customer cases must not rewrite order lines, parcel scope, original files, buyer decisions or existing work."); }
  assert.deepEqual(await fixture.tracking.detail(actor, workspace.id, fixture.damagedOrder.order.id), beforeDelivery); assert.equal(store.objects.size, retainedFiles.size); for (const [key, bytes] of retainedFiles) assert.deepEqual(store.objects.get(key), bytes);
  await assert.rejects(database.prisma.customerCaseGrant.create({ data: { workspaceId: workspace.id, shopId: shop.id, userId: delegate.id, expiresAt: new Date("2026-12-04T12:00:00Z"), reason: "A valid target still requires authenticated owner transaction context.", grantedById: actor.id, grantedByName: actor.name, requestKey: randomUUID(), createdAt: now() } })); assert.equal(await database.prisma.customerCaseGrant.count({ where: { workspaceId: workspace.id } }), 0);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
