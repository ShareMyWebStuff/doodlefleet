import { randomBytes, randomUUID } from "node:crypto";
import { getDatabase } from "../../lib/db";
import { createListingLibraryService } from "../../lib/listings/service";
import { createDraftRepository } from "../../lib/workspaces/drafts";
import { listingEditorActors } from "./listing-editor-fixtures";
import { renderFixtureStorage } from "./render-storage";
import { createTestDatabase } from "./database";
import { listingProfileSaveFields } from "./listing-profile-fixtures";
import { setFixtureListingLibraryService } from "./listing-editor-runtime";

export const BULK_LISTING_FIXTURE_ORIGIN = "https://doodlefleet.example.test";
/** Genuine verified sessions and PP003 grants in a cluster created by this
 * helper. It never reads the working application's DATABASE_URL. */
export async function bulkListingFixtureBase(baseURL = BULK_LISTING_FIXTURE_ORIGIN) {
  const database = await createTestDatabase(), previous = Object.fromEntries(["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"].map((key) => [key, process.env[key]])), originalFetch = globalThis.fetch, secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  let closed = false, networkRequests = 0, instant = new Date("2026-12-03T12:00:00Z");
  async function close() { if (closed) return; closed = true; globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
  try {
    const people = await listingEditorActors(database, baseURL, secret), store = renderFixtureStorage(), now = () => new Date(instant), tick = (ms = 1001) => { instant = new Date(instant.getTime() + ms); };
    globalThis.fetch = async () => { networkRequests++; throw new Error("Bulk listing fixtures disable live marketplace, supplier and email traffic."); };
    const library = createListingLibraryService({ database: database.prisma, storage: store.storage, now }), drafts = createDraftRepository(database.prisma);
    setFixtureListingLibraryService(library);
    const listings = [];
    for (let index = 0; index < 24; index++) listings.push(await library.create(people.owner, people.workspace.id, { title: `Botanical print ${String(index + 1).padStart(2, "0")}`, shopId: people.shopA.id, channel: "etsy", description: index === 0 ? "Merchant's custom botanical description remains unchanged." : "", requestKey: randomUUID() }));
    const foreign = await library.create(people.stranger, people.foreignWorkspace.id, { title: "Other merchant botanical print", shopId: people.foreignShop.id, channel: "etsy", requestKey: randomUUID() });
    const legacy = await drafts.create(people.owner, people.workspace.id, { title: "Legacy title-only print" });
    async function extra(title = "Botanical print 25") { return library.create(people.owner, people.workspace.id, { title, shopId: people.shopA.id, channel: "etsy", requestKey: randomUUID() }); }
    async function edit(id: string, changes: Record<string, unknown>) { const before = await library.get(people.owner, people.workspace.id, id); tick(); return library.save(people.owner, people.workspace.id, id, listingProfileSaveFields(before, changes)); }
    return { database, baseURL, secret, ...people, store, now, tick, library, drafts, listings, foreign, legacy, extra, edit, close, networkRequests: () => networkRequests };
  } catch (error) { await close(); throw error; }
}
export type BulkListingFixture = Awaited<ReturnType<typeof bulkListingFixtureBase>>;
