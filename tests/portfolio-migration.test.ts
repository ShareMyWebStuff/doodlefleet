import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createPortfolioFixture } from "./helpers/portfolio-fixtures";

test("PP061 additive migration preserves private masters, reviewed rights, scene approvals, ownership and older enquiries", { timeout: 240_000 }, async (t) => {
  const fixture = await createPortfolioFixture(undefined, { migrateThrough: "20261204190000_monthly_performance_reviews" }); t.after(() => fixture.close());
  await fixture.database.prisma.shopEnquiry.create({ data: { name: "Historical fixture merchant", email: "historical-portfolio@example.test", stage: "existing", message: "This earlier enquiry must remain readable after the portfolio migration." } });
  async function retained() { return { versions: await fixture.database.prisma.artworkVersion.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }), rights: await fixture.database.prisma.artworkRightsRevision.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }), scenes: await fixture.database.prisma.sceneRevision.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }), decisions: await fixture.database.prisma.sceneDecision.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }), enquiries: await fixture.database.prisma.shopEnquiry.findMany({ orderBy: { id: "asc" } }) }; }
  const before = await retained(), files = new Map([...fixture.store.objects].map(([key, bytes]) => [key, Buffer.from(bytes)]));
  await fixture.database.migrate(); await fixture.database.migrate(); assert.deepEqual(await retained(), before); assert.equal(await fixture.database.prisma.portfolioExample.count(), 0);
  assert.equal(fixture.store.objects.size, files.size); for (const [key, bytes] of files) assert.deepEqual(fixture.store.objects.get(key), bytes);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: fixture.database.connectionString }, windowsHide: true });
});
