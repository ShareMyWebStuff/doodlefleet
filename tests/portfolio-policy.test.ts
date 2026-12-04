import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { assessPortfolioEvidence, type PortfolioPilotFacts } from "../lib/portfolio/evidence";
import { preparePortfolioDisplay, readPortfolioDisplay, renderPortfolioDisplay } from "../lib/portfolio/assets";
import type { ArtworkStorage } from "../lib/artwork/storage";
import type { PortfolioSourceRef } from "../lib/portfolio/policy";

const facts: PortfolioPilotFacts = { runId: "trusted-run", pilotId: "trusted-pilot", shopId: "etsy-shop", channel: "etsy", mode: "live", completionId: "trusted-completion", completionFingerprint: "a".repeat(64), completionValid: true, signoffId: "merchant-signoff", signoffFingerprint: "b".repeat(64), signoffValid: true, criticalBlockers: 0, serviceChecks: { plan: false, design: true, shops: true, listings: true, promotion: false, operations: true }, sourceFingerprint: "c".repeat(64) };
const input = { service: "listings" as const, channel: "etsy" as const, claim: "live" as const, pilotRunId: facts.runId };
test("PP061 a trusted confirmed live Etsy pilot supports only the evidenced service and channel", () => {
  const value = assessPortfolioEvidence(input, facts); assert.deepEqual(value.blockers, []); assert.match(value.availabilityCopy, /confirmed live pilot/u); assert.match(value.availabilityCopy, /Etsy/u); assert.equal(value.availabilityCopy.includes("trusted-run"), false);
  for (const channel of ["ebay", "shopify"] as const) assert.ok(assessPortfolioEvidence({ ...input, channel }, facts).blockers.length);
  for (const service of ["plan", "promotion"] as const) assert.ok(assessPortfolioEvidence({ ...input, service }, facts).blockers.length);
  const design = assessPortfolioEvidence({ ...input, service: "design" }, facts); assert.deepEqual(design.blockers, []); assert.match(design.availabilityCopy, /production-file preparation/u); assert.match(design.availabilityCopy, /does not claim artwork authorship/u);
});
test("PP061 labels, fixture origins, missing exact sign-off and critical defects cannot create live availability", () => {
  for (const changed of [{ ...facts, mode: "rehearsal" as const }, { ...facts, completionValid: false }, { ...facts, signoffValid: false }, { ...facts, serviceChecks: { ...facts.serviceChecks, listings: false } }, { ...facts, criticalBlockers: 1 }]) assert.ok(assessPortfolioEvidence(input, changed).blockers.length);
  assert.ok(assessPortfolioEvidence({ ...input, pilotRunId: "other-run" }, facts).blockers.length); assert.ok(assessPortfolioEvidence(input).blockers.length);
});
test("PP061 a separately reviewed other-channel rehearsal remains explicitly non-live", () => {
  const value = assessPortfolioEvidence({ service: "listings", channel: "shopify", claim: "rehearsal", reference: "Internal Shopify layout rehearsal, reviewed by the merchant" }); assert.deepEqual(value.blockers, []); assert.match(value.availabilityCopy, /does not establish live service availability on Shopify/u); assert.equal(value.availabilityCopy.includes("Internal"), false);
  assert.ok(assessPortfolioEvidence({ service: "listings", channel: "shopify", claim: "rehearsal", pilotRunId: facts.runId }, { ...facts, mode: "rehearsal" }).blockers.length);
  assert.ok(assessPortfolioEvidence({ service: "listings", channel: "ebay", claim: "rehearsal" }).blockers.length);
  assert.deepEqual(assessPortfolioEvidence({ service: "promotion", channel: "ebay", claim: "example" }).blockers, []);
});
test("PP061 display files are bounded re-encoded images without private EXIF or original high-resolution bytes", async () => {
  const master = await sharp({ create: { width: 3200, height: 2400, channels: 3, background: "#2b7a93" } }).jpeg().withMetadata({ exif: { IFD0: { Artist: "PRIVATE RIGHTS HOLDER", ImageDescription: "PRIVATE BUYER REFERENCE" } } }).toBuffer();
  const original = createHash("sha256").update(master).digest("hex"), result = await renderPortfolioDisplay(master), metadata = await sharp(result.bytes).metadata();
  assert.equal(result.width, 1600); assert.equal(result.height, 1200); assert.equal(result.contentType, "image/png"); assert.equal(metadata.exif, undefined); assert.equal(metadata.icc, undefined); assert.equal(metadata.iptc, undefined); assert.equal(metadata.xmp, undefined); assert.notEqual(result.sha256, original); assert.equal(createHash("sha256").update(master).digest("hex"), original);
  const transparent = await sharp({ create: { width: 40, height: 60, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer(); const png = await renderPortfolioDisplay(transparent); assert.equal((await sharp(png.bytes).metadata()).hasAlpha, true);
  await assert.rejects(renderPortfolioDisplay(Buffer.from("not an image")), (error: unknown) => error instanceof Error && "status" in error && error.status === 400);
});
test("PP061 display write retries recover the same immutable derivative and never serve a master key", async () => {
  const workspaceId = randomUUID(), versionId = randomUUID(), bytes = await sharp({ create: { width: 60, height: 80, channels: 4, background: "#00ffaa" } }).png().toBuffer(), hash = createHash("sha256").update(bytes).digest("hex");
  const objects = new Map([["artwork-versions/master", bytes]]); let writes = 0;
  const storage: ArtworkStorage = { signUpload: async () => { throw new Error(); }, read: async (key) => { const value = objects.get(key); if (!value) throw new Error(); return Buffer.from(value); }, writeImmutable: async ({ key, bytes }) => { if (objects.has(key)) throw new Error("Conflict"); objects.set(key, Buffer.from(bytes)); writes++; throw new Error("Response lost after storage accepted bytes"); }, remove: async () => { throw new Error(); } };
  const source: PortfolioSourceRef = { kind: "artwork", id: randomUUID(), workspaceId, title: "Private source", href: "/private", fingerprint: hash, file: { objectKey: "artwork-versions/master", sha256: hash, contentType: "image/png", byteSize: bytes.length, width: 60, height: 80 }, artworks: [], components: [] };
  const first = await preparePortfolioDisplay(storage, source, { workspaceId, versionId }), second = await preparePortfolioDisplay(storage, source, { workspaceId, versionId }); assert.deepEqual(first, second); assert.equal(writes, 1); assert.ok(first.key.startsWith(`portfolio-displays/${workspaceId}/${versionId}/`)); assert.deepEqual(await readPortfolioDisplay(storage, first), objects.get(first.key));
  await assert.rejects(readPortfolioDisplay(storage, { ...first, key: "artwork-versions/master" }));
  objects.set(first.key, Buffer.from("corrupted")); await assert.rejects(readPortfolioDisplay(storage, first)); assert.equal(createHash("sha256").update(objects.get("artwork-versions/master")!).digest("hex"), hash);
});
