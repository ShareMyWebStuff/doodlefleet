import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createEtsyReceiptService } from "../lib/etsy-receipts/service";
import { createEtsyReceiptWorker } from "../lib/etsy-receipts/worker";
import { receiptHash } from "../lib/etsy-receipts/policy";
import { syncReadinessHolds } from "../lib/order-readiness/data";
import type { OrderReadinessDetail } from "../lib/order-readiness/policy";
import { withWorkspaceAccess, type WorkspaceActor } from "../lib/workspaces/access";
import { createTestDatabase } from "./helpers/database";
import { readyEtsyReceiptCatalogue, etsyReceiptConnectionFixture, receiptFixtureIds } from "./helpers/etsy-receipt-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP033 preserves genuine PP032 private buyer evidence and assigned hold/task history through migration and replay", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261203040000_order_readiness" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-buyer-proof-owner", name: "Existing proof merchant", email: "legacy-buyer-proof@example.test", emailVerified: true, role: "seller", banned: false } }), workspace = await resolvePersonalWorkspace(database.prisma, actor), now = () => new Date("2026-12-03T12:00:00Z"), store = renderFixtureStorage(), shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints before buyer proofs" });
  const context = { database: database.prisma, actor, workspaceId: workspace.id, store, now }, retained = await readyEtsyReceiptCatalogue(context, shop.id), remote = await etsyReceiptConnectionFixture({ database: database.prisma, actor, workspaceId: workspace.id, shopId: shop.id, now }, retained.connection), configuration = { database: database.prisma, withSession: remote.withSession, checkConnection: (person: WorkspaceActor, wid: string, id: string) => remote.connection.assertReceiptReadAllowed(person, wid, id), now, scheduleEnabled: false }, receipts = createEtsyReceiptService(configuration);
  const job = await receipts.refreshCurrentReceipt(actor, workspace.id, shop.id, { receiptId: receiptFixtureIds.receipt, requestKey: randomUUID() }); await createEtsyReceiptWorker(configuration).runOnce(); assert.equal((await receipts.job(actor, workspace.id, job.job.id)).job.status, "completed");
  const receipt = await database.prisma.etsyOrderReceipt.findFirstOrThrow({ where: { receiptId: receiptFixtureIds.receipt } }), order = await receipts.get(actor, workspace.id, receipt.orderId), first = order.lines[0]; assert.ok(first);
  await withWorkspaceAccess(database.prisma, actor, workspace.id, "manage", async (tx, access) => {
    await tx.$executeRaw`SELECT set_config('peppypress.order_readiness_actor',${actor.id},true), set_config('peppypress.order_readiness_order',${order.order.id},true)`;
    const payload = { addressSource: "merchant", addressAvailability: "unknown", address: { name: "", firstLine: "", secondLine: "", city: "", region: "", postalCode: "", countryIso: "GB" }, gift: { isGift: true, message: "PRIVATE_PRE_PP033_GIFT", sender: "", instructions: "" }, personalisation: {}, ambiguousPersonalisation: [] };
    await tx.orderBuyerEvidence.create({ data: { workspaceId: workspace.id, orderId: order.order.id, receiptId: receipt.id, source: "merchant", payload, fingerprint: receiptHash(payload), requestKey: randomUUID(), reference: "Existing merchant confirmed buyer destination; full address remains outstanding.", actorId: actor.id, actorName: actor.name, createdAt: now() } });
    const detail = { ...order, lines: order.lines.map((line) => ({ ...line, blockers: line.id === first.id ? [{ code: "address", title: "Complete the buyer address", message: "The merchant has not yet confirmed a complete postal address.", nextAction: "Record the buyer's confirmed address fields.", href: `/workspaces/${workspace.id}/orders/${order.order.id}#buyer` }] : [] })) } as unknown as OrderReadinessDetail;
    await syncReadinessHolds(tx, actor, access, detail, now());
  });
  assert.equal(await database.prisma.orderBuyerEvidence.count(), 1); assert.equal(await database.prisma.orderReadinessHold.count(), 1); assert.equal(await database.prisma.workspaceTask.count({ where: { kind: "order_hold" } }), 1);
  const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name)), columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => String(row.column_name)));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records();
  for (const replay of [false, true]) { await database.migrate(); assert.deepEqual(await records(), before, replay ? "Replaying migration leaves earlier private evidence and assignments intact." : "The additive buyer-proof migration preserves original receipt and PP032 readiness records."); }
  assert.deepEqual(await receipts.get(actor, workspace.id, receipt.orderId), order);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
