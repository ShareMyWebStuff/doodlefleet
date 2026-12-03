import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Actual local worker timing, not a controlled-clock duration fixture. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((value) => value !== "--smoke")) { console.error("Usage: npm run demo:service-measurements -- [--smoke]"); process.exitCode = 1; return; }
  let database; const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error("Live providers are disabled for the local service measurement baseline."); };
    const [{ createTestDatabase }, { serviceMeasurementsFixtures }, { createServiceMeasurementsService }] = await Promise.all([import("../tests/helpers/database.ts"), import("../tests/helpers/service-measurements-fixtures.ts"), import("../lib/service-measurements/service.ts")]);
    database = await createTestDatabase();
    const fixture = await serviceMeasurementsFixtures(database, { clock: () => new Date() }), versions = [fixture.version.id];
    for (let index = 1; index < 10; index++) {
      const upload = await fixture.artwork.beginUpload(fixture.owner, fixture.workspace.id, { requestKey: randomUUID(), artworkId: fixture.artworkId, filename: `private-master-${index}.png`, contentType: "image/png", byteSize: fixture.bytes.length });
      fixture.store.upload(upload.upload.url, fixture.bytes);
      versions.push((await fixture.artwork.completeUpload(fixture.owner, fixture.workspace.id, fixture.artworkId, { uploadId: upload.uploadId })).id);
    }
    await fixture.renders.queue(fixture.operator, fixture.workspace.id, { requestKey: randomUUID(), versionIds: versions, settings: { maxEdge: 512 } });
    let completed = 0;
    for (let index = 0; index < versions.length; index++) completed += (await fixture.worker().runOnce()).completed;
    assert.equal(completed, 10);
    const failed = await fixture.queue(1024), retained = await database.prisma.artworkVersion.findUniqueOrThrow({ where: { id: fixture.version.id } });
    fixture.store.failReads.add(retained.objectKey); assert.equal((await fixture.worker().runOnce()).failed, 1);
    const measured = await createServiceMeasurementsService({ database: database.prisma }).get(fixture.owner, fixture.workspace.id, { hours: 1 });
    assert.equal(measured.render.attempts.completed, 10); assert.equal(measured.render.attempts.failed, 1); assert.equal(measured.unassignedFailures.oldest.subjectId, failed.items[0].id);
    const report = { mode: "local fixture baseline", observedAt: measured.observedAt, window: measured.window, environment: { node: process.version, platform: process.platform, architecture: process.arch, storage: "private in-memory fixture adapter", masterPixels: { width: 72, height: 90 }, renderer: "actual Sharp preview", concurrency: 1, successfulRenders: 10, injectedStorageFailures: 1, externalRequests: 0 }, render: measured.render, sync: measured.sync, unassignedFailures: measured.unassignedFailures, limitations: measured.limitations };
    const serialized = JSON.stringify(report, null, 2); assert.ok(!serialized.includes("PRIVATE-BUYER-NAME")); assert.ok(!serialized.includes("X-Amz-Signature"));
    console.log(serialized);
  } catch { console.error("The isolated service measurement baseline failed. Run the focused tests for diagnostics; private records and provider payloads are not printed."); process.exitCode = 1; }
  finally { globalThis.fetch = previousFetch; await database?.close(); console.log("Disposable service measurement data removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Local measurement cleanup could not finish; inspect fixture database processes."); process.exitCode = 1; });
