import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createBrandGuideFixture } from "./helpers/brand-guide-fixtures";

test("PP062 additive migration preserves earlier artwork versions, rights, workspace grants and brand briefs", { timeout: 240_000 }, async (t) => {
  const fixture = await createBrandGuideFixture({ migrateThrough: "20261204200000_reviewable_portfolio" }); t.after(() => fixture.close());
  await fixture.database.prisma.brandBrief.create({ data: { workspaceId: fixture.workspace.id, title: "Earlier CosyHousePrints brand brief", content: { proposedName: "CosyHousePrints", voice: "Warm and reassuring", palette: "Sage and cream" } } });
  async function retained() { return {
    versions: await fixture.database.prisma.artworkVersion.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    rights: await fixture.database.prisma.artworkRightsRevision.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    grants: await fixture.database.prisma.workspaceMembership.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { userId: "asc" } }),
    briefs: await fixture.database.prisma.brandBrief.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
  }; }
  const before = await retained(), files = new Map([...fixture.store.objects].map(([key, bytes]) => [key, Buffer.from(bytes)]));
  await fixture.database.migrate(); await fixture.database.migrate(); assert.deepEqual(await retained(), before);
  assert.equal(fixture.store.objects.size, files.size); for (const [key, bytes] of files) assert.deepEqual(fixture.store.objects.get(key), bytes);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: fixture.database.connectionString }, windowsHide: true });
});
