import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createProductService } from "../lib/products/service";
import { createCollectionService } from "../lib/collections/service";
import { createEtsyReceiptService } from "../lib/etsy-receipts/service";
import { createEtsyReceiptWorker } from "../lib/etsy-receipts/worker";
import type { WorkspaceActor } from "../lib/workspaces/access";
import { createTestDatabase } from "./helpers/database";
import { readyEtsyReceiptCatalogue, etsyReceiptConnectionFixture, etsyRawReceipt, receiptFixtureIds } from "./helpers/etsy-receipt-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP032 preserves genuine PP031 paid/cancellation history and earlier immutable bundle order snapshots", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261203030000_etsy_receipts" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-readiness-owner", name: "Existing readiness merchant", email: "legacy-readiness@example.test", emailVerified: true, role: "seller", banned: false } }), workspace = await resolvePersonalWorkspace(database.prisma, actor), store = renderFixtureStorage(), now = () => new Date("2026-12-03T12:00:00Z"), context = { database: database.prisma, actor, workspaceId: workspace.id, store, now };
  const shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints before readiness" }), retained = await readyEtsyReceiptCatalogue(context, shop.id), remote = await etsyReceiptConnectionFixture({ database: database.prisma, actor, workspaceId: workspace.id, shopId: shop.id, now }, retained.connection), configuration = { database: database.prisma, withSession: remote.withSession, checkConnection: (person: WorkspaceActor, wid: string, id: string) => remote.connection.assertReceiptReadAllowed(person, wid, id), now, scheduleEnabled: false }, receipts = createEtsyReceiptService(configuration);
  async function ingest() { const queued = await receipts.refreshCurrentReceipt(actor, workspace.id, shop.id, { receiptId: receiptFixtureIds.receipt, requestKey: randomUUID() }); await createEtsyReceiptWorker(configuration).runOnce(); assert.equal((await receipts.job(actor, workspace.id, queued.job.id)).job.status, "completed"); }
  await ingest(); remote.setRows([etsyRawReceipt({ status: "canceled", updated: 1796285900, refunded: true })]); await ingest();
  const receipt = await database.prisma.etsyOrderReceipt.findFirstOrThrow({ where: { receiptId: receiptFixtureIds.receipt } }), previous = await receipts.get(actor, workspace.id, receipt.orderId); assert.equal(previous.history.length, 2); assert.equal(previous.lines.length, 2); assert.equal(previous.order.status, "cancelled");
  const products = createProductService({ database: database.prisma, now }), collections = createCollectionService({ database: database.prisma, now });
  let digital = await products.createProduct(actor, workspace.id, { name: "Earlier digital bundle component", type: "digital", artworkId: retained.artwork.artworkId }); digital = await products.addVariant(actor, workspace.id, digital.product.id, { sku: "LEGACY-READINESS-DIGITAL", status: "active" });
  const set = await collections.createSet(actor, workspace.id, { name: "Earlier digital pair", sku: "LEGACY-READINESS-PAIR", components: [{ variantId: digital.variants[0].id, quantity: 2 }], requestKey: randomUUID() }); await collections.setStatus(actor, workspace.id, set.set.id, { status: "active", version: 1, market: "GB" });
  const order = await database.prisma.order.create({ data: { id: randomUUID(), ownerId: actor.id, workspaceId: workspace.id, shopId: shop.id, reference: "Existing pre-readiness bundle order", status: "pending" } }); await collections.recordPurchase(actor, workspace.id, set.set.id, { version: 1, market: "GB", quantity: 3, purchaseAt: now().toISOString(), orderId: order.id, externalLineRef: "pre-pp032-bundle-line", requestKey: randomUUID() });
  const beforeBundle = await database.prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { lines: true } }); assert.equal((beforeBundle.lines[0].snapshot as { components: { totalQuantity: number }[] }).components[0].totalQuantity, 6);
  const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name)), columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => String(row.column_name)));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records();
  for (const replay of [false, true]) { try { await database.migrate(); } catch (error) { t.diagnostic(JSON.stringify((await database.pool.query("SELECT migration_name, logs FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL ORDER BY started_at")).rows)); throw error; } assert.deepEqual(await records(), before, replay ? "Replaying migration retains all previous rows." : "Private buyer intake and readiness add records without rewriting PP031 sanitized history or purchase snapshots."); }
  assert.deepEqual(await receipts.get(actor, workspace.id, receipt.orderId), previous); assert.deepEqual(await database.prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { lines: true } }), beforeBundle);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
