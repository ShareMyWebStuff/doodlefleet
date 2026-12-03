import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createArtworkService } from "../../lib/artwork/service";
import type { WorkspaceActor } from "../../lib/workspaces/access";
import type { TestDatabase } from "./database";
import { renderFixtureStorage } from "./render-storage";
import { readySupplierOrderCatalogue } from "./supplier-order-fixtures";

/** Real PP013 staging files plus one immutable completed private version. */
export async function governanceArtworkFixtures(database: TestDatabase, owner: WorkspaceActor, workspaceId: string, foreignOwner: WorkspaceActor, foreignWorkspaceId: string) {
  const store = renderFixtureStorage();
  let instant = new Date("2026-01-01T12:00:00.000Z");
  const now = () => new Date(instant);
  const setTime = (at: string) => { instant = new Date(at); };
  const artwork = createArtworkService({ database: database.prisma, storage: store.storage, now });
  const bytes = await sharp({ create: { width: 24, height: 30, channels: 4, background: { r: 180, g: 110, b: 75, alpha: 0.5 } } }).png().toBuffer();
  async function upload(actor: WorkspaceActor, wid: string, title: string) {
    const value = await artwork.beginUpload(actor, wid, { requestKey: randomUUID(), title, filename: title + ".png", contentType: "image/png", byteSize: bytes.length });
    const stagingKey = store.upload(value.upload.url, bytes);
    return { ...value, stagingKey };
  }
  const first = await upload(owner, workspaceId, "Expired interrupted first"), second = await upload(owner, workspaceId, "Expired interrupted second");
  const master = await upload(owner, workspaceId, "Private immutable T-Rex");
  const version = await artwork.completeUpload(owner, workspaceId, master.artworkId, { uploadId: master.uploadId });
  const foreign = await upload(foreignOwner, foreignWorkspaceId, "Other merchant private master");
  const foreignVersion = await artwork.completeUpload(foreignOwner, foreignWorkspaceId, foreign.artworkId, { uploadId: foreign.uploadId });
  setTime("2027-04-01T12:00:00.000Z");
  return { store, artwork, bytes, first, second, master, version, foreign, foreignVersion, now, setTime };
}

/** Actual buyer proof consent and a rejected local supplier request. These
 * adapters perform no real provider call, order placement or money movement. */
export async function governanceSensitiveFixtures(database: TestDatabase, owner: WorkspaceActor, workspaceId: string, shopId: string) {
  const store = renderFixtureStorage(), clock = new Date("2026-12-03T12:00:00.000Z");
  const fixture = await readySupplierOrderCatalogue({ database: database.prisma, actor: owner, workspaceId, store, now: () => new Date(clock) }, shopId);
  const review = await fixture.supplierOrders.review(owner, workspaceId, fixture.current.orderId);
  await fixture.supplierOrders.confirm(owner, workspaceId, fixture.current.orderId, { fingerprint: review.fingerprint, confirmed: true, requestKey: randomUUID() });
  fixture.transport.rejectNextCreate();
  await fixture.worker().runOnce();
  const failed = await fixture.supplierOrders.review(owner, workspaceId, fixture.current.orderId);
  if (!failed.intent || !["failed", "needs_reconciliation"].includes(failed.intent.status)) throw new Error("The local supplier fixture must retain its rejected attempt and unresolved remote outcome.");
  const attemptEvents = await database.prisma.supplierSubmissionEvent.findMany({ where: { workspaceId, intentId: failed.intent.id }, select: { event: true } });
  if (!attemptEvents.some((row) => row.event === "create_rejected")) {
    const outcome = await database.prisma.supplierSubmissionIntent.findUniqueOrThrow({ where: { id: failed.intent.id }, select: { status: true, errorKind: true, phase: true } });
    throw new Error("Expected a retained rejected-write event: " + JSON.stringify({ outcome, events: attemptEvents.map((row) => row.event), createCalls: fixture.transport.calls.filter((row) => row.method === "POST").length }));
  }
  const decision = await database.prisma.buyerProofDecision.findUniqueOrThrow({ where: { versionId: fixture.current.version.id } });
  return { fixture, failed, decision, store };
}
