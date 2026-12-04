import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { register } from "node:module";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createProductFeedFixture } from "./helpers/product-feed-fixtures";

register(new URL("./helpers/product-feed-runtime-loader.mjs", import.meta.url));
test("PP053 additive migration preserves approved sources, private media, organic posts and existing shop access", { timeout: 300_000 }, async (t) => {
  const fixture = await createProductFeedFixture({ migrateThrough: "20261204230000_social_publication_responses", catalogue: false }); t.after(() => fixture.close());
  async function retained() { return {
    products: await fixture.database.prisma.product.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    listings: await fixture.database.prisma.listing.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    signoffs: await fixture.database.prisma.listingPublicationSignoff.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    mediaVersions: await fixture.database.prisma.mediaPackVersion.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    entries: await fixture.database.prisma.marketingEntry.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    revisions: await fixture.database.prisma.marketingEntryRevision.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    connections: await fixture.database.prisma.marketplaceConnection.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    grants: await fixture.database.prisma.workspaceMembership.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { userId: "asc" } }),
  }; }
  const before = await retained(), bytes = new Map([...fixture.store.objects].map(([key, value]) => [key, Buffer.from(value)]));
  assert.ok(before.signoffs.length); assert.ok(before.revisions.some((revision) => revision.readyAt && revision.approvalRequestId));
  await fixture.database.migrate(); await fixture.database.migrate(); assert.deepEqual(await retained(), before);
  assert.equal(await fixture.database.prisma.productFeedConfiguration.count(), 0); assert.equal(await fixture.database.prisma.productFeedDelivery.count(), 0); assert.equal(await fixture.database.prisma.productFeedObservation.count(), 0);
  assert.equal(fixture.store.objects.size, bytes.size); for (const [key, value] of bytes) assert.deepEqual(fixture.store.objects.get(key), value);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: fixture.database.connectionString }, windowsHide: true });
  fixture.assertNoFeedExternalRequests();
});
