import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createLaunchChecklistService } from "../lib/launch-checklists/service";
import { createProductService } from "../lib/products/service";
import { createCollectionService } from "../lib/collections/service";
import { createTestDatabase } from "./helpers/database";
import { readyLaunchChecklistCatalogue, launchChecklistFixtureEvidence } from "./helpers/launch-checklist-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP031 preserves genuine signed-off PP030 evidence and immutable legacy bundle purchase snapshots", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261203020000_shop_launch_checklist" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-receipt-owner", name: "Existing receipt merchant", email: "legacy-receipt@example.test", emailVerified: true, role: "seller", banned: false } }), workspace = await resolvePersonalWorkspace(database.prisma, actor), store = renderFixtureStorage(), now = () => new Date("2026-12-03T09:00:00Z"), context = { database: database.prisma, actor, workspaceId: workspace.id, store, now };
  const shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints before receipt import" }), retained = await readyLaunchChecklistCatalogue(context, shop.id), launch = createLaunchChecklistService({ database: database.prisma, now });
  let pilot = await launch.create(actor, workspace.id, { shopId: shop.id, publicationJobIds: [retained.published.job.id], requestKey: randomUUID() });
  for (const device of ["desktop", "mobile"]) pilot = await launch.inspect(actor, workspace.id, pilot.pilot.id, { listingId: retained.pilot.listingId, device, url: retained.pilot.listingUrl, hero: "correct", price: "correct", variants: "correct", outcome: "passed", notes: "Owner inspected the exact published Kingfisher pilot before receipt ingestion existed.", reference: "Retained local-only buyer inspection evidence.", requestKey: randomUUID() });
  pilot = await launch.approveSpend(actor, workspace.id, pilot.pilot.id, { route: "Merchant-performed external route", permissionReference: "Owner recorded the relevant provider permission for this external fixture route.", amountMinor: 3000, currency: "GBP", note: "Existing external pilot spending approval, not an order.", requestKey: randomUUID() });
  pilot = await launch.recordOrder(actor, workspace.id, pilot.pilot.id, { listingId: retained.pilot.listingId, spendId: pilot.evidence.find((row) => row.kind === "spend")!.id, orderReference: launchChecklistFixtureEvidence.orderReference, amountMinor: 2700, currency: "GBP", reference: launchChecklistFixtureEvidence.orderEvidence, placedExternally: true, requestKey: randomUUID() });
  pilot = await launch.recordTracking(actor, workspace.id, pilot.pilot.id, { orderEvidenceId: pilot.evidence.find((row) => row.kind === "order")!.id, carrier: launchChecklistFixtureEvidence.carrier, trackingReference: launchChecklistFixtureEvidence.trackingReference, issuedAt: "2026-12-03", reference: launchChecklistFixtureEvidence.trackingEvidence, issued: true, requestKey: randomUUID() });
  pilot = await launch.signoff(actor, workspace.id, pilot.pilot.id, { fingerprint: pilot.readiness.fingerprint, note: "Owner signed off this exact pilot evidence before PP031.", confirmed: true, requestKey: randomUUID() }); assert.equal(pilot.readiness.canExpand, true);
  const products = createProductService({ database: database.prisma, now }), collections = createCollectionService({ database: database.prisma, now });
  let digital = await products.createProduct(actor, workspace.id, { name: "Existing digital bundle component", type: "digital", artworkId: retained.product.product.sourceArtwork.id }); digital = await products.addVariant(actor, workspace.id, digital.product.id, { sku: "LEGACY-RECEIPT-DIGITAL", status: "active" });
  const set = await collections.createSet(actor, workspace.id, { name: "Existing digital pair", sku: "LEGACY-RECEIPT-PAIR", components: [{ variantId: digital.variants[0].id, quantity: 2 }], requestKey: randomUUID() }); await collections.setStatus(actor, workspace.id, set.set.id, { status: "active", version: 1, market: "GB" });
  const order = await database.prisma.order.create({ data: { id: randomUUID(), ownerId: actor.id, workspaceId: workspace.id, shopId: shop.id, reference: "Existing pre-import bundle order", status: "pending" } });
  const line = await collections.recordPurchase(actor, workspace.id, set.set.id, { version: 1, market: "GB", quantity: 3, purchaseAt: now().toISOString(), orderId: order.id, externalLineRef: "pre-pp031-bundle-line", requestKey: randomUUID() }); assert.equal(line.snapshot.components[0].totalQuantity, 6);
  const beforePilot = await launch.get(actor, workspace.id, pilot.pilot.id), beforeOrder = await database.prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { lines: true } });
  const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name)), columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => String(row.column_name)));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records();
  for (const replay of [false, true]) { try { await database.migrate(); } catch (error) { t.diagnostic(JSON.stringify((await database.pool.query("SELECT migration_name, logs FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL ORDER BY started_at")).rows)); throw error; } assert.deepEqual(await records(), before, replay ? "A repeated deploy retains every old row and purchase snapshot." : "Receipt import adds records without rewriting existing shop evidence, prices, private media or bundle lines."); }
  assert.deepEqual(await launch.get(actor, workspace.id, pilot.pilot.id), beforePilot); assert.deepEqual(await database.prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { lines: true } }), beforeOrder);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
