import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { getDatabase } from "../../lib/db";
import type { ListingEditorDetail } from "../../lib/listings/policy";
import { createListingLibraryService } from "../../lib/listings/service";
import { createProductService } from "../../lib/products/service";
import { createBriefService } from "../../lib/workspaces/briefs";
import { createListingPublicationService } from "../../lib/listing-publication/service";
import { createShopSetupService } from "../../lib/workspaces/shop-setup";
import { listingEditorActors } from "./listing-editor-fixtures";
import { listingProfileSaveFields } from "./listing-profile-fixtures";
import { publicationFixtureSettings, readyListingPublicationDraft } from "./listing-publication-fixtures";
import { renderFixtureStorage } from "./render-storage";
import { approvedScenePrint } from "./scene-fixtures";
import { createTestDatabase } from "./database";
import { setFixtureListingLibraryService } from "./listing-editor-runtime";

export const SEO_REVIEW_FIXTURE_ORIGIN = "https://doodlefleet.example.test";
export const SEO_FIXTURE_TITLE = "Kingfisher botanical wall print";
export const SEO_FIXTURE_EDITED_TITLE = "Kingfisher bird print for a calm botanical home";
export const SEO_FIXTURE_SOURCE = "Etsy autocomplete, checked 3 December 2026";

/** Each fixture owns its PostgreSQL, verified identities, private bytes and
 * captured invitation email. It never opens the working application database. */
export async function seoReviewFixtureBase(baseURL = SEO_REVIEW_FIXTURE_ORIGIN, options: { rich?: boolean } = {}) {
  const database = await createTestDatabase(), keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], previous = Object.fromEntries(keys.map((key) => [key, process.env[key]])), originalFetch = globalThis.fetch, secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  let closed = false, externalRequests = 0, instant = new Date("2026-12-03T12:00:00Z");
  const now = () => new Date(instant), tick = (ms = 1001) => { instant = new Date(instant.getTime() + ms); };
  async function close() { if (closed) return; closed = true; globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
  try {
    const people = await listingEditorActors(database, baseURL, secret), store = renderFixtureStorage();
    globalThis.fetch = async () => { externalRequests++; throw new Error("SEO fixtures disable live AI, marketplace, supplier and email traffic."); };
    const context = { database: database.prisma, actor: people.owner, workspaceId: people.workspace.id, store, now };
    const library = createListingLibraryService({ database: database.prisma, storage: store.storage, now }), products = createProductService({ database: database.prisma, now });
    let listing: ListingEditorDetail;
    if (options.rich !== false) {
      const retained = await readyListingPublicationDraft(context, people.shopA.id);
      const framed = retained.product.variants.find((variant) => variant.frame !== "Unframed");
      if (framed) await products.retireVariant(people.owner, people.workspace.id, retained.product.product.id, framed.id);
      listing = await library.save(people.owner, people.workspace.id, retained.draft.listing.id, listingProfileSaveFields(retained.draft, { title: SEO_FIXTURE_TITLE, variants: retained.draft.editor.variants.map((variant) => ({ ...variant, enabled: variant.variantId !== framed?.id })) }));
    } else {
      const print = await approvedScenePrint(context, { title: "Kingfisher original master" });
      let product = await products.createProduct(people.owner, people.workspace.id, { name: SEO_FIXTURE_TITLE, type: "physical", artworkId: print.artworkId });
      product = await products.addVariant(people.owner, people.workspace.id, product.product.id, { sku: "KINGFISHER-A4-UNFRAMED", size: "A4", frame: "Unframed", finish: "Matt", status: "active" });
      listing = await library.create(people.owner, people.workspace.id, { title: SEO_FIXTURE_TITLE, productId: product.product.id, shopId: people.shopA.id, channel: "etsy", description: "A Kingfisher botanical art print supplied unframed in the selected A4 size.", tags: ["kingfisher print", "bird wall art"], requestKey: randomUUID() });
    }
    setFixtureListingLibraryService(library);
    const foreignListing = await library.create(people.stranger, people.foreignWorkspace.id, { title: "Private other merchant print", shopId: people.foreignShop.id, channel: "etsy", requestKey: randomUUID() });
    const setup = createShopSetupService({ database: database.prisma });
    const configured = await setup.get(people.owner, people.workspace.id, people.shopA.id);
    await setup.save(people.owner, people.workspace.id, people.shopA.id, { revision: configured.configuration?.revision ?? 0, channel: "etsy", content: { ...configured.configuration!.content, delivery: { destinations: "GB - United Kingdom", processingEstimate: "Made to order; dispatch in 1 to 3 business days." } } });
    const publication = createListingPublicationService({ database: database.prisma, storage: store.storage, now });
    const settings = await publication.get(people.owner, people.workspace.id, listing.listing.id);
    await publication.saveSettings(people.owner, people.workspace.id, listing.listing.id, { expectedVersion: settings.settings.version, content: publicationFixtureSettings, requestKey: randomUUID() });
    let originalApproval = null;
    if (options.rich !== false) {
      const reviewed = await publication.get(people.owner, people.workspace.id, listing.listing.id);
      assert.equal(reviewed.validation.blocking.length, 0, JSON.stringify(reviewed.validation.blocking));
      const approved = await publication.signoff(people.owner, people.workspace.id, listing.listing.id, { fingerprint: reviewed.fingerprint, reviewedSnapshot: reviewed.snapshot, requestKey: randomUUID(), note: "Fixture merchant approved the exact original unframed Kingfisher listing." });
      originalApproval = approved.currentApproval;
    }
    const briefs = createBriefService({ database: database.prisma, now });
    const created = await briefs.create(people.owner, people.workspace.id, { title: "CosyHousePrints Kingfisher brand and range" });
    let brief = await briefs.get(people.owner, people.workspace.id, created.id);
    await briefs.saveDraft(people.owner, people.workspace.id, created.id, { editRevision: brief.brief.editRevision, title: brief.brief.title, content: { intendedBuyers: "UK bird lovers and gift buyers furnishing a calm home.", purchaseOccasions: "New home and birthday gifts.", positioningReason: "Clear unframed print choices with warm, factual language.", initialChannels: "Etsy UK", deliveryCountries: "United Kingdom", marketReasons: "A focused UK print range.", proposedName: "CosyHousePrints", voice: "Warm, clear, calm and factual.", palette: "Kingfisher blue, sage and cream.", visualReferences: "The original Kingfisher artwork; clean unframed paper presentation." } });
    brief = await briefs.get(people.owner, people.workspace.id, created.id);
    await briefs.saveRangeItem(people.owner, people.workspace.id, created.id, { editRevision: brief.brief.editRevision, title: SEO_FIXTURE_TITLE, description: "A Kingfisher bird artwork supplied as a physical unframed paper print.", launchPriority: 1, formats: "A4 paper print", variants: "Unframed, matt finish", rationale: "Offer the original bird artwork in a clear unframed format.", salesChannels: "Etsy UK", deliveryCountries: "United Kingdom", listingId: listing.listing.id });
    brief = await briefs.get(people.owner, people.workspace.id, created.id);
    const submitted = await briefs.submit(people.owner, people.workspace.id, created.id, { editRevision: brief.brief.editRevision, reviewerId: people.owner.id, scope: "The exact Kingfisher audience, wording direction and unframed range.", changeSummary: "Approve factual creative direction for SEO review fixtures." });
    const acceptedBrief = await briefs.decide(people.owner, people.workspace.id, created.id, { version: submitted.version, decision: "accepted", comments: "Accepted clear, factual wording for the original unframed bird print." });
    listing = await library.get(people.owner, people.workspace.id, listing.listing.id);
    async function edit(changes: Record<string, unknown>) { tick(); const current = await library.get(people.owner, people.workspace.id, listing.listing.id); return library.save(people.owner, people.workspace.id, listing.listing.id, listingProfileSaveFields(current, changes)); }
    return { database, baseURL, secret, ...people, store, now, tick, library, products, listing, foreignListing, briefs, briefId: created.id, acceptedBrief, publication, originalApproval, edit, close, externalRequests: () => externalRequests };
  } catch (error) { await close(); throw error; }
}
export type SeoReviewFixtureBase = Awaited<ReturnType<typeof seoReviewFixtureBase>>;
