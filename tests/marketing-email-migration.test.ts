import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { register } from "node:module";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createMarketingEmailFixture } from "./helpers/marketing-email-fixtures";

register(new URL("./helpers/marketing-email-runtime-loader.mjs", import.meta.url));
test("PP054 additive migration preserves agreements, work, receipts and private proofs without enrolling buyers", { timeout: 360_000 }, async (t) => {
  const fixture = await createMarketingEmailFixture({ migrateThrough: "20261205000000_product_feeds" }); t.after(() => fixture.close());
  async function retained() { return {
    plans: await fixture.database.prisma.servicePlanVersion.findMany({ orderBy: [{ engagementId: "asc" }, { version: "asc" }] }),
    orders: await fixture.database.prisma.order.findMany({ orderBy: { id: "asc" } }),
    lines: await fixture.database.prisma.etsyOrderTransaction.findMany({ orderBy: { id: "asc" } }),
    proofs: await fixture.database.prisma.buyerProofVersion.findMany({ orderBy: { id: "asc" } }),
    links: await fixture.database.prisma.buyerProofLink.findMany({ orderBy: { id: "asc" } }),
    tasks: await fixture.database.prisma.workspaceTask.findMany({ orderBy: { id: "asc" } }),
    campaigns: await fixture.database.prisma.marketingCampaign.findMany({ orderBy: { id: "asc" } }),
  }; }
  const before = await retained(), bytes = new Map([...fixture.store.objects].map(([key, value]) => [key, Buffer.from(value)])); assert.ok(before.plans.some((plan) => plan.status === "accepted")); assert.ok(before.proofs.length); assert.ok(before.orders.length);
  await fixture.database.migrate(); await fixture.database.migrate(); assert.deepEqual(await retained(), before);
  assert.equal(await fixture.database.prisma.marketingEmailContact.count(), 0); assert.equal(await fixture.database.prisma.marketingEmailPermission.count(), 0); assert.equal(await fixture.database.prisma.marketingEmailDelivery.count(), 0);
  assert.equal(fixture.store.objects.size, bytes.size); for (const [key, value] of bytes) assert.deepEqual(fixture.store.objects.get(key), value);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: fixture.database.connectionString }, windowsHide: true });
  assert.equal((await fixture.purchased.proofService.publicGet(fixture.sharedProof.token, fixture.purchased.lineId, fixture.proofVersion.id)).status, "awaiting_buyer"); fixture.assertNoEmailExternalRequests();
});
