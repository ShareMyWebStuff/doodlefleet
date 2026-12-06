import { confirmFixtureCatalogueImpact } from "./helpers/confirm-catalogue-impact";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createMockupService } from "../lib/mockups/service";
import { createRenderJobService } from "../lib/render-jobs/service";
import { createRenderWorker } from "../lib/render-jobs/worker";
import { createSceneService } from "../lib/scenes/service";
import { renderSceneArtwork } from "../lib/scenes/renderer";
import { createInvitationService } from "../lib/workspaces/invitations";
import type { WorkspaceActor } from "../lib/workspaces/access";
import { createTestDatabase } from "./helpers/database";
import { hallwayOverlay, hallwayPhoto, mockupPixel, mockupSha } from "./helpers/mockup-fixtures";
import { renderFixtureStorage } from "./helpers/render-storage";
import { approvedScenePrint, savedSceneTemplate, sceneOpenings } from "./helpers/scene-fixtures";
import { setFixtureSceneService } from "./helpers/scene-runtime";

register(new URL("./helpers/scene-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
type Identity = WorkspaceActor & { email: string; cookie: string };
const denied = (status: number) => (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === status);

test("PP-017 additive migration preserves genuine PP-016 templates, previews, masters and approved print files", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202110000_mockup_template_editor" }); t.after(() => database.close());
  const actor = await database.prisma.user.create({ data: { id: "legacy-scene-owner", name: "Existing scene merchant", email: "legacy-scene-owner@example.test", emailVerified: true, role: "seller", banned: false } });
  const workspace = await resolvePersonalWorkspace(database.prisma, actor); const store = renderFixtureStorage(); const fixture = { database: database.prisma, store, actor, workspaceId: workspace.id };
  const print = await approvedScenePrint(fixture); const template = await savedSceneTemplate(fixture);
  const oldPreview = await template.service.downloadPreview(actor, workspace.id, template.detail.template.id, { version: 1 });
  const tables = ["user", "workspaces", "artworks", "artwork_uploads", "artwork_versions", "render_jobs", "artwork_renders", "render_job_items", "print_preparations", "print_revisions", "print_render_links", "print_visual_reviews", "print_approvals", "mockup_templates", "mockup_assets", "mockup_tests", "mockup_test_artworks", "mockup_template_versions"];
  // Compare every pre-existing column while permitting additive nullable metadata.
  const columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => row.column_name));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records(); await database.migrate(); assert.deepEqual(await records(), before); await database.migrate(); assert.deepEqual(await records(), before);
  assert.deepEqual((await template.service.downloadPreview(actor, workspace.id, template.detail.template.id, { version: 1 })).bytes, oldPreview.bytes);
  assert.deepEqual((await print.prints.download(actor, workspace.id, print.detail.preparation.id, { revision: 1, purpose: "full" })).bytes, print.full.bytes);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});

test("PP-017 ordered private scenes use approved papers, durable jobs and immutable file decisions", async (t) => {
  const database = await createTestDatabase(); const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"]; const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]])); const secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const verificationEmails: AuthEmail[] = []; const invitationEmails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, trustRailwayProxy: true, sendEmail: async (email) => { verificationEmails.push(email); } });
  const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async (email) => { invitationEmails.push(email); } }); let account = 0;
  async function identity(name: string): Promise<Identity> {
    const email = name + "@example.test"; const ip = "192.0.2." + (++account); const signup = await auth.handler(new Request(baseURL + "/api/auth/sign-up/email", { method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify({ name, email, password: "SceneFixture1234!", callbackURL: "/dashboard" }) })); assert.equal(signup.status, 200); const { user } = await signup.json();
    const link = verificationEmails.findLast((entry) => entry.to === email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link); const verified = await auth.handler(new Request(link, { headers: { origin: baseURL, "x-real-ip": ip } })); assert.equal(verified.status, 302);
    return { id: user.id, email, role: "seller", emailVerified: true, cookie: verified.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ") };
  }
  const owner = await identity("scene-owner"); const operator = await identity("scene-operator"); const reviewer = await identity("scene-reviewer"); const stranger = await identity("scene-stranger"); const admin = await identity("scene-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner); const foreignWorkspace = await resolvePersonalWorkspace(database.prisma, stranger); const personalWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  for (const [person, role] of [[operator, "operator"], [reviewer, "reviewer"]] as const) { await invitations.invite(owner, workspace.id, person.email, role); const link = invitationEmails.findLast((entry) => entry.to === person.email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link); await invitations.accept(person, new URL(link).pathname.split("/").at(-1)!); }
  const store = renderFixtureStorage(); let clock = new Date("2026-12-02T15:00:00Z"); const now = () => clock; const fixture = { database: database.prisma, store, actor: owner, workspaceId: workspace.id, now };
  const trex = await approvedScenePrint(fixture); const botanical = await approvedScenePrint(fixture, { title: "Botanical nursery print", background: "#ff00ff" }); const unapproved = await approvedScenePrint(fixture, { title: "Not approved", approve: false });
  const hallway = await savedSceneTemplate(fixture); const second = await savedSceneTemplate(fixture, { name: "Second hallway", overlay: false });
  const service = createSceneService({ database: database.prisma, storage: store.storage, now }); const jobs = createRenderJobService({ database: database.prisma, storage: store.storage, now }); setFixtureSceneService(service, jobs);
  const worker = () => createRenderWorker({ database: database.prisma, storage: store.storage, now, leaseMs: 1000, retryDelayMs: 1 });
  const assignments = sceneOpenings().map((opening, index) => ({ openingId: opening.id, printApprovalId: (index === 0 ? trex : botanical).approvalId! }));
  const spec = (templateVersionId = hallway.version.id) => ({ templateVersionId, assignments });
  const originalQueue = { requestKey: randomUUID(), name: "CosyHousePrints listing scenes", scenes: [spec(), spec(second.version.id)] };
  const collection = await import("../app/api/workspaces/[workspaceId]/scene-images/route"); const optionsRoute = await import("../app/api/workspaces/[workspaceId]/scene-images/options/route"); const detailRoute = await import("../app/api/workspaces/[workspaceId]/scene-images/[batchId]/route");
  const reviseRoute = await import("../app/api/workspaces/[workspaceId]/scene-images/[batchId]/images/[imageId]/revise/route"); const inspectRoute = await import("../app/api/workspaces/[workspaceId]/scene-images/[batchId]/images/[imageId]/revisions/[revisionNumber]/inspect/route"); const decideRoute = await import("../app/api/workspaces/[workspaceId]/scene-images/[batchId]/images/[imageId]/revisions/[revisionNumber]/decide/route");
  const retryRoute = await import("../app/api/workspaces/[workspaceId]/scene-images/[batchId]/images/[imageId]/revisions/[revisionNumber]/retry/route"); const fileRoute = await import("../app/api/workspaces/[workspaceId]/scene-images/[batchId]/images/[imageId]/revisions/[revisionNumber]/file/route");
  const jobsRoute = await import("../app/api/workspaces/[workspaceId]/jobs/[jobId]/route"); const path = `/api/workspaces/${workspace.id}/scene-images`;
  const request = (person: Identity | null, suffix = "", method = "GET", body?: unknown, origin = baseURL) => new Request(baseURL + path + suffix, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method !== "GET" ? { origin, "content-type": "application/json" } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const context = (batchId: string, imageId?: string, revision = 1) => ({ params: Promise.resolve({ workspaceId: workspace.id, batchId, imageId: imageId ?? "", revisionNumber: String(revision) }) });
  const queue = (templateVersionId = hallway.version.id, person = owner) => service.queue(person, workspace.id, { requestKey: randomUUID(), name: "Additional room scenes", scenes: [spec(templateVersionId)] });
  let batch!: Awaited<ReturnType<typeof service.get>>; let revisedTemplateVersion!: string; let approvedOneBytes!: Buffer; let revisedRequest!: { revision: number; requestKey: string; templateVersionId: string; assignments: typeof assignments };

  await t.test("actual verified API persists an ordered batch while the worker is stopped and concurrent repeated submissions create it once", async () => {
    const input = originalQueue;
    const created = await collection.POST(request(operator, "", "POST", input), { params: Promise.resolve({ workspaceId: workspace.id }) }); assert.equal(created.status, 201); batch = await created.json();
    const repeated = await Promise.all([service.queue(operator, workspace.id, input), service.queue(operator, workspace.id, input)]); assert.equal(repeated[0].batch.id, batch.batch.id); assert.equal(repeated[1].batch.id, batch.batch.id);
    assert.equal(await database.prisma.sceneBatch.count({ where: { workspaceId: workspace.id } }), 1); assert.deepEqual(batch.images.map((image) => image.current.status), ["queued", "queued"]); assert.deepEqual(batch.images.map((image) => image.displayOrder), [1, 2]);
    const refreshed = await detailRoute.GET(request(operator, `/${batch.batch.id}`), context(batch.batch.id)); assert.equal(refreshed.status, 200); assert.deepEqual((await refreshed.json()).images.map((image: { id: string }) => image.id), batch.images.map((image) => image.id));
    assert.doesNotMatch(JSON.stringify(batch), /objectKey|stagingKey|leaseId|X-Amz|private-render-fixture/u);
    await assert.rejects(service.queue(operator, workspace.id, { ...input, name: "Changed idempotency payload" }), denied(409));
  });

  await t.test("queue validation rejects unapproved, incomplete, foreign or incompatible assignments before creating jobs", async () => {
    const before = await database.prisma.renderJob.count(); const bad = (value: unknown) => service.queue(owner, workspace.id, value); const input = { requestKey: randomUUID(), name: "Invalid scenes", scenes: [spec()] };
    await assert.rejects(bad({ ...input, scenes: [{ ...spec(), assignments: assignments.slice(0, 1) }] }), denied(400));
    await assert.rejects(bad({ ...input, scenes: [{ ...spec(), assignments: [...assignments, assignments[0]] }] }), denied(400));
    await assert.rejects(bad({ ...input, scenes: [{ ...spec(), assignments: [{ ...assignments[0], printApprovalId: unapproved.detail.current.id }, assignments[1]] }] }), (error: unknown) => denied(400)(error) || denied(404)(error));
    await assert.rejects(bad({ ...input, scenes: [{ templateVersionId: randomUUID(), assignments }] }), (error: unknown) => denied(400)(error) || denied(404)(error));
    const incompatible = sceneOpenings(); incompatible[0].ratio = { family: "2:3", orientation: "portrait", overridden: true }; const wrongRatio = await savedSceneTemplate(fixture, { name: "Wrong paper ratio", openings: incompatible }); await assert.rejects(bad({ ...input, scenes: [spec(wrongRatio.version.id)] }), (error: unknown) => denied(400)(error) && /Left T-Rex frame.*ratio/iu.test(String(error)));
    await assert.rejects(bad({ ...input, requesterId: stranger.id }), denied(400)); assert.equal(await database.prisma.renderJob.count(), before);
    assert.equal((await collection.POST(request(owner, "", "POST", input, "https://untrusted.example.test"), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 403);
  });

  await t.test("editing and archiving a template after queuing cannot alter the exact saved version used by those jobs", async () => {
    const mockups = createMockupService({ database: database.prisma, storage: store.storage, now }); let changed = await mockups.get(owner, workspace.id, hallway.detail.template.id); const openings = sceneOpenings(); openings[0].corners = openings[0].corners.map((point) => ({ x: point.x + 35, y: point.y })) as typeof openings[0]["corners"];
    changed = await mockups.saveDraft(owner, workspace.id, changed.template.id, { revision: changed.template.revision, name: "Hallway moved frame", baseAssetId: hallway.base.id, overlayAssetId: hallway.overlay!.id, openings });
    changed = await mockups.testPlacement(owner, workspace.id, changed.template.id, { revision: changed.template.revision, requestKey: randomUUID() }); changed = await mockups.saveVersion(owner, workspace.id, changed.template.id, { revision: changed.template.revision, testId: changed.currentTest!.id }); revisedTemplateVersion = changed.versions[0].id;
    await assert.rejects(mockups.archive(owner, workspace.id, second.detail.template.id, { revision: second.detail.template.revision }), denied(409)); await confirmFixtureCatalogueImpact(database.prisma, owner, workspace.id, { sourceKind: "template_version", sourceId: second.version.id, operation: "archive" }, now);
    assert.equal((await service.queue(operator, workspace.id, originalQueue)).batch.id, batch.batch.id, "Retrying the original request recovers its existing batch even after a source template is archived.");
    const left = worker(); const right = worker(); const claims = await Promise.all([left.claim(), right.claim()]); assert.ok(claims[0]); assert.ok(claims[1]); assert.notEqual(claims[0].id, claims[1].id);
    const first = claims.find((claim) => claim!.id === batch.images[0].current.renderId)!; const last = claims.find((claim) => claim!.id === batch.images[1].current.renderId)!; assert.ok(first); assert.ok(last);
    assert.equal((await right.process(last)).status, "completed"); assert.equal((await service.get(owner, workspace.id, batch.batch.id)).images[0].current.status, "running"); assert.equal((await left.process(first)).status, "completed");
    batch = await service.get(owner, workspace.id, batch.batch.id); assert.deepEqual(batch.images.map((image) => image.displayOrder), [1, 2]); assert.deepEqual(batch.images.map((image) => image.current.status), ["completed", "completed"]);
    const job = await jobsRoute.GET(request(owner), { params: Promise.resolve({ workspaceId: workspace.id, jobId: batch.images[0].current.jobId }) }); assert.equal(job.status, 200); const jobDetail = await job.json(); const exactItem = jobDetail.items.find((item: { id: string }) => item.id === batch.images[0].current.renderId); assert.equal(exactItem.kind, "scene"); assert.equal(exactItem.settings.templateVersionId, hallway.version.id);
    await assert.rejects(queue(second.version.id), denied(400));
  });

  await t.test("multi-opening render maps the actual approved paper with its saved crop and border beneath the overlay", async () => {
    const file = await fileRoute.GET(request(operator), context(batch.batch.id, batch.images[0].id)); assert.equal(file.status, 200); assert.match(file.headers.get("cache-control") ?? "", /private.*no-store/u); approvedOneBytes = Buffer.from(await file.arrayBuffer()); assert.equal(mockupSha(approvedOneBytes), batch.images[0].current.result!.sha256);
    assert.deepEqual(await mockupPixel(approvedOneBytes, 110, 100), [255, 255, 255, 255], "The approved white paper border reaches the frame edge; it must not be cropped again.");
    assert.deepEqual(await mockupPixel(approvedOneBytes, 220, 150), [0, 255, 0, 255]); assert.deepEqual(await mockupPixel(approvedOneBytes, 220, 200), [0, 127, 0, 255], "The transparent shadow remains above the paper.");
    assert.deepEqual(await mockupPixel(approvedOneBytes, 620, 250), [255, 0, 255, 255]); assert.deepEqual(await mockupPixel(approvedOneBytes, 20, 20), [220, 220, 220, 255]);
    assert.deepEqual((await trex.prints.download(owner, workspace.id, trex.detail.preparation.id, { revision: 1, purpose: "full" })).bytes, trex.full.bytes);
    assert.equal(mockupSha((await service.download(owner, workspace.id, batch.batch.id, batch.images[0].id, 1)).bytes), mockupSha(approvedOneBytes));
  });

  await t.test("full-image inspection is an explicit exact-checksum prerequisite and duplicate inspection preserves its original evidence", async () => {
    const image = batch.images[0]; const outputChecksum = image.current.result!.sha256;
    await assert.rejects(service.decide(owner, workspace.id, batch.batch.id, image.id, { revision: 1, outputChecksum, decision: "approved", inspectedOutput: true }), denied(409));
    assert.equal((await inspectRoute.POST(request(operator, "", "POST", { outputChecksum, fullImageReviewed: false }), context(batch.batch.id, image.id))).status, 400);
    await assert.rejects(service.inspect(operator, workspace.id, batch.batch.id, image.id, { revision: 1, outputChecksum: "f".repeat(64), fullImageReviewed: true }), denied(409));
    const input = { revision: 1, outputChecksum, fullImageReviewed: true, notes: "Inspected corners, white border and frame shadows at full image size." }; await Promise.all([service.inspect(operator, workspace.id, batch.batch.id, image.id, input), service.inspect(operator, workspace.id, batch.batch.id, image.id, input)]);
    const refreshed = await service.get(owner, workspace.id, batch.batch.id); assert.equal(refreshed.images[0].current.inspection?.actorName, "scene-operator"); assert.equal(refreshed.images[0].current.inspection?.outputChecksum, outputChecksum); assert.equal(await database.prisma.sceneInspection.count({ where: { revisionId: image.current.id } }), 1);
    assert.equal((await decideRoute.POST(request(operator, "", "POST", { outputChecksum, decision: "approved", inspectedOutput: true }), context(batch.batch.id, image.id))).status, 403);
    batch = refreshed;
  });

  await t.test("approving one scene and rejecting another records separate once-only outcomes with a required correction reason", async () => {
    const first = batch.images[0]; const secondImage = batch.images[1]; const outputChecksum = first.current.result!.sha256; const approved = { revision: 1, outputChecksum, decision: "approved", inspectedOutput: true };
    await Promise.all([service.decide(owner, workspace.id, batch.batch.id, first.id, approved), service.decide(owner, workspace.id, batch.batch.id, first.id, approved)]);
    await service.inspect(owner, workspace.id, batch.batch.id, secondImage.id, { revision: 1, outputChecksum: secondImage.current.result!.sha256, fullImageReviewed: true });
    assert.equal((await decideRoute.POST(request(owner, "", "POST", { outputChecksum: secondImage.current.result!.sha256, decision: "rejected", inspectedOutput: true }), context(batch.batch.id, secondImage.id))).status, 400);
    const rejected = { revision: 1, outputChecksum: secondImage.current.result!.sha256, decision: "rejected", reason: "Move the left frame away from the room edge.", inspectedOutput: true }; await Promise.all([service.decide(owner, workspace.id, batch.batch.id, secondImage.id, rejected), service.decide(owner, workspace.id, batch.batch.id, secondImage.id, rejected)]);
    batch = await service.get(owner, workspace.id, batch.batch.id); assert.equal(batch.images[0].current.decision?.decision, "approved"); assert.equal(batch.images[1].current.decision?.decision, "rejected"); assert.match(batch.images[1].current.decision?.reason ?? "", /Move the left frame/u); assert.equal(await database.prisma.sceneDecision.count({ where: { revisionId: { in: batch.images.map((image) => image.current.id) } } }), 2);
  });

  await t.test("revising only the rejected slot preserves selection order and the other scene's approval and private bytes", async () => {
    const secondImage = batch.images[1]; const firstBefore = JSON.parse(JSON.stringify(batch.images[0])); const input = { revision: 1, requestKey: randomUUID(), ...spec(revisedTemplateVersion) }; revisedRequest = input;
    const response = await reviseRoute.POST(request(operator, "", "POST", input), context(batch.batch.id, secondImage.id)); assert.equal(response.status, 200); const retry = await service.revise(operator, workspace.id, batch.batch.id, secondImage.id, input); batch = retry;
    assert.deepEqual(JSON.parse(JSON.stringify(batch.images[0])), firstBefore); assert.deepEqual(batch.images.map((image) => image.displayOrder), [1, 2]); assert.equal(batch.images[1].current.number, 2); assert.equal(batch.images[1].history.length, 2); assert.equal(batch.images[1].current.decision, null); assert.equal(batch.images[1].history.find((revision) => revision.number === 1)?.decision?.decision, "rejected");
    await assert.rejects(service.decide(owner, workspace.id, batch.batch.id, secondImage.id, { revision: 1, outputChecksum: secondImage.current.result!.sha256, decision: "approved", inspectedOutput: true }), denied(409));
    await worker().runOnce(); batch = await service.get(owner, workspace.id, batch.batch.id); const current = batch.images[1].current; assert.equal(current.status, "completed"); await service.inspect(owner, workspace.id, batch.batch.id, secondImage.id, { revision: 2, outputChecksum: current.result!.sha256, fullImageReviewed: true }); await service.decide(owner, workspace.id, batch.batch.id, secondImage.id, { revision: 2, outputChecksum: current.result!.sha256, decision: "approved", inspectedOutput: true });
    batch = await service.get(owner, workspace.id, batch.batch.id); assert.equal(batch.images[1].current.decision?.decision, "approved"); assert.deepEqual((await service.download(owner, workspace.id, batch.batch.id, batch.images[0].id, 1)).bytes, approvedOneBytes); assert.ok((await service.download(owner, workspace.id, batch.batch.id, batch.images[1].id, 1)).bytes.length);
  });

  await t.test("competing conflicting decisions produce one terminal outcome and one stored decision", async () => {
    const target = await queue(revisedTemplateVersion); assert.equal(target.images[0].current.renderId, batch.images[1].current.renderId, "Matching immutable scene settings reuse the existing logical output across batches."); await worker().runOnce(); const ready = await service.get(owner, workspace.id, target.batch.id); const image = ready.images[0]; const outputChecksum = image.current.result!.sha256; await service.inspect(owner, workspace.id, target.batch.id, image.id, { revision: 1, outputChecksum, fullImageReviewed: true });
    const outcomes = await Promise.allSettled([service.decide(owner, workspace.id, target.batch.id, image.id, { revision: 1, outputChecksum, decision: "approved", inspectedOutput: true }), service.decide(owner, workspace.id, target.batch.id, image.id, { revision: 1, outputChecksum, decision: "rejected", reason: "Choose a different room", inspectedOutput: true })]); assert.equal(outcomes.filter((outcome) => outcome.status === "fulfilled").length, 1); const failure = outcomes.find((outcome) => outcome.status === "rejected"); assert.ok(failure && failure.status === "rejected" && denied(409)(failure.reason)); assert.equal(await database.prisma.sceneDecision.count({ where: { revisionId: image.current.id } }), 1);
  });

  await t.test("failed-only retry preserves a successful scene and a bounded provider error remains actionable", async () => {
    const good = await savedSceneTemplate(fixture, { name: "Independent success" }); const bad = await savedSceneTemplate(fixture, { name: "Independent failure" }); const badSource = await database.prisma.mockupAsset.findUniqueOrThrow({ where: { id: bad.base.id } }); store.failReads.add(badSource.objectKey);
    const target = await service.queue(owner, workspace.id, { requestKey: randomUUID(), name: "Partial scene batch", scenes: [spec(good.version.id), spec(bad.version.id)] }); for (let pass = 0; pass < 4; pass++) { await worker().runOnce({ concurrency: 2 }); clock = new Date(clock.getTime() + 60_000); }
    let current = await service.get(owner, workspace.id, target.batch.id); assert.deepEqual(current.images.map((image) => image.current.status), ["completed", "failed"]); const successful = current.images[0]; const failed = current.images[1]; const checksum = successful.current.result!.sha256; const sourceWrites = store.calls.filter((call) => call.operation === "write").length; assert.ok(failed.current.lastError);
    assert.equal((await retryRoute.POST(request(owner, "", "POST", {}), context(target.batch.id, successful.id))).status, 409); store.failReads.delete(badSource.objectKey);
    const duplicate = await Promise.all([retryRoute.POST(request(operator, "", "POST", {}), context(target.batch.id, failed.id)), retryRoute.POST(request(operator, "", "POST", {}), context(target.batch.id, failed.id))]); assert.deepEqual(duplicate.map((response) => response.status).sort(), [200, 409]);
    await worker().runOnce(); current = await service.get(owner, workspace.id, target.batch.id); assert.deepEqual(current.images.map((image) => image.current.status), ["completed", "completed"]); assert.equal(current.images[0].current.result!.sha256, checksum); assert.equal(store.calls.filter((call) => call.operation === "write").length, sourceWrites + 1);
  });

  await t.test("an abandoned scene lease and lost immutable-upload response recover without reversing a successful result", async () => {
    const template = await savedSceneTemplate(fixture, { name: "Crash recovery room" }); const target = await queue(template.version.id); const previousWorker = worker(); const abandoned = await previousWorker.claim(); assert.ok(abandoned); clock = new Date(clock.getTime() + 2000); store.loseNextWriteResponse(); await worker().runOnce(); clock = new Date(clock.getTime() + 60_000); await worker().runOnce();
    const completed = await service.get(owner, workspace.id, target.batch.id); assert.equal(completed.images[0].current.status, "completed"); const before = await service.download(owner, workspace.id, target.batch.id, completed.images[0].id, 1); await previousWorker.process(abandoned); const after = await service.download(owner, workspace.id, target.batch.id, completed.images[0].id, 1); assert.deepEqual(before.bytes, after.bytes); assert.equal((await service.get(owner, workspace.id, target.batch.id)).images[0].current.result!.sha256, mockupSha(before.bytes));
  });

  await t.test("a worker crash after uploading a scene recovers that exact object before recording completion", async () => {
    const template = await savedSceneTemplate(fixture, { name: "Uploaded before crash room" }); const target = await queue(template.version.id); const crashed = worker(); const claim = await crashed.claim(); assert.ok(claim); const rendered = await renderSceneArtwork({ base: await hallwayPhoto(), overlay: await hallwayOverlay(), openings: sceneOpenings(), papers: { [assignments[0].openingId]: trex.full.bytes, [assignments[1].openingId]: botanical.full.bytes } }); await store.storage.writeImmutable({ key: claim.outputKey, bytes: rendered.bytes, contentType: "image/png" }); assert.equal((await service.get(owner, workspace.id, target.batch.id)).images[0].current.result, null);
    clock = new Date(clock.getTime() + 2000); await worker().runOnce(); const completed = await service.get(owner, workspace.id, target.batch.id); assert.equal(completed.images[0].current.status, "completed"); assert.equal(completed.images[0].current.result!.sha256, rendered.sha256); await crashed.process(claim); assert.deepEqual((await service.download(owner, workspace.id, target.batch.id, completed.images[0].id, 1)).bytes, rendered.bytes);
  });

  await t.test("database guards preserve ordered scene identities, assignments, inspections and terminal decisions", async () => {
    const immutable = (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P0001"); const first = batch.images[0];
    await assert.rejects(database.pool.query("UPDATE scene_images SET display_order=99 WHERE id=$1", [first.id]), immutable); await assert.rejects(database.pool.query("UPDATE scene_revisions SET settings='{}'::jsonb WHERE id=$1", [first.current.id]), immutable); await assert.rejects(database.pool.query("DELETE FROM scene_assignments WHERE revision_id=$1", [first.current.id]), immutable); await assert.rejects(database.pool.query("DELETE FROM scene_inspections WHERE revision_id=$1", [first.current.id]), immutable); await assert.rejects(database.pool.query("UPDATE scene_decisions SET decision='rejected',reason='forged' WHERE revision_id=$1", [first.current.id]), immutable);
    for (const invalid of ["null", '{"kind":null}']) await assert.rejects(database.pool.query("INSERT INTO artwork_renders (id,workspace_id,artwork_id,input_version_id,settings,settings_hash,renderer_version,output_key) SELECT $1,workspace_id,artwork_id,input_version_id,$2::jsonb,$3,renderer_version,'scene-images/'||workspace_id||'/'||($1::uuid)::text||'/output' FROM artwork_renders WHERE id=$4", [randomUUID(), invalid, "d".repeat(64), first.current.renderId]), (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "23514"));
    assert.deepEqual((await service.download(owner, workspace.id, batch.batch.id, first.id, 1)).bytes, approvedOneBytes);
  });

  await t.test("private routes and exact-reference validation prevent another seller, Reviewer or ungranted Admin from seeing scene files", async () => {
    const foreign = await approvedScenePrint({ ...fixture, actor: stranger, workspaceId: foreignWorkspace.id }); const foreignTemplate = await savedSceneTemplate({ ...fixture, actor: stranger, workspaceId: foreignWorkspace.id });
    for (const person of [null, stranger, reviewer, admin]) {
      const status = person ? 403 : 401; assert.equal((await collection.GET(request(person), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, status); assert.equal((await optionsRoute.GET(request(person), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, status); assert.equal((await detailRoute.GET(request(person), context(batch.batch.id))).status, status); assert.equal((await fileRoute.GET(request(person), context(batch.batch.id, batch.images[0].id))).status, status);
      assert.equal((await inspectRoute.POST(request(person, "", "POST", { outputChecksum: batch.images[0].current.result!.sha256, fullImageReviewed: true }), context(batch.batch.id, batch.images[0].id))).status, status);
    }
    const before = await database.prisma.sceneBatch.count(); await assert.rejects(service.queue(owner, workspace.id, { requestKey: randomUUID(), name: "Foreign paper", scenes: [{ ...spec(), assignments: [{ ...assignments[0], printApprovalId: foreign.approvalId }, assignments[1]] }] }), (error: unknown) => denied(400)(error) || denied(404)(error)); await assert.rejects(queue(foreignTemplate.version.id), (error: unknown) => denied(400)(error) || denied(404)(error)); assert.equal(await database.prisma.sceneBatch.count(), before);
    assert.doesNotMatch(JSON.stringify(await service.get(owner, workspace.id, batch.batch.id)), /objectKey|stagingKey|leaseId|X-Amz|private-render-fixture/u);
  });

  await t.test("revocation blocks an already-open scene form and private download, invalidates queued delegated execution, and preserves personal access", async () => {
    const template = await savedSceneTemplate(fixture, { name: "Queued before revocation" }); const queued = await queue(template.version.id, operator); const openImage = batch.images[1]; const currentTemplate = await hallway.service.get(owner, workspace.id, hallway.detail.template.id); await assert.rejects(hallway.service.archive(owner, workspace.id, currentTemplate.template.id, { revision: currentTemplate.template.revision }), denied(409)); await confirmFixtureCatalogueImpact(database.prisma, owner, workspace.id, { sourceKind: "template_version", sourceId: hallway.version.id, operation: "archive" }, now); assert.equal((await service.revise(operator, workspace.id, batch.batch.id, openImage.id, revisedRequest)).images[1].currentRevision, 2, "The exact saved revision request remains recoverable after template archival."); await assert.rejects(queue(revisedTemplateVersion), denied(400));
    const retained = await database.prisma.artworkRender.findUniqueOrThrow({ where: { id: batch.images[0].current.renderId } }); const blocked = store.blockRead(retained.outputKey); const downloading = service.download(operator, workspace.id, batch.batch.id, batch.images[0].id, 1); const deniedDuringRead = assert.rejects(downloading, denied(403)); await blocked.started; await invitations.revoke(owner, workspace.id, operator.id); blocked.release(); await deniedDuringRead;
    assert.equal((await inspectRoute.POST(request(operator, "", "POST", { outputChecksum: openImage.current.result!.sha256, fullImageReviewed: true }), context(batch.batch.id, openImage.id, openImage.currentRevision))).status, 403); assert.equal((await reviseRoute.POST(request(operator, "", "POST", { revision: openImage.currentRevision, requestKey: randomUUID(), ...spec() }), context(batch.batch.id, openImage.id))).status, 403); assert.equal((await fileRoute.GET(request(operator), context(batch.batch.id, batch.images[0].id))).status, 403);
    const writes = store.calls.filter((call) => call.operation === "write").length; await worker().runOnce(); const stopped = await service.get(owner, workspace.id, queued.batch.id); assert.equal(stopped.images[0].current.status, "failed"); assert.equal(store.calls.filter((call) => call.operation === "write").length, writes);
    assert.equal((await service.list(operator, personalWorkspace.id)).access.id, personalWorkspace.id); assert.deepEqual((await service.download(owner, workspace.id, batch.batch.id, batch.images[0].id, 1)).bytes, approvedOneBytes);
  });
});
