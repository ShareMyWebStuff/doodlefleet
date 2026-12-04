import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createContentCalendarFixture } from "./helpers/content-calendar-fixtures";

test("PP051 additive migration preserves confirmed publications, approved media, commercial terms and workspace grants", { timeout: 300_000 }, async (t) => {
  const fixture = await createContentCalendarFixture({ migrateThrough: "20261204210000_versioned_brand_guides" });
  t.after(() => fixture.close());
  async function retained() { return {
    listings: await fixture.database.prisma.listing.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    publications: await fixture.database.prisma.etsyPublishJob.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    packs: await fixture.database.prisma.mediaPackVersion.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    approvals: await fixture.database.prisma.approvalRequest.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { id: "asc" } }),
    grants: await fixture.database.prisma.workspaceMembership.findMany({ where: { workspaceId: fixture.workspace.id }, orderBy: { userId: "asc" } }),
  }; }
  const before = await retained(), files = new Map([...fixture.store.objects].map(([key, bytes]) => [key, Buffer.from(bytes)]));
  assert.ok(before.publications.some((job) => job.status === "published" && job.verifiedAt));
  await fixture.database.migrate(); await fixture.database.migrate(); assert.deepEqual(await retained(), before);
  const subjectConstraint = await fixture.database.pool.query<{ definition: string }>("SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname='approval_requests_subject_check' AND conrelid='approval_requests'::regclass");
  assert.match(subjectConstraint.rows[0]?.definition ?? "", /campaign_entry/u, "The existing PP005 subject constraint must permit the new exact calendar review shape.");
  assert.equal(fixture.store.objects.size, files.size); for (const [key, bytes] of files) assert.deepEqual(fixture.store.objects.get(key), bytes);
  fixture.assertNoMarketingProviderCalls();
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: fixture.database.connectionString }, windowsHide: true });
});
