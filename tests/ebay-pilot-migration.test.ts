import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { register } from "node:module";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createEbayPilotFixture } from "./helpers/ebay-pilot-fixtures";
register(new URL("./helpers/ebay-pilot-runtime-loader.mjs", import.meta.url));
test("PP058 additive pilot records preserve actual catalogue, artwork, media, prices and supplier sample approval", { timeout: 360_000 }, async t => {
  const fixture = await createEbayPilotFixture({ migrateThrough: "20261205030000_service_workload" }); t.after(() => fixture.close());
  async function retained() { return {
    products: await fixture.database.prisma.product.findMany({ orderBy: { id: "asc" } }), variants: await fixture.database.prisma.productVariant.findMany({ orderBy: { id: "asc" } }), listings: await fixture.database.prisma.listing.findMany({ orderBy: { id: "asc" } }),
    prints: await fixture.database.prisma.printApproval.findMany({ orderBy: { id: "asc" } }), media: await fixture.database.prisma.mediaPackVersion.findMany({ orderBy: { id: "asc" } }), prices: await fixture.database.prisma.pricingVersion.findMany({ orderBy: { id: "asc" } }),
    options: await fixture.database.prisma.supplierOption.findMany({ orderBy: { id: "asc" } }), samples: await fixture.database.prisma.supplierSample.findMany({ orderBy: { id: "asc" } }), mappings: await fixture.database.prisma.supplierVariantMapping.findMany({ orderBy: { id: "asc" } }),
    approvals: await fixture.database.prisma.approvalRequest.findMany({ orderBy: { id: "asc" } }), tasks: await fixture.database.prisma.workspaceTask.findMany({ orderBy: { id: "asc" } }), memberships: await fixture.database.prisma.workspaceMembership.findMany({ orderBy: [{ workspaceId: "asc" }, { userId: "asc" }] }),
  }; }
  const before = await retained(), bytes = new Map([...fixture.store.objects].map(([key, value]) => [key, Buffer.from(value)])); assert.ok(before.prints.length); assert.ok(before.media.length); assert.ok(before.mappings.length); assert.ok(before.samples.length);
  await fixture.database.migrate(); await fixture.database.migrate(); assert.deepEqual(await retained(), before); for (const [key, value] of bytes) assert.deepEqual(fixture.store.objects.get(key), value); assert.equal(fixture.store.objects.size, bytes.size);
  assert.equal(await fixture.database.prisma.ebayPilot.count(), 0); assert.equal(await fixture.database.prisma.ebayPilotOrder.count(), 0); assert.equal(await fixture.database.prisma.ebayPilotLine.count(), 0); assert.equal(await fixture.database.prisma.etsyOrderReceipt.count(), 0);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: fixture.database.connectionString }, windowsHide: true }); assert.equal(fixture.providerCalls(), 0);
});
