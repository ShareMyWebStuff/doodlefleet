import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createShopRepository } from "../lib/workspaces/shops";
import { createLaunchChecklistService } from "../lib/launch-checklists/service";
import { createTestDatabase } from "./helpers/database";
import { readyLaunchChecklistCatalogue } from "./helpers/launch-checklist-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";

test("PP045 migration preserves existing workspace/shop records, replays and matches the Prisma schema", { timeout: 120_000 }, async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261204100000_service_measurements" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: randomUUID(), name: "Pilot migration owner", email: `pilot-migration-${randomUUID()}@example.test`, emailVerified: true, role: "seller", banned: false } }), workspace = await resolvePersonalWorkspace(database.prisma, actor);
  const shop = await createShopRepository(database.prisma).create(actor, workspace.id, { name: "CosyHousePrints before PP045" });
  const before = { workspace: await database.prisma.workspace.findUnique({ where: { id: workspace.id } }), shop: await database.prisma.shop.findUnique({ where: { id: shop.id } }) };
  await database.migrate(); await database.migrate();
  assert.deepEqual(await database.prisma.workspace.findUnique({ where: { id: workspace.id } }), before.workspace);
  assert.deepEqual(await database.prisma.shop.findUnique({ where: { id: shop.id } }), before.shop);
  const retained = await readyLaunchChecklistCatalogue({ database: database.prisma, actor, workspaceId: workspace.id, store: renderFixtureStorage(), now: () => new Date("2026-12-03T06:00:00Z") }, shop.id);
  const { pilot } = await createLaunchChecklistService({ database: database.prisma }).create(actor, workspace.id, { shopId: shop.id, publicationJobIds: [retained.published.job.id], requestKey: randomUUID() });
  const run = await database.prisma.pilotRun.create({ data: { workspaceId: workspace.id, pilotId: pilot.id, number: 1, mode: "rehearsal", actorId: actor.id, actorName: actor.name, fingerprint: "b".repeat(64), requestKey: randomUUID() } });
  await assert.rejects(database.prisma.pilotRun.update({ where: { id: run.id }, data: { mode: "live" } }));
  await assert.rejects(database.prisma.pilotRun.delete({ where: { id: run.id } }));
  await assert.rejects(database.prisma.pilotRun.create({ data: { workspaceId: randomUUID(), pilotId: pilot.id, number: 2, mode: "live", actorId: actor.id, actorName: actor.name, fingerprint: "c".repeat(64), requestKey: randomUUID() } }), "Composite scope FK prevents attaching the pilot to a foreign workspace.");
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});
