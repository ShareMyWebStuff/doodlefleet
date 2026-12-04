import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { register } from "node:module";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createSocialPostFixture } from "./helpers/social-post-fixtures";

register(new URL("./helpers/social-post-runtime-loader.mjs", import.meta.url));

test("PP052 additive migration preserves approved calendar revisions, live destinations, private creative and workspace assignments", { timeout: 300_000 }, async (t) => {
  const fixture = await createSocialPostFixture({ migrateThrough: "20261204220000_marketing_content_calendar", grantOperator: false }); t.after(() => fixture.close());
  async function retained() { return {
    campaigns: await fixture.database.prisma.marketingCampaign.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    entries: await fixture.database.prisma.marketingEntry.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    revisions: await fixture.database.prisma.marketingEntryRevision.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    approvals: await fixture.database.prisma.approvalRequest.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    tasks: await fixture.database.prisma.workspaceTask.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    publications: await fixture.database.prisma.etsyPublishJob.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    grants: await fixture.database.prisma.workspaceMembership.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { userId: "asc" } }),
  }; }
  const before = await retained(), bytes = new Map([...fixture.store.objects].map(([key, value]) => [key, Buffer.from(value)]));
  assert.ok(before.revisions.some((revision) => revision.readyAt && revision.approvalRequestId));
  await fixture.database.migrate(); await fixture.database.migrate(); assert.deepEqual(await retained(), before);
  assert.equal(await fixture.database.prisma.socialPublicationAttempt.count(), 0); assert.equal(await fixture.database.prisma.socialPostComment.count(), 0);
  assert.equal(fixture.store.objects.size, bytes.size); for (const [key, value] of bytes) assert.deepEqual(fixture.store.objects.get(key), value);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: fixture.database.connectionString }, windowsHide: true });
  fixture.assertNoMarketingProviderCalls();
});
