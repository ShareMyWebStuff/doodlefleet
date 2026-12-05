import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createSupplierFallbackFixtureBase } from "./helpers/supplier-fallback-base";

test("PP060 additive fallback records preserve paid physical lines, signed samples, files and an unsent original supplier intent", { timeout: 360_000 }, async t => {
  const fixture = await createSupplierFallbackFixtureBase({ migrateThrough: "20261205050000_owned_storefront_pilot" }); t.after(() => fixture.close());
  const review = await fixture.supplierOrders.review(fixture.owner, fixture.workspaceId, fixture.current.orderId); assert.equal(review.eligible, true); await fixture.supplierOrders.confirm(fixture.owner, fixture.workspaceId, fixture.current.orderId, { fingerprint: review.fingerprint, confirmed: true, requestKey: randomUUID() });
  async function retained() { return { variants: await fixture.database.prisma.productVariant.findMany({ orderBy: { id: "asc" } }), prints: await fixture.database.prisma.printApproval.findMany({ orderBy: { id: "asc" } }), prices: await fixture.database.prisma.pricingVersion.findMany({ orderBy: { id: "asc" } }), options: await fixture.database.prisma.supplierOption.findMany({ orderBy: { id: "asc" } }), samples: await fixture.database.prisma.supplierSample.findMany({ orderBy: { id: "asc" } }), mappings: await fixture.database.prisma.supplierVariantMapping.findMany({ orderBy: { id: "asc" } }), receipts: await fixture.database.prisma.etsyOrderReceipt.findMany({ orderBy: { id: "asc" } }), lines: await fixture.database.prisma.etsyOrderTransaction.findMany({ orderBy: { id: "asc" } }), intents: await fixture.database.prisma.supplierSubmissionIntent.findMany({ orderBy: { id: "asc" } }), approvals: await fixture.database.prisma.approvalRequest.findMany({ orderBy: { id: "asc" } }), tasks: await fixture.database.prisma.workspaceTask.findMany({ orderBy: { id: "asc" } }) }; }
  const before = await retained(), bytes = new Map([...fixture.store.objects].map(([key, value]) => [key, Buffer.from(value)])); assert.equal(before.receipts.length, 1); assert.equal(before.lines.length, 2); assert.equal(before.intents.length, 1); assert.equal(before.intents[0].sendStartedAt, null);
  await fixture.database.migrate(); await fixture.database.migrate(); assert.deepEqual(await retained(), before); for (const [key, value] of bytes) assert.deepEqual(fixture.store.objects.get(key), value); assert.equal(fixture.store.objects.size, bytes.size);
  assert.equal(await fixture.database.prisma.supplierFallbackAssessment.count(), 0); assert.equal(await fixture.database.prisma.supplierFallbackRoute.count(), 0); assert.equal(fixture.primaryCreateCount(), 0); assert.equal(fixture.providerCalls(), 0);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: fixture.database.connectionString }, windowsHide: true });
});
