import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getDatabase } from "../../lib/db";
import { createArtworkService } from "../../lib/artwork/service";
import { createSceneService } from "../../lib/scenes/service";
import { createRenderWorker } from "../../lib/render-jobs/worker";
import { createTestDatabase } from "./database";
import { supplierConnectionActors } from "./supplier-connection-fixtures";
import { approvedScenePrint, savedSceneTemplate, sceneOpenings } from "./scene-fixtures";
import type { PortfolioPilotFixture } from "./portfolio-pilot-fixtures";
import { renderFixtureStorage } from "./render-storage";

export const PORTFOLIO_FIXTURE_ORIGIN = "https://doodlefleet.example.test";
export const portfolioFileHash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export const PORTFOLIO_PRIVATE_MARKERS = ["PRIVATE_BUYER_061_JAMIE", "PRIVATE_ADDRESS_061", "PRIVATE_PERSONALISATION_061", "fixture-private-capability", "X-Amz-Signature", "artwork-masters/", "artwork-staging/", "scene-images/", "mockup-assets/", "private-render-fixture"];

/** Verified merchant/operator accounts, accepted workspace grants and actual
 * immutable master -> approved print -> approved private scene. No live R2,
 * marketplace account, supplier order or merchant message is used. */
export async function createPortfolioFixture(baseURL = PORTFOLIO_FIXTURE_ORIGIN, options: { migrateThrough?: string } = {}) {
  const database = await createTestDatabase(options), secret = randomBytes(48).toString("hex"), originalFetch = globalThis.fetch;
  const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"], previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  let closed = false, externalRequests = 0, clock = new Date("2026-12-03T12:00:00.000Z");
  const now = () => new Date(clock);
  async function close() { if (closed) return; closed = true; globalThis.fetch = originalFetch; await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
  try {
    const people = await supplierConnectionActors(database, baseURL, secret), store = renderFixtureStorage();
    await database.prisma.workspace.update({ where: { id: people.workspace.id }, data: { name: "CosyHousePrints portfolio fixture" } });
    globalThis.fetch = async () => { externalRequests++; throw new Error("Portfolio fixtures never contact live providers."); };
    const context = { database: database.prisma, store, actor: people.owner, workspaceId: people.workspace.id, now };
    const print = await approvedScenePrint(context, { title: "Kingfisher wall print" });
    const artwork = createArtworkService({ database: database.prisma, storage: store.storage, now });
    const rights = await artwork.saveRights(people.owner, people.workspace.id, print.artworkId, print.version.id, { revision: 0, review: true, rights: {
      holder: "CosyHousePrints fixture merchant", basis: "Original merchant-owned artwork; fixture only", permittedUses: "Print sales and public portfolio marketing of this exact Kingfisher artwork version.", exclusivity: "Merchant owns the exclusive artwork rights", merchantInvolvement: "Merchant created the design and selected the print treatment", aiDisclosure: "No AI content in this generated local colour-marker fixture", productionDisclosure: "Private local fixture image processing only", reference: "PP061-FIXTURE-PUBLIC-RIGHTS-1", referenceUrl: "https://example.test/rights/kingfisher", briefId: null,
    } }); assert.equal(rights.status, "reviewed");
    const template = await savedSceneTemplate(context, { name: "Kingfisher light-oak room", openings: sceneOpenings().map((opening, index) => ({ ...opening, name: `Kingfisher frame ${index + 1}` })) });
    const scenes = createSceneService({ database: database.prisma, storage: store.storage, now });
    let scene = await scenes.queue(people.owner, people.workspace.id, { requestKey: randomUUID(), name: "Kingfisher approved room mockup", scenes: [{ templateVersionId: template.version.id, assignments: template.version.openings.map((opening) => ({ openingId: opening.id, printApprovalId: print.approvalId! })) }] });
    assert.equal((await createRenderWorker({ database: database.prisma, storage: store.storage, now }).runOnce()).completed, 1);
    scene = await scenes.get(people.owner, people.workspace.id, scene.batch.id); const image = scene.images[0], revision = image.current; assert.ok(revision.result);
    await scenes.inspect(people.owner, people.workspace.id, scene.batch.id, image.id, { revision: revision.number, outputChecksum: revision.result.sha256, fullImageReviewed: true });
    scene = await scenes.decide(people.owner, people.workspace.id, scene.batch.id, image.id, { revision: revision.number, outputChecksum: revision.result.sha256, decision: "approved", inspectedOutput: true });
    const sceneRevision = await database.prisma.sceneRevision.findUniqueOrThrow({ where: { id: revision.id }, include: { render: true, decision: true } });
    assert.equal(sceneRevision.decision?.decision, "approved"); assert.equal(sceneRevision.render.outputSha256, revision.result.sha256);
    const sourceBytes = Buffer.from(store.objects.get(sceneRevision.render.outputKey)!); assert.equal(portfolioFileHash(sourceBytes), sceneRevision.render.outputSha256);
    const privateSource = { workspaceId: people.workspace.id, masterVersionId: print.version.id, sourceKey: sceneRevision.render.outputKey, sceneRevisionId: revision.id, sourceChecksum: sceneRevision.render.outputSha256, privateNote: PORTFOLIO_PRIVATE_MARKERS.slice(0, 3).join(" ") };
    let pilotEvidence: Promise<PortfolioPilotFixture> | undefined;
    return { ...people, database, baseURL, secret, store, now, context, print, artwork, rights, template, scenes, scene, sceneRevision, sourceBytes, privateSource,
      ensurePilotEvidence() { return pilotEvidence ??= import("./portfolio-pilot-fixtures").then(({ preparePortfolioPilotEvidence }) => preparePortfolioPilotEvidence({ database, people, store, now, tick(milliseconds = 1001) { clock = new Date(clock.getTime() + milliseconds); }, baseURL, networkRequests: () => externalRequests })); },
      tick(milliseconds = 1001) { clock = new Date(clock.getTime() + milliseconds); }, setTime(value: string) { clock = new Date(value); }, close, networkRequests: () => externalRequests };
  } catch (error) { await close(); throw error; }
}
export type PortfolioFixture = Awaited<ReturnType<typeof createPortfolioFixture>>;
