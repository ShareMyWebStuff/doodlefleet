import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";
import sharp from "sharp";
import { createArtworkService } from "../../lib/artwork/service";
import { createCustomerCaseService } from "../../lib/customer-cases/service";
import { createSupplierConnectionService } from "../../lib/supplier-connections/service";
import { createPrintShrimpCrypto } from "../../lib/supplier-connections/crypto";
import { createPrintShrimpProvider } from "../../lib/supplier-connections/provider";
import { createSupplierOrderCredentialSession } from "../../lib/supplier-orders/session";
import { readySupplierOrderCatalogue } from "./supplier-order-fixtures";
import { renderFixtureStorage } from "./render-storage";
import { supplierOrderTransport } from "./supplier-order-transport";
import { listingEditorActors } from "./listing-editor-fixtures";
import type { TestDatabase } from "./database";

export const handoverFixtureClock = new Date("2026-12-03T12:00:00.000Z");
export const handoverFileChecksum = (value: Buffer) => createHash("sha256").update(value).digest("hex");

/** Independent ustar reader checks the exact package rather than trusting the
 * handover's own manifest construction. Paths and duplicate rows are checked. */
export function readHandoverArchive(bytes: Buffer) {
  const archive = gunzipSync(bytes), files = new Map<string, Buffer>();
  for (let offset = 0; offset + 512 <= archive.length;) {
    const header = archive.subarray(offset, offset + 512);
    if (header.every((value) => value === 0)) break;
    const path = header.subarray(0, 100).toString("utf8").replace(/\0.*$/u, ""), size = Number.parseInt(header.subarray(124, 136).toString("ascii").replace(/\0.*$/u, "").trim(), 8);
    assert.match(path, /^[A-Za-z0-9_/-]+\.(?:json|png|jpg)$/u); assert.ok(!files.has(path)); assert.ok(Number.isSafeInteger(size) && size >= 0);
    const retained = Number.parseInt(header.subarray(148, 156).toString("ascii").replace(/\0.*$/u, "").trim(), 8), check = Buffer.from(header); check.fill(32, 148, 156); assert.equal(check.reduce((sum, value) => sum + value, 0), retained);
    assert.ok(offset + 512 + size <= archive.length); files.set(path, Buffer.from(archive.subarray(offset + 512, offset + 512 + size))); offset += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

export async function handoverFixtures(database: TestDatabase, baseURL: string, secret = randomBytes(48).toString("hex")) {
  const actors = await listingEditorActors(database, baseURL, secret), { owner, stranger, workspace, foreignWorkspace, shopB, foreignShop } = actors, store = renderFixtureStorage();
  const now = () => new Date(handoverFixtureClock), fixture = await readySupplierOrderCatalogue({ database: database.prisma, actor: owner, workspaceId: workspace.id, store, now }, shopB.id);
  const artwork = createArtworkService({ database: database.prisma, storage: store.storage, now });
  const original = await database.prisma.artworkVersion.findFirstOrThrow({ where: { workspaceId: workspace.id, artworkId: fixture.print.source.artworkId }, orderBy: { number: "asc" } });
  const replacementBytes = await sharp({ create: { width: 24, height: 30, channels: 4, background: { r: 100, g: 180, b: 210, alpha: 0.6 } } }).png().toBuffer();
  const replacement = await artwork.beginUpload(owner, workspace.id, { artworkId: original.artworkId, requestKey: randomUUID(), filename: "Revised Kingfisher master.png", contentType: "image/png", byteSize: replacementBytes.length });
  store.upload(replacement.upload.url, replacementBytes); const revised = await artwork.completeUpload(owner, workspace.id, replacement.artworkId, { uploadId: replacement.uploadId });
  const foreignBytes = await sharp({ create: { width: 20, height: 20, channels: 4, background: "orange" } }).png().toBuffer(), foreign = await artwork.beginUpload(stranger, foreignWorkspace.id, { title: "Other merchant excluded artwork", requestKey: randomUUID(), filename: "Foreign private original.png", contentType: "image/png", byteSize: foreignBytes.length });
  store.upload(foreign.upload.url, foreignBytes); const foreignVersion = await artwork.completeUpload(stranger, foreignWorkspace.id, foreign.artworkId, { uploadId: foreign.uploadId });
  const cases = createCustomerCaseService({ database: database.prisma, now }), damaged = await cases.create(owner, workspace.id, { shopId: shopB.id, kind: "quality", title: "Damaged Kingfisher print", enquiry: "Fixture Buyer at 1 Example Street sent an internal damage report. Do not copy this buyer payload into the handover package.", orderId: fixture.current.orderId, lineId: fixture.current.lineId, assigneeId: owner.id, responseDeadline: "2026-12-04T12:00:00Z", nextAction: "Merchant owner will review the retained damage case after handover.", requestKey: randomUUID() });
  const foreignTransport = supplierOrderTransport({ now }), foreignCrypto = createPrintShrimpCrypto(randomBytes(32).toString("base64"));
  const foreignConnections = createSupplierConnectionService({ database: database.prisma, now, crypto: foreignCrypto, provider: createPrintShrimpProvider({ fetch: async (_url, init) => { assert.equal(new Headers(init?.headers).get("x-api-key"), "psk_live_" + "R".repeat(32)); return Response.json({ success: true, country: "United Kingdom", currency: "GBP", sizes: [] }); } }) });
  let connected = await foreignConnections.connect(stranger, foreignWorkspace.id, foreignShop.id, { accountReference: "Independent other merchant account", apiKey: "psk_live_" + "R".repeat(32), requestKey: randomUUID() }); assert.ok(connected.account);
  connected = await foreignConnections.saveShop(stranger, foreignWorkspace.id, foreignShop.id, { expectedVersion: 0, connectionId: connected.account.id, submissionOwner: "DoodleFleet", paymentOwner: "Merchant", paymentMode: "manual", fallbackOwnerId: stranger.id, submissionRoute: "peppypress", directForwarding: "inactive" }); assert.ok(connected.account);
  const foreignAccount = connected.account, foreignSession = createSupplierOrderCredentialSession({ database: database.prisma, provider: foreignTransport.provider, crypto: foreignCrypto, now });
  return { ...actors, now, store, fixture, artwork, original, revised, replacementBytes, foreign, foreignVersion, damaged, cases, foreignConnections, foreignAccount, foreignSession, foreignTransport };
}
