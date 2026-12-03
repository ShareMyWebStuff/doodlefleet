import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { register } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { createServiceInvoiceService } from "../lib/service-invoices/service";
import { createServiceInvoiceFixtureBase } from "./helpers/service-invoice-fixtures";

register(new URL("./helpers/next-server-loader.mjs", import.meta.url));

test("PP040 migration preserves genuine accepted agreements and completed work, replays and retains immutable issued evidence", { timeout: 150_000 }, async (t) => {
  const fixture = await createServiceInvoiceFixtureBase(undefined, { migrateThrough: "20261204110000_pilot_journeys" }); t.after(fixture.close);
  const { database, main, coordinator, now } = fixture;
  const tables = (await database.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name<>'_prisma_migrations' ORDER BY table_name")).rows.map((row) => String(row.table_name));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) data FROM "${table}" record`)).rows.map((row) => row.data).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records();
  await database.migrate(); assert.deepEqual(await records(), before);
  await database.migrate(); assert.deepEqual(await records(), before);
  const service = createServiceInvoiceService({ database: database.prisma, now });
  const work = await service.recordWork(coordinator, main.id, { kind: "service", title: "Completed December package delivery", reference: "MIGRATION-PACKAGE-WORK", completedDate: "2026-12-03", quantity: 1, requestKey: randomUUID() });
  const delivered = work.work.find((entry) => entry.reference === "MIGRATION-PACKAGE-WORK")!;
  let invoice = await service.create(coordinator, main.id, { source: "peppypress", reference: "PP040-MIGRATION-001", issueDate: "2026-12-03", periodStart: "2026-12-01", periodEnd: "2026-12-03", currency: "GBP", requestKey: randomUUID() });
  invoice = await service.save(coordinator, main.id, invoice.invoice.id, { expectedRevision: invoice.invoice.revision, lines: [{ workId: delivered.id, kind: "recurring_fee", quantity: 1, unitRateMinor: 6000 }], requestKey: randomUUID() });
  invoice = await service.issue(coordinator, main.id, invoice.invoice.id, { fingerprint: invoice.fingerprint, confirmed: true, requestKey: randomUUID() });
  assert.equal(invoice.balance.totalMinor, 6000);
  await assert.rejects(database.prisma.serviceInvoice.update({ where: { id: invoice.invoice.id }, data: { totalMinor: 1 } }));
  await assert.rejects(database.prisma.serviceDeliveredWork.update({ where: { id: delivered.id }, data: { quantity: 2 } }));
  const source = await service.recordWork(coordinator, main.id, { kind: "revision", title: "Completed revision source", reference: "MIGRATION-REVISION", completedDate: "2026-12-03", listingId: fixture.listing.id, taskId: fixture.revisions[0].id, quantity: 1, requestKey: randomUUID() });
  const linked = await database.prisma.serviceDeliveredWork.findUniqueOrThrow({ where: { id: source.work.find((entry) => entry.reference === "MIGRATION-REVISION")!.id } });
  await assert.rejects(database.prisma.serviceDeliveredWork.create({ data: { ...linked, id: randomUUID(), reference: "ANOTHER-REFERENCE", referenceKey: "ANOTHER-REFERENCE", requestKey: randomUUID() } }), "One completed task cannot be billed as two delivered work records.");
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
