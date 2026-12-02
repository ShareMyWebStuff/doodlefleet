import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createShopSetupService } from "../lib/workspaces/shop-setup";
import { emptyShopSetupContent } from "../lib/workspaces/shop-setup-policy";
import { createListingProfileService } from "../lib/listing-profiles/service";
import { createListingPublicationService } from "../lib/listing-publication/service";
import { createTestDatabase } from "./helpers/database";
import { publicationFixtureSettings, readyListingPublicationDraft } from "./helpers/listing-publication-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP027 additive import records preserve genuine PP026 sign-off, prior profile applications, rich draft edits and exact private media", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202220000_listing_publication_signoff" });
  t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-etsy-import-owner", name: "Existing import merchant", email: "legacy-etsy-import@example.test", emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, actor), store = renderFixtureStorage();
  const shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints" });
  await createShopSetupService({ database: database.prisma }).save(actor, workspace.id, shop.id, { revision: 0, channel: "etsy", content: { ...emptyShopSetupContent(), delivery: { destinations: "GB", processingEstimate: "Dispatch in one to three business days." } } });
  const now = () => new Date("2026-12-02T17:00:00Z");
  const retained = await readyListingPublicationDraft({ database: database.prisma, actor, workspaceId: workspace.id, store, now }, shop.id);
  const profiles = createListingProfileService({ database: database.prisma, now });
  const profile = await profiles.create(actor, workspace.id, { name: "Existing Kingfisher profile", fields: { description: "Existing profile wording before import and matching." }, requestKey: randomUUID() });
  const compared = await profiles.preview(actor, workspace.id, profile.profile.id, retained.draft.listing.id);
  const application = await profiles.apply(actor, workspace.id, profile.profile.id, retained.draft.listing.id, { versionId: compared.version.id, expectedEditorVersion: compared.editorVersion, expectedTitleVersion: compared.listing.titleVersion, previewFingerprint: compared.fingerprint, fields: ["description"], requestKey: randomUUID() });
  const publication = createListingPublicationService({ database: database.prisma, storage: store.storage, now });
  const ready = await publication.saveSettings(actor, workspace.id, retained.draft.listing.id, { expectedVersion: 0, requestKey: randomUUID(), content: publicationFixtureSettings });
  assert.deepEqual(ready.validation.blocking, []);
  const approved = await publication.signoff(actor, workspace.id, retained.draft.listing.id, { fingerprint: ready.fingerprint, requestKey: randomUUID(), note: "Existing PP026 owner consent before Etsy import." });
  assert.ok(approved.currentApproval);
  const approvalId = approved.currentApproval.approvalId;
  const originalDraft = await retained.library.get(actor, workspace.id, retained.draft.listing.id);
  const originalConsent = await publication.history(actor, workspace.id, retained.draft.listing.id, approvalId);
  const hero = originalConsent.snapshot.media.items[0]; assert.ok(hero);
  const originalImage = await publication.downloadHistoryMedia(actor, workspace.id, retained.draft.listing.id, approvalId, hero.id);
  const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name));
  const columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => String(row.column_name)));
  async function records() {
    const result: Record<string, unknown[]> = {};
    for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return result;
  }
  const before = await records();
  for (const replay of [false, true]) {
    try { await database.migrate(); }
    catch (error) {
      const failed = await database.pool.query("SELECT migration_name, logs FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL ORDER BY started_at");
      t.diagnostic(JSON.stringify(failed.rows));
      throw error;
    }
    assert.deepEqual(await records(), before, replay ? "Migration replay retains every prior row." : "Import staging and identity links do not rewrite earlier merchant records or consent.");
  }
  assert.deepEqual(await retained.library.get(actor, workspace.id, retained.draft.listing.id), originalDraft);
  assert.deepEqual(await publication.history(actor, workspace.id, retained.draft.listing.id, approvalId), originalConsent);
  assert.deepEqual(await publication.downloadHistoryMedia(actor, workspace.id, retained.draft.listing.id, approvalId, hero.id), originalImage);
  assert.deepEqual((await profiles.listing(actor, workspace.id, retained.draft.listing.id)).applications[0], application.application);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
