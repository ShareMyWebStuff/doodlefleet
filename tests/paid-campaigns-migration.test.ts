import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { register } from "node:module";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createPaidCampaignFixture } from "./helpers/paid-campaign-fixtures";

register(new URL("./helpers/paid-campaign-runtime-loader.mjs", import.meta.url));
test("PP055 additive migration preserves service authority, approved paid creative, actual receipts and private media", { timeout: 360_000 }, async (t) => {
  const fixture = await createPaidCampaignFixture({ migrateThrough: "20261205010000_marketing_email" }); t.after(() => fixture.close());
  async function retained() { return {
    terms: await fixture.database.prisma.servicePlanVersion.findMany({ orderBy: [{ engagementId: "asc" }, { version: "asc" }] }),
    entries: await fixture.database.prisma.marketingEntry.findMany({ orderBy: { id: "asc" } }),
    revisions: await fixture.database.prisma.marketingEntryRevision.findMany({ orderBy: { id: "asc" } }),
    approvals: await fixture.database.prisma.approvalRequest.findMany({ orderBy: { id: "asc" } }),
    tasks: await fixture.database.prisma.workspaceTask.findMany({ orderBy: { id: "asc" } }),
    receipts: await fixture.database.prisma.etsyOrderReceipt.findMany({ orderBy: { id: "asc" } }),
    lines: await fixture.database.prisma.etsyOrderTransaction.findMany({ orderBy: { id: "asc" } }),
    transactions: await fixture.database.prisma.transactionEntry.findMany({ orderBy: { id: "asc" } }),
  }; }
  const before = await retained(), bytes = new Map([...fixture.store.objects].map(([key, value]) => [key, Buffer.from(value)])); assert.ok(before.revisions.some((revision) => revision.approvalRequestId && (revision.content as { kind?: string }).kind === "paid_advert")); assert.ok(before.transactions.length);
  await fixture.database.migrate(); await fixture.database.migrate(); assert.deepEqual(await retained(), before);
  assert.equal(await fixture.database.prisma.paidCampaign.count(), 0); assert.equal(await fixture.database.prisma.paidCampaignSpend.count(), 0); assert.equal(await fixture.database.prisma.paidCampaignBreach.count(), 0); assert.equal(fixture.store.objects.size, bytes.size); for (const [key, value] of bytes) assert.deepEqual(fixture.store.objects.get(key), value);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: fixture.database.connectionString }, windowsHide: true }); fixture.assertNoPaidExternalWrites();
});
