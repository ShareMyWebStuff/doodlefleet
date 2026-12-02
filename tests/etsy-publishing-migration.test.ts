import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createEtsyImportService } from "../lib/etsy-imports/service";
import { createShopRepository } from "../lib/workspaces/shops";
import { createTestDatabase } from "./helpers/database";
import { etsyImportConnectionFixture } from "./helpers/etsy-import-fixtures";
import { readyEtsyPublishingDraft } from "./helpers/etsy-publishing-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP028 adds durable publication records without rewriting genuine PP027 identity receipts, credentials, approvals or private media", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202230000_etsy_listing_import" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-etsy-publishing-owner", name: "Existing publishing merchant", email: "legacy-publishing@example.test", emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, actor), store = renderFixtureStorage(), now = () => new Date("2026-12-02T22:00:00Z");
  const shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints existing shop" });
  const retained = await readyEtsyPublishingDraft({ database: database.prisma, actor, workspaceId: workspace.id, store, now }, shop.id);
  const provider = await etsyImportConnectionFixture({ database: database.prisma, actor, workspaceId: workspace.id, shopId: shop.id, now, rows: [
    { id: "70101", title: "Existing Etsy identity preserving local Kingfisher copy", variations: [{ id: "7010101", sku: retained.product.variants[0].sku }, { id: "7010102", sku: retained.product.variants[1].sku }] },
    { id: "70102", title: "Existing imported legacy no-SKU listing", variations: [{ id: "7010201", sku: null }] },
    { id: "70103", title: "Existing skipped Etsy listing", variations: [{ id: "7010301", sku: null }] },
  ] });
  const imports = createEtsyImportService({ database: database.prisma, fetchListings: (person, wid, shopId) => provider.connection.readListings(person, wid, shopId), checkConnection: (person, wid, shopId) => provider.connection.assertReadListingsAllowed(person, wid, shopId), now });
  let imported = await imports.preview(actor, workspace.id, { shopId: shop.id, requestKey: randomUUID() });
  for (const externalListingId of ["70101", "70102", "70103"]) {
    const item = imported.items.find((candidate) => candidate.externalListingId === externalListingId)!; assert.ok(item);
    imported = await imports.confirmItem(actor, workspace.id, imported.batch.id, item.id, { fingerprint: item.fingerprint, requestKey: randomUUID(), action: externalListingId === "70103" ? "skip" : item.outcome === "match" ? "match" : "create", listingId: externalListingId === "70103" ? null : item.proposedTarget?.listingId ?? null, productId: externalListingId === "70103" ? null : item.proposedTarget?.productId ?? null, variations: externalListingId === "70103" ? [] : item.variations.map((variation) => ({ externalVariationId: variation.externalVariationId, variantId: variation.proposedVariantId })) });
  }
  const beforeDraft = await retained.library.get(actor, workspace.id, retained.draft.listing.id);
  const beforeReview = await retained.publication.get(actor, workspace.id, retained.draft.listing.id); assert.ok(beforeReview.currentApproval);
  const hero = beforeReview.currentApproval.snapshot.media.items[0];
  const beforeBytes = await retained.publication.downloadHistoryMedia(actor, workspace.id, retained.draft.listing.id, beforeReview.currentApproval.approvalId, hero.id);
  const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name)), columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => String(row.column_name)));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records();
  for (const replay of [false, true]) {
    try { await database.migrate(); } catch (error) { t.diagnostic(JSON.stringify((await database.pool.query("SELECT migration_name, logs FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL ORDER BY started_at")).rows)); throw error; }
    assert.deepEqual(await records(), before, replay ? "Migration replay preserves existing records." : "A publishing migration cannot alter earlier merchant consent, identities or file evidence.");
  }
  assert.deepEqual(await retained.library.get(actor, workspace.id, retained.draft.listing.id), beforeDraft);
  assert.deepEqual(await retained.publication.get(actor, workspace.id, retained.draft.listing.id), beforeReview);
  assert.deepEqual(await retained.publication.downloadHistoryMedia(actor, workspace.id, retained.draft.listing.id, beforeReview.currentApproval.approvalId, hero.id), beforeBytes);
  assert.deepEqual(await imports.get(actor, workspace.id, imported.batch.id), imported);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
