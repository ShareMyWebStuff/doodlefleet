import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { resolvePersonalWorkspace } from "../../lib/data/workspaces";
import { createArtworkService } from "../../lib/artwork/service";
import { createRenderJobService } from "../../lib/render-jobs/service";
import { createRenderWorker } from "../../lib/render-jobs/worker";
import { renderArtworkPreview, PreviewRenderError } from "../../lib/render-jobs/renderer";
import { renderFixtureStorage } from "./render-storage";
import type { TestDatabase } from "./database";
import type { WorkspaceActor } from "../../lib/workspaces/access";

export async function serviceMeasurementsFixtures(database: TestDatabase, options: { clock?: () => Date } = {}) {
  const person = (name: string) => database.prisma.user.create({ data: { id: randomUUID(), name, email: `${randomUUID()}@example.test`, role: "seller", emailVerified: true, banned: false } });
  const owner = await person("Measurement seller"), operator = await person("Measurement operator"), reviewer = await person("Measurement reviewer"), stranger = await person("Another seller");
  const workspace = await resolvePersonalWorkspace(database.prisma, owner), foreignWorkspace = await resolvePersonalWorkspace(database.prisma, stranger);
  await database.prisma.workspaceMembership.createMany({ data: [{ workspaceId: workspace.id, userId: operator.id, role: "operator" }, { workspaceId: workspace.id, userId: reviewer.id, role: "reviewer" }] });
  let time = new Date("2026-12-04T12:00:00Z");
  const now = () => options.clock ? new Date(options.clock()) : new Date(time), advance = (milliseconds: number) => { time = new Date(time.getTime() + milliseconds); };
  const store = renderFixtureStorage(), artwork = createArtworkService({ database: database.prisma, storage: store.storage, now }), renders = createRenderJobService({ database: database.prisma, storage: store.storage, now });
  const bytes = await sharp({ create: { width: 72, height: 90, channels: 4, background: { r: 60, g: 120, b: 80, alpha: 0.4 } } }).png().toBuffer();
  const upload = await artwork.beginUpload(owner, workspace.id, { requestKey: randomUUID(), title: "PRIVATE-BUYER-NAME source", filename: "PRIVATE-BUYER-NAME.png", contentType: "image/png", byteSize: bytes.length });
  store.upload(upload.upload.url, bytes); const version = await artwork.completeUpload(owner, workspace.id, upload.artworkId, { uploadId: upload.uploadId });
  const queue = (maxEdge: 512 | 1024 | 1600) => renders.queue(operator, workspace.id, { requestKey: randomUUID(), versionIds: [version.id], settings: { maxEdge } });
  function worker(options: { renderMs?: number; fail?: boolean; maxAttempts?: number; leaseMs?: number; retryDelayMs?: number } = {}) {
    return createRenderWorker({ database: database.prisma, storage: store.storage, now, maxAttempts: options.maxAttempts ?? 1, leaseMs: options.leaseMs ?? 60_000, retryDelayMs: options.retryDelayMs ?? 0,
      render: async (input, settings) => { advance(options.renderMs ?? 2000); if (options.fail) throw new PreviewRenderError(); return renderArtworkPreview(input, settings); } });
  }
  return { owner, operator, reviewer, stranger, workspace, foreignWorkspace, now, advance, store, version, artwork, bytes, artworkId: upload.artworkId, renders, queue, worker };
}

/** Four real PP014 jobs for normal-route refresh/assistive-technology checks.
 * The running claim is intentionally left pending; no browser owns execution. */
export async function readyJobStatesFixture(database: TestDatabase, actor: WorkspaceActor, workspaceId: string, store: ReturnType<typeof renderFixtureStorage>, now: () => Date = () => new Date()) {
  const artwork = createArtworkService({ database: database.prisma, storage: store.storage, now }), renders = createRenderJobService({ database: database.prisma, storage: store.storage, now });
  const worker = createRenderWorker({ database: database.prisma, storage: store.storage, now, maxAttempts: 1, leaseMs: 900_000 });
  const result: { jobId: string; renderId: string; status: "queued" | "running" | "completed" | "failed" }[] = [];
  for (const [index, status] of (["completed", "failed", "running", "queued"] as const).entries()) {
    const bytes = await sharp({ create: { width: 72, height: 90, channels: 4, background: { r: 40 + index * 30, g: 100, b: 60, alpha: 0.5 } } }).png().toBuffer();
    const upload = await artwork.beginUpload(actor, workspaceId, { requestKey: randomUUID(), title: `Service state fixture ${status}`, filename: `state-${status}.png`, contentType: "image/png", byteSize: bytes.length });
    store.upload(upload.upload.url, bytes); const version = await artwork.completeUpload(actor, workspaceId, upload.artworkId, { uploadId: upload.uploadId });
    const job = await renders.queue(actor, workspaceId, { requestKey: randomUUID(), versionIds: [version.id], settings: { maxEdge: 512 } });
    if (status !== "queued") {
      const claim = await worker.claim(); if (claim?.id !== job.items[0].id) throw new Error("Use an isolated job-state fixture without other pending work.");
      if (status === "completed") await worker.process(claim);
      if (status === "failed") { const source = await database.prisma.artworkVersion.findUniqueOrThrow({ where: { id: version.id } }); store.failReads.add(source.objectKey); await worker.process(claim); store.failReads.delete(source.objectKey); }
    }
    result.push({ jobId: job.job.id, renderId: job.items[0].id, status });
  }
  return { records: result, renders };
}
