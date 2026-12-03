import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createDraftRepository } from "../lib/workspaces/drafts";
import { createShopRepository } from "../lib/workspaces/shops";
import { createShopSetupService } from "../lib/workspaces/shop-setup";
import { emptyShopSetupContent } from "../lib/workspaces/shop-setup-policy";
import { createListingProfileService } from "../lib/listing-profiles/service";
import { createTestDatabase } from "./helpers/database";
import { readyListingPublicationDraft } from "./helpers/listing-publication-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP026 additive publication review preserves genuine PP025 profile applications, draft overrides and exact prior approvals", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202210000_listing_profiles" });
  t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-listing-publication-owner", name: "Existing publication merchant", email: "legacy-listing-publication@example.test", emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, actor), store = renderFixtureStorage();
  const shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints" });
  await createShopSetupService({ database: database.prisma }).save(actor, workspace.id, shop.id, { revision: 0, channel: "etsy", content: emptyShopSetupContent() });
  const now = () => new Date("2026-12-02T17:00:00Z");
  const retained = await readyListingPublicationDraft({ database: database.prisma, actor, workspaceId: workspace.id, store, now }, shop.id);
  const profiles = createListingProfileService({ database: database.prisma, now });
  const botanical = await profiles.create(actor, workspace.id, { name: "Existing botanical profile", fields: { description: "Existing profile wording retained through publication migration." }, requestKey: randomUUID() });
  const comparison = await profiles.preview(actor, workspace.id, botanical.profile.id, retained.draft.listing.id);
  const application = await profiles.apply(actor, workspace.id, botanical.profile.id, retained.draft.listing.id, { versionId: comparison.version.id, expectedEditorVersion: comparison.editorVersion, expectedTitleVersion: comparison.listing.titleVersion, previewFingerprint: comparison.fingerprint, fields: ["description"], requestKey: randomUUID() });
  const originalDraft = await retained.library.get(actor, workspace.id, retained.draft.listing.id);
  const legacy = await createDraftRepository(database.prisma).create(actor, workspace.id, { title: "Existing title-only draft before publication review" });
  const hero = originalDraft.assessment.media.items[0]; assert.ok(hero);
  const originalGallery = await retained.library.downloadMedia(actor, workspace.id, originalDraft.listing.id, hero.id, { versionId: originalDraft.editor.mediaPackVersionId!, checksum: hero.checksum });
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
  await database.migrate(); assert.deepEqual(await records(), before, "Publication review does not rewrite merchant-owned records or earlier decisions.");
  await database.migrate(); assert.deepEqual(await records(), before, "Migration replay preserves every earlier row.");
  assert.deepEqual(await retained.library.get(actor, workspace.id, retained.draft.listing.id), originalDraft);
  assert.deepEqual((await profiles.listing(actor, workspace.id, retained.draft.listing.id)).applications[0], application.application);
  const reopenedLegacy = await retained.library.get(actor, workspace.id, legacy.id);
  assert.equal(reopenedLegacy.listing.id, legacy.id); assert.equal(reopenedLegacy.listing.title, legacy.title); assert.equal(reopenedLegacy.editor.version, 0);
  assert.deepEqual(await retained.library.downloadMedia(actor, workspace.id, originalDraft.listing.id, hero.id, { versionId: originalDraft.editor.mediaPackVersionId!, checksum: hero.checksum }), originalGallery);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
