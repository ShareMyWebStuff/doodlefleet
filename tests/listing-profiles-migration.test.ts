import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createShopRepository } from "../lib/workspaces/shops";
import { createShopSetupService } from "../lib/workspaces/shop-setup";
import { emptyShopSetupContent } from "../lib/workspaces/shop-setup-policy";
import { createTestDatabase } from "./helpers/database";
import { readyListingProfileDraft } from "./helpers/listing-profile-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP025 additive profiles preserve genuine PP024 draft identity, overrides and exact approved media/pricing references", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202200000_listing_library_editor" });
  t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-listing-profile-owner", name: "Existing profile merchant", email: "legacy-listing-profile@example.test", emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, actor), store = renderFixtureStorage();
  const shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints" });
  await createShopSetupService({ database: database.prisma }).save(actor, workspace.id, shop.id, { revision: 0, channel: "etsy", content: emptyShopSetupContent() });
  const now = () => new Date("2026-12-02T16:00:00Z");
  const retained = await readyListingProfileDraft({ database: database.prisma, actor, workspaceId: workspace.id, store, now }, shop.id);
  const legacy = await createDraftRepository(database.prisma).create(actor, workspace.id, { title: "Existing title-only draft before profiles" });
  const originalGallery = await retained.library.downloadMedia(actor, workspace.id, retained.draft.listing.id, retained.draft.assessment.media.items[0].id, { versionId: retained.pack.versions[0].id, checksum: retained.draft.assessment.media.items[0].checksum });
  const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name));
  // Compare every pre-existing column while permitting additive nullable metadata.
  const columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => row.column_name));
  async function records() {
    const result: Record<string, unknown[]> = {};
    for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return result;
  }
  const before = await records();
  await database.migrate();
  assert.deepEqual(await records(), before, "Introducing profiles does not rewrite saved listings or earlier approved data.");
  await database.migrate();
  assert.deepEqual(await records(), before, "Replaying migrations preserves every pre-profile row.");
  assert.deepEqual(await retained.library.get(actor, workspace.id, retained.draft.listing.id), retained.draft);
  const reopenedLegacy = await retained.library.get(actor, workspace.id, legacy.id);
  assert.equal(reopenedLegacy.listing.id, legacy.id); assert.equal(reopenedLegacy.listing.title, legacy.title); assert.equal(reopenedLegacy.editor.version, 0);
  const reopenedGallery = await retained.library.downloadMedia(actor, workspace.id, retained.draft.listing.id, retained.draft.assessment.media.items[0].id, { versionId: retained.pack.versions[0].id, checksum: retained.draft.assessment.media.items[0].checksum });
  assert.deepEqual(reopenedGallery, originalGallery);
  assert.equal(await database.prisma.listingProfile.count(), 0);
  assert.equal(await database.prisma.listingProfileApplication.count(), 0);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
