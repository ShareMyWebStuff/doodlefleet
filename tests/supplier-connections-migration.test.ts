import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopSetupService } from "../lib/workspaces/shop-setup";
import { emptyShopSetupContent } from "../lib/workspaces/shop-setup-policy";
import { createTestDatabase } from "./helpers/database";
import { renderFixtureStorage } from "./helpers/render-storage";
import { legacySupplierConnectionBaseline } from "./helpers/supplier-connection-fixtures";

test("PP-064 additive ownership migration preserves genuine PP023 approved prices, sold snapshots, supplier evidence and shop setup", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202180000_pricing_contribution" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-fulfilment-owner", name: "Existing fulfilment merchant", email: "legacy-fulfilment@example.test", emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, actor), store = renderFixtureStorage();
  const retained = await legacySupplierConnectionBaseline({ database: database.prisma, store, actor, workspaceId: workspace.id });
  const setup = createShopSetupService({ database: database.prisma });
  const content = { ...emptyShopSetupContent(), sections: [{ id: "a1111111-1111-4111-8111-111111111111", title: "Existing nursery prints" }], branding: { logoReference: "Existing logo retained privately", bannerReference: "Existing shop banner" } };
  await setup.save(actor, workspace.id, retained.shop.id, { revision: 0, channel: "etsy", content });
  await database.pool.query("INSERT INTO marketplace_connections (id,owner_id,workspace_id,shop_id,marketplace,external_shop_id,status,created_at) VALUES ('legacy-etsy-pending-fulfilment',$1,$2,$3,'etsy','merchant-entered-shop-hint','pending','2026-11-29T10:03:00.123456Z')", [actor.id, workspace.id, retained.shop.id]);
  const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name));
  const columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => row.column_name));
  async function records() {
    const result: Record<string, unknown[]> = {};
    for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return result;
  }
  const before = await records();
  await database.migrate(); assert.deepEqual(await records(), before, "Existing merchant setup, exact money and earlier private evidence remain unchanged.");
  await database.migrate(); assert.deepEqual(await records(), before, "Replaying committed migrations cannot duplicate or promote a supplier hint.");
  assert.deepEqual((await retained.pricing.getVersion(actor, workspace.id, retained.pricingProfile.profile.id, 1)).snapshot, retained.pricingProfile.versions[0].snapshot);
  assert.deepEqual(await retained.pricing.getSaleSnapshot(actor, workspace.id, retained.sale.id), retained.sale);
  assert.deepEqual((await retained.collections.getOrderLine(actor, workspace.id, retained.line.id)).snapshot, retained.line.snapshot);
  assert.deepEqual((await retained.photos.download(actor, workspace.id, retained.option.option.id, retained.sample.sample.id, retained.photo.id)).bytes, retained.photoBytes);
  assert.equal((await retained.supplier.productionEligibility(actor, workspace.id, retained.catalogue.product.id, retained.variant.id, { market: "GB" })).productionReady, true);
  assert.equal((await database.prisma.marketplaceConnection.findUniqueOrThrow({ where: { id: "legacy-etsy-pending-fulfilment" } })).status, "pending");
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
