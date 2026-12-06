import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import sharp from "sharp";
import { getDatabase } from "../../lib/db";
import { createArtworkService } from "../../lib/artwork/service";
import { createTestDatabase } from "./database";
import { supplierConnectionActors } from "./supplier-connection-fixtures";
import { renderFixtureStorage } from "./render-storage";
import { readyListingPublicationDraft } from "./listing-publication-fixtures";

export const BRAND_GUIDE_FIXTURE_ORIGIN = "https://doodlefleet.example.test";
export const brandGuideChecksum = (bytes: Buffer | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Genuine verified identities, invitation grants and versioned private PNGs.
 * The database is always disposable and every email/provider remains local. */
export async function createBrandGuideFixture(options: { migrateThrough?: string; baseURL?: string } = {}) {
  const database = await createTestDatabase(options), baseURL = options.baseURL ?? BRAND_GUIDE_FIXTURE_ORIGIN;
  const secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  let closed = false, networkRequests = 0, clock = new Date("2026-12-04T12:00:00.000Z");
  const now = () => new Date(clock);
  async function close() {
    if (closed) return; closed = true; globalThis.fetch = originalFetch;
    await getDatabase().$disconnect(); await database.close();
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
  try {
    const people = await supplierConnectionActors(database, baseURL, secret), store = renderFixtureStorage();
    await database.prisma.workspace.update({ where: { id: people.workspace.id }, data: { name: "CosyHousePrints" } });
    globalThis.fetch = async () => { networkRequests++; throw new Error("Brand-guide fixtures cannot contact external providers."); };
    const artwork = createArtworkService({ database: database.prisma, storage: store.storage, now });
    async function logo(colour: string, artworkId?: string, shopOnly = false) {
      const bytes = await sharp({ create: { width: 160, height: 96, channels: 4, background: colour } }).png().toBuffer();
      const upload = await artwork.beginUpload(people.owner, people.workspace.id, { requestKey: randomUUID(), ...(artworkId ? { artworkId } : { title: shopOnly ? "Shop-only logo" : "CosyHousePrints logo" }), filename: "cosyhouse-logo.png", contentType: "image/png", byteSize: bytes.length });
      store.upload(upload.upload.url, bytes);
      const version = await artwork.completeUpload(people.owner, people.workspace.id, upload.artworkId, { uploadId: upload.uploadId });
      const rights = await artwork.saveRights(people.owner, people.workspace.id, upload.artworkId, version.id, { revision: 0, review: true, rights: {
        holder: "CosyHousePrints fixture merchant", basis: "Merchant-owned original logo; fixture only",
        permittedUses: shopOnly ? "Shop pages only. Campaign use is not permitted." : "Artwork, shop pages, listing copy and campaign use.",
        exclusivity: "Exclusive merchant ownership", merchantInvolvement: "Merchant designed the original logo",
        aiDisclosure: "No AI content in this local colour fixture", productionDisclosure: "Local fixture image, no external production",
        reference: shopOnly ? "PP062-SHOP-ONLY-RIGHTS" : "PP062-MERCHANT-OWNED-LOGO", referenceUrl: "https://example.test/rights/logo", briefId: null,
      } });
      assert.equal(rights.status, "reviewed");
      return { artworkId: upload.artworkId, version, rights, bytes, sha256: brandGuideChecksum(bytes) };
    }
    const firstLogo = await logo("#377C78"), secondLogo = await logo("#D99C75", firstLogo.artworkId), restrictedLogo = await logo("#556B7D", undefined, true);
    const context = { database: database.prisma, store, actor: people.owner, workspaceId: people.workspace.id, now };
    let listingRecords: ReturnType<typeof readyListingPublicationDraft> | undefined;
    return { ...people, workspace: { ...people.workspace, name: "CosyHousePrints" }, database, store, artwork, baseURL, secret, now, context, firstLogo, secondLogo, restrictedLogo,
      listings() { return listingRecords ??= readyListingPublicationDraft(context, people.shopA.id); },
      tick(milliseconds = 1001) { clock = new Date(clock.getTime() + milliseconds); }, close, networkRequests: () => networkRequests };
  } catch (error) { await close(); throw error; }
}
export type BrandGuideFixture = Awaited<ReturnType<typeof createBrandGuideFixture>>;
