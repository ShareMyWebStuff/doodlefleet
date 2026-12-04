import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createPerformanceReviewFixture } from "./helpers/performance-review-fixtures";

test("PP056 additive migration retains actual agreements, approved estimates, receipts, financial entries and private bytes", { timeout: 240_000 }, async (t) => {
  const fixture = await createPerformanceReviewFixture(undefined, { migrateThrough: "20261204180000_catalogue_impact" }); t.after(() => fixture.close());
  const database = fixture.database;
  await fixture.transactions.order(fixture.merchant, fixture.workspaceId, fixture.first.order.id);
  async function retained() {
    return {
      agreements: await database.prisma.servicePlanVersion.findMany({ where: { engagementId: fixture.main.id }, orderBy: { version: "asc" } }),
      pricing: await database.prisma.pricingVersion.findMany({ where: { workspaceId: fixture.workspaceId }, orderBy: { id: "asc" } }),
      orders: await database.prisma.order.findMany({ where: { workspaceId: fixture.workspaceId }, orderBy: { id: "asc" } }),
      receipts: await database.prisma.etsyOrderReceipt.findMany({ where: { workspaceId: fixture.workspaceId }, orderBy: { id: "asc" } }),
      entries: await database.prisma.transactionEntry.findMany({ where: { workspaceId: fixture.workspaceId }, orderBy: { id: "asc" } }),
    };
  }
  const before = await retained(), files = new Map([...fixture.store.objects].map(([key, bytes]) => [key, Buffer.from(bytes)]));
  await database.migrate(); await database.migrate(); assert.deepEqual(await retained(), before);
  assert.equal(await database.prisma.performanceReview.count(), 0); assert.equal(await database.prisma.performanceReviewVersion.count(), 0);
  assert.equal(fixture.store.objects.size, files.size); for (const [key, bytes] of files) assert.deepEqual(fixture.store.objects.get(key), bytes);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
