import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { register } from "node:module";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createServiceWorkloadFixture } from "./helpers/service-workload-fixtures";

register(new URL("./helpers/service-workload-runtime-loader.mjs", import.meta.url));
test("PP057 additive migration preserves accepted terms, issued invoices, actual retail records and existing grants", { timeout: 360_000 }, async t => {
  const fixture = await createServiceWorkloadFixture({ migrateThrough: "20261205020000_paid_campaigns" }); t.after(() => fixture.close());
  async function retained() { return {
    financials: await fixture.unchangedFinancials(),
    terms: await fixture.database.prisma.servicePlanVersion.findMany({ orderBy: [{ engagementId: "asc" }, { version: "asc" }] }),
    tasks: await fixture.database.prisma.workspaceTask.findMany({ orderBy: { id: "asc" } }),
    completions: await fixture.database.prisma.workspaceTaskCompletion.findMany({ orderBy: { id: "asc" } }),
    memberships: await fixture.database.prisma.workspaceMembership.findMany({ orderBy: [{ workspaceId: "asc" }, { userId: "asc" }] }),
    receipts: await fixture.database.prisma.etsyOrderReceipt.findMany({ orderBy: { id: "asc" } }),
    lines: await fixture.database.prisma.etsyOrderTransaction.findMany({ orderBy: { id: "asc" } }),
    work: await fixture.database.prisma.serviceDeliveredWork.findMany({ orderBy: { id: "asc" } }),
  }; }
  const before = await retained(), bytes = new Map([...fixture.store.objects].map(([key, value]) => [key, Buffer.from(value)])); assert.ok(before.terms.some(row => (row.terms as { feeAmount?: string }).feeAmount === "100.00")); assert.equal(before.financials.invoice.status, "issued"); assert.ok(before.receipts.length); assert.ok(before.memberships.length);
  await fixture.database.migrate(); await fixture.database.migrate(); assert.deepEqual(await retained(), before); assert.equal(fixture.store.objects.size, bytes.size); for (const [key, value] of bytes) assert.deepEqual(fixture.store.objects.get(key), value);
  assert.equal(await fixture.database.prisma.serviceEffort.count(), 0); assert.equal(await fixture.database.prisma.serviceProcedure.count(), 0); assert.equal(await fixture.database.prisma.serviceQualityReview.count(), 0); assert.equal(await fixture.database.prisma.workspaceCover.count(), 0);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: fixture.database.connectionString }, windowsHide: true }); assert.equal(fixture.providerCalls(), 0);
});
