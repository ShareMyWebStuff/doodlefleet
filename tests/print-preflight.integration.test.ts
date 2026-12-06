import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import sharp from "sharp";
import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createArtworkService } from "../lib/artwork/service";
import { createRenderJobService, enqueueRenderJobInTransaction } from "../lib/render-jobs/service";
import { createRenderWorker } from "../lib/render-jobs/worker";
import { createPrintService } from "../lib/prints/service";
import { createPrintRenderSettings, normalizePrintSettings } from "../lib/prints/geometry";
import { PRINT_RENDERER_VERSION } from "../lib/prints/renderer";
import { createInvitationService } from "../lib/workspaces/invitations";
import { getVerifiedWorkspaceActor, withWorkspaceAccess, type WorkspaceActor } from "../lib/workspaces/access";
import { createTestDatabase } from "./helpers/database";
import { renderFixtureStorage } from "./helpers/render-storage";
import { setFixtureRenderService } from "./helpers/render-runtime";
import { setFixturePrintService } from "./helpers/print-runtime";
import { edgeMarkedMaster, printHash } from "./helpers/print-fixtures";

register(new URL("./helpers/print-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
type Identity = WorkspaceActor & { email: string; cookie: string };
const statusError = (status: number) => (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === status);
const printSettings = (extra: Record<string, unknown> = {}) => normalizePrintSettings({ size: { family: "4:5", width: 8, height: 10, unit: "in", orientation: "portrait" }, mode: "fill", position: { x: 0.5, y: 0.5 }, border: { size: 0, unit: "in", color: "#ffffff" }, ...extra });

test("PP-015 migration preserves genuine PP-014 masters, preview proofs and immutable request history", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202090000_durable_artwork_render_jobs" }); t.after(() => database.close());
  const uploadId = randomUUID(); const versionId = randomUUID(); const renderId = randomUUID(); const jobId = randomUUID();
  await database.pool.query('INSERT INTO "user" (id,name,email,role,"emailVerified") VALUES (\'legacy-print-owner\',\'Existing merchant\',\'legacy-print-owner@example.test\',\'seller\',true)');
  await database.pool.query("INSERT INTO workspaces (id,owner_id,name) VALUES ('legacy-print-workspace','legacy-print-owner','CosyHousePrints')");
  await database.pool.query("INSERT INTO artworks (id,workspace_id,title,creator_id,creator_name,created_at,updated_at) VALUES ('legacy-print-art','legacy-print-workspace','Existing T-Rex master','legacy-print-owner','Existing merchant','2026-12-02T08:00:00.123456Z','2026-12-02T08:00:00.123456Z')");
  await database.pool.query("INSERT INTO artwork_uploads (id,artwork_id,workspace_id,request_key,version_id,staging_key,final_key,filename,content_type,byte_size,uploader_id,uploader_name,status,operation_id,operation_expires_at,expires_at,created_at) VALUES ($1,'legacy-print-art','legacy-print-workspace',$2,$3,'artwork-staging/legacy-print-workspace/legacy-print-art/existing','artwork-versions/legacy-print-workspace/legacy-print-art/'||($3::uuid)::text||'/existing','T-Rex.png','image/png',123,'legacy-print-owner','Existing merchant','processing',$4,'2026-12-02T08:05:00Z','2026-12-02T08:10:00Z','2026-12-02T08:00:00.123456Z')", [uploadId, randomUUID(), versionId, randomUUID()]);
  await database.pool.query("INSERT INTO artwork_versions (id,artwork_id,workspace_id,upload_id,number,object_key,filename,content_type,byte_size,width,height,sha256,has_alpha,uploader_id,uploader_name,created_at) VALUES ($1,'legacy-print-art','legacy-print-workspace',$2,1,'artwork-versions/legacy-print-workspace/legacy-print-art/'||($1::uuid)::text||'/existing','T-Rex.png','image/png',123,7200,9000,$3,true,'legacy-print-owner','Existing merchant','2026-12-02T08:01:00.654321Z')", [versionId, uploadId, "a".repeat(64)]);
  await database.pool.query("UPDATE artwork_uploads SET status='completed',operation_id=NULL,operation_expires_at=NULL,completed_at='2026-12-02T08:01:00.654321Z' WHERE id=$1", [uploadId]);
  await database.pool.query("INSERT INTO artwork_rights_revisions (id,version_id,artwork_id,workspace_id,revision,status,content,actor_id,actor_name,created_at) VALUES ('legacy-print-rights',$1,'legacy-print-art','legacy-print-workspace',1,'reviewed',$2::jsonb,'legacy-print-owner','Existing merchant','2026-12-02T08:02:00.123456Z')", [versionId, JSON.stringify({ holder: "Existing merchant", basis: "Original illustration", permittedUses: "Nursery prints", exclusivity: "Exclusive", merchantInvolvement: "Original drawing", aiDisclosure: "None", productionDisclosure: "Print supplier" })]);
  await database.pool.query("INSERT INTO render_jobs (id,workspace_id,requester_id,requester_name,request_key,request_fingerprint,created_at) VALUES ($1,'legacy-print-workspace','legacy-print-owner','Existing merchant',$2,$3,'2026-12-02T08:03:00.123456Z')", [jobId, randomUUID(), "b".repeat(64)]);
  await database.pool.query("INSERT INTO artwork_renders (id,workspace_id,artwork_id,input_version_id,settings,settings_hash,renderer_version,output_key,status,attempt_count,retry_attempt,output_byte_size,output_width,output_height,output_sha256,output_content_type,completed_at,created_at,updated_at) VALUES ($1,'legacy-print-workspace','legacy-print-art',$2,$3::jsonb,$4,'preview-v1-sharp-existing-vips-existing','artwork-previews/legacy-print-workspace/'||($1::uuid)::text||'/preview','completed',2,1,421,1280,1600,$5,'image/png','2026-12-02T08:04:00.654321Z','2026-12-02T08:03:00.123456Z','2026-12-02T08:04:00.654321Z')", [renderId, versionId, JSON.stringify({ maxEdge: 1600, format: "png", fit: "inside", withoutEnlargement: true }), "c".repeat(64), "d".repeat(64)]);
  await database.pool.query("INSERT INTO render_job_items (job_id,render_id,workspace_id) VALUES ($1,$2,'legacy-print-workspace')", [jobId, renderId]);
  await database.pool.query("INSERT INTO render_retries (id,workspace_id,render_id,actor_id,actor_name,created_at) VALUES ($1,'legacy-print-workspace',$2,'legacy-print-owner','Existing merchant','2026-12-02T08:03:30.123456Z')", [randomUUID(), renderId]);
  const tables = ["user", "workspaces", "artworks", "artwork_uploads", "artwork_versions", "artwork_rights_revisions", "render_jobs", "artwork_renders", "render_job_items", "render_retries"];
  const columns = new Map<string, Set<string>>();
  for (const table of tables) columns.set(table, new Set((await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1", [table])).rows.map((row) => row.column_name)));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(Object.entries(row.data).filter(([key]) => columns.get(table)!.has(key)))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records(); await database.migrate(); assert.deepEqual(await records(), before); await database.migrate(); assert.deepEqual(await records(), before);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});

test("PP-015 print preparation keeps preflight, visual review and exact-file approval scoped to immutable revisions", async (t) => {
  const database = await createTestDatabase();
  const keys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"]; const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex"); Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const verificationEmails: AuthEmail[] = []; const invitationEmails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, trustRailwayProxy: true, sendEmail: async (message) => { verificationEmails.push(message); } });
  const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async (message) => { invitationEmails.push(message); } });
  let account = 0;
  async function identity(name: string): Promise<Identity> {
    const email = name + "@example.test"; const ip = "192.0.2." + (++account);
    const signup = await auth.handler(new Request(baseURL + "/api/auth/sign-up/email", { method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify({ name, email, password: "PrintFixture1234!", callbackURL: "/dashboard" }) }));
    assert.equal(signup.status, 200); const { user } = await signup.json(); const link = verificationEmails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link);
    const verified = await auth.handler(new Request(link, { headers: { origin: baseURL, "x-real-ip": ip } })); assert.equal(verified.status, 302);
    return { id: user.id, email, role: "seller", emailVerified: true, cookie: verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ") };
  }
  const owner = await identity("print-owner"); const operator = await identity("print-operator"); const reviewer = await identity("print-reviewer"); const other = await identity("print-other"); const admin = await identity("print-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner); const foreignWorkspace = await resolvePersonalWorkspace(database.prisma, other); const personalWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  async function grant(person: Identity, role: "operator" | "reviewer") { await invitations.invite(owner, workspace.id, person.email, role); const link = invitationEmails.findLast((message) => message.to === person.email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link); await invitations.accept(person, new URL(link).pathname.split("/").at(-1)!); }
  await grant(operator, "operator"); await grant(reviewer, "reviewer");
  const store = renderFixtureStorage(); let clock = new Date("2026-12-02T12:00:00Z");
  const artwork = createArtworkService({ database: database.prisma, storage: store.storage, now: () => clock });
  const jobs = createRenderJobService({ database: database.prisma, storage: store.storage, now: () => clock }); setFixtureRenderService(jobs);
  const prints = createPrintService({ database: database.prisma, storage: store.storage, now: () => clock }); setFixturePrintService(prints);
  const worker = () => createRenderWorker({ database: database.prisma, storage: store.storage, now: () => clock, leaseMs: 360_000, retryDelayMs: 1 });
  async function master(title: string, bytes: Buffer, person = owner, wid = workspace.id, artworkId?: string) {
    clock = new Date(clock.getTime() + 1);
    const upload = await artwork.beginUpload(person, wid, { requestKey: randomUUID(), ...(artworkId ? { artworkId } : { title }), filename: title + ".png", contentType: "image/png", byteSize: bytes.length }); store.upload(upload.upload.url, bytes);
    const version = await artwork.completeUpload(person, wid, upload.artworkId, { uploadId: upload.uploadId }); return { artworkId: upload.artworkId, version, bytes };
  }
  const sourceBytes = await edgeMarkedMaster(); const source = await master("T-Rex edge-marked master", sourceBytes);
  const smallBytes = await sharp({ create: { width: 1200, height: 1500, channels: 4, background: { r: 50, g: 100, b: 150, alpha: 1 } } }).withMetadata({ density: 1200 }).png().toBuffer();
  const small = await master("Low resolution master", smallBytes);
  const request = (person: Identity | null, path: string, method = "GET", body?: unknown, origin = baseURL) => new Request(baseURL + path, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method !== "GET" ? { origin, "content-type": "application/json" } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const collection = await import("../app/api/workspaces/[workspaceId]/prints/route");
  const detailRoute = await import("../app/api/workspaces/[workspaceId]/prints/[planId]/route");
  const queueRoute = await import("../app/api/workspaces/[workspaceId]/prints/[planId]/queue/route");
  const reviewRoute = await import("../app/api/workspaces/[workspaceId]/prints/[planId]/review/route");
  const approveRoute = await import("../app/api/workspaces/[workspaceId]/prints/[planId]/approve/route");
  const fileRoute = await import("../app/api/workspaces/[workspaceId]/prints/[planId]/revisions/[revision]/file/route");
  const path = `/api/workspaces/${workspace.id}/prints`;
  let plan!: Awaited<ReturnType<typeof prints.create>>;
  let approvedHash = ""; let approvedRenderId = ""; let approvedId = "";
  const context = (id: string) => ({ params: Promise.resolve({ workspaceId: workspace.id, planId: id }) });
  const revisionFileContext = (id: string, revision: number) => ({ params: Promise.resolve({ workspaceId: workspace.id, planId: id, revision: String(revision) }) });
  async function queueAndRun(id: string, revision: number, purpose: "preview" | "full", person = owner) {
    const queued = await prints.queue(person, workspace.id, id, { revision, purpose, requestKey: randomUUID() }); await worker().runOnce(); return { queued, data: await prints.get(owner, workspace.id, id) };
  }

  await t.test("actual API creation checks the verified workspace grant and preserves the selected exact master", async () => {
    for (const person of [null, reviewer, other, admin]) assert.equal((await collection.POST(request(person, path, "POST", { requestKey: randomUUID(), artworkId: source.artworkId, versionId: source.version.id, settings: printSettings() }), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, person ? 403 : 401);
    const key = randomUUID(); const input = { requestKey: key, artworkId: source.artworkId, versionId: source.version.id, settings: printSettings(), title: "T-Rex 8 by 10 print" };
    const response = await collection.POST(request(operator, path, "POST", input), { params: Promise.resolve({ workspaceId: workspace.id }) }); assert.equal(response.status, 201); plan = await response.json();
    const repeated = await prints.create(operator, workspace.id, input); assert.equal(repeated.preparation.id, plan.preparation.id);
    assert.equal(plan.current.version.id, source.version.id); assert.deepEqual(plan.current.geometry.outputPixels, { width: 2400, height: 3000 }); assert.equal(plan.current.geometry.effectivePpi.minimum, 900);
    assert.equal(plan.requirements.merchantDefaultPpi, 300); assert.equal(plan.requirements.verifiedSupplier, null, "The merchant default must not be represented as supplier verification.");
    assert.equal(plan.current.approved, false); assert.equal(plan.current.review, null); assert.equal(plan.current.approval, null);
    assert.doesNotMatch(JSON.stringify(plan), /X-Amz-Signature|artwork-versions\/|artwork-prints\//u);
    assert.equal((await collection.POST(request(owner, path, "POST", input, "https://untrusted.example.test"), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 403);
  });

  await t.test("the existing durable worker creates a 2400 by 3000 private file but rendering alone cannot approve it", async () => {
    const key = randomUUID(); const queued = await queueRoute.POST(request(operator, `${path}/${plan.preparation.id}/queue`, "POST", { revision: 1, purpose: "full", requestKey: key }), context(plan.preparation.id)); assert.equal(queued.status, 200);
    const data = await queued.json(); assert.ok(data.jobId); const repeated = await prints.queue(operator, workspace.id, plan.preparation.id, { revision: 1, purpose: "full", requestKey: key }); assert.equal(repeated.jobId, data.jobId); assert.equal(repeated.current.full?.renderId, data.current.full.renderId);
    const persisted = await prints.get(owner, workspace.id, plan.preparation.id); assert.equal(persisted.current.full?.status, "queued");
    await worker().runOnce(); plan = await prints.get(owner, workspace.id, plan.preparation.id); assert.equal(plan.current.full?.status, "completed"); assert.equal(plan.current.full?.result?.width, 2400); assert.equal(plan.current.full?.result?.height, 3000);
    approvedHash = plan.current.full!.result!.sha256; approvedRenderId = plan.current.full!.renderId;
    const denied = await approveRoute.POST(request(owner, `${path}/${plan.preparation.id}/approve`, "POST", { revision: 1, outputChecksum: approvedHash, inspectedOutput: true }), context(plan.preparation.id)); assert.equal(denied.status, 409);
    const file = await fileRoute.GET(request(owner, `${path}/${plan.preparation.id}/revisions/1/file?purpose=full&download=1`), revisionFileContext(plan.preparation.id, 1)); assert.equal(file.status, 200); assert.equal(file.headers.get("content-type"), "image/png"); assert.match(file.headers.get("cache-control") ?? "", /private.*no-store/u); assert.equal(printHash(Buffer.from(await file.arrayBuffer())), approvedHash);
  });

  await t.test("a required clipping review binds the proof checksum and owner approval records the exact full output once", async () => {
    plan = (await queueAndRun(plan.preparation.id, 1, "preview", operator)).data; const previewChecksum = plan.current.preview!.result!.sha256;
    assert.equal((await reviewRoute.POST(request(operator, `${path}/${plan.preparation.id}/review`, "POST", { revision: 1, previewChecksum, clippingConfirmed: false }), context(plan.preparation.id))).status, 400);
    assert.equal((await reviewRoute.POST(request(operator, `${path}/${plan.preparation.id}/review`, "POST", { revision: 1, previewChecksum: "f".repeat(64), clippingConfirmed: true }), context(plan.preparation.id))).status, 409);
    const review = await reviewRoute.POST(request(operator, `${path}/${plan.preparation.id}/review`, "POST", { revision: 1, previewChecksum, clippingConfirmed: true, notes: "Inspected all four cut edges; no nursery text is clipped." }), context(plan.preparation.id)); assert.equal(review.status, 200);
    assert.equal((await approveRoute.POST(request(operator, `${path}/${plan.preparation.id}/approve`, "POST", { revision: 1, outputChecksum: approvedHash, inspectedOutput: true }), context(plan.preparation.id))).status, 403);
    assert.equal((await approveRoute.POST(request(owner, `${path}/${plan.preparation.id}/approve`, "POST", { revision: 1, outputChecksum: approvedHash, inspectedOutput: false }), context(plan.preparation.id))).status, 400);
    assert.equal((await approveRoute.POST(request(owner, `${path}/${plan.preparation.id}/approve`, "POST", { revision: 1, outputChecksum: "e".repeat(64), inspectedOutput: true }), context(plan.preparation.id))).status, 409);
    const decisions = await Promise.all([prints.approve(owner, workspace.id, plan.preparation.id, { revision: 1, outputChecksum: approvedHash, inspectedOutput: true }), prints.approve(owner, workspace.id, plan.preparation.id, { revision: 1, outputChecksum: approvedHash, inspectedOutput: true })]);
    assert.ok(decisions.every((decision) => decision.current.approved)); approvedId = decisions[0].current.approval!.id; assert.equal(decisions[1].current.approval!.id, approvedId);
    plan = await prints.get(owner, workspace.id, plan.preparation.id); assert.equal(plan.current.approval?.outputChecksum, approvedHash); assert.equal(plan.current.approval?.actorName, "print-owner"); assert.equal(plan.current.approval?.renderId, approvedRenderId); assert.ok(plan.current.approval?.createdAt);
    assert.equal(printHash((await artwork.download(owner, workspace.id, source.artworkId, source.version.id)).bytes), printHash(sourceBytes));
  });

  await t.test("a changed crop requires a new review and retains the earlier approved file and immutable revision", async () => {
    const changed = printSettings({ size: { family: "2:3", width: 6, height: 9, unit: "in", orientation: "portrait" }, position: { x: 0, y: 0.5 } });
    plan = await prints.save(operator, workspace.id, plan.preparation.id, { revision: 1, versionId: source.version.id, settings: changed }); assert.equal(plan.current.number, 2); assert.equal(plan.current.review, null); assert.equal(plan.current.approval, null); assert.equal(plan.current.approved, false); assert.equal(plan.current.geometry.crop.left, 0);
    assert.ok(plan.current.checks.cropChangedSinceReview); assert.equal(plan.history.find((entry) => entry.number === 1)?.approval?.id, approvedId);
    const oldClick = await prints.approve(owner, workspace.id, plan.preparation.id, { revision: 1, outputChecksum: approvedHash, inspectedOutput: true });
    assert.equal(oldClick.current.number, 2); assert.equal(oldClick.current.approved, false); assert.equal(oldClick.history.find((entry) => entry.number === 1)?.approval?.id, approvedId, "An old retry may retain its own decision but must never approve the changed crop.");
    await assert.rejects(prints.save(operator, workspace.id, plan.preparation.id, { revision: 1, versionId: source.version.id, settings: printSettings() }), statusError(409));
    const old = await prints.download(owner, workspace.id, plan.preparation.id, { revision: 1, purpose: "full" }); assert.equal(printHash(old.bytes), approvedHash);
    const repeated = await prints.save(operator, workspace.id, plan.preparation.id, { revision: 2, versionId: source.version.id, settings: changed }); assert.equal(repeated.current.number, 2, "An unchanged save must not invent a new crop revision.");
  });

  await t.test("a failed print uses existing failed-item retry while prior approved outputs remain available", async () => {
    const queued = await prints.queue(operator, workspace.id, plan.preparation.id, { revision: 2, purpose: "full", requestKey: randomUUID() });
    const renderId = queued.current.full!.renderId; const retained = await database.prisma.artworkRender.findUniqueOrThrow({ where: { id: renderId } }); store.failWrites.add(retained.outputKey);
    for (let attempt = 0; attempt < 3; attempt++) { await worker().runOnce(); clock = new Date(clock.getTime() + 2000); }
    plan = await prints.get(owner, workspace.id, plan.preparation.id); assert.equal(plan.current.full?.status, "failed");
    assert.equal(printHash((await prints.download(owner, workspace.id, plan.preparation.id, { revision: 1, purpose: "full" })).bytes), approvedHash);
    const before = await database.prisma.artworkRender.findUniqueOrThrow({ where: { id: approvedRenderId } }); store.failWrites.delete(retained.outputKey);
    await jobs.retry(operator, workspace.id, queued.jobId, renderId); await worker().runOnce(); plan = await prints.get(owner, workspace.id, plan.preparation.id); assert.equal(plan.current.full?.status, "completed");
    assert.equal((await database.prisma.artworkRender.findUniqueOrThrow({ where: { id: approvedRenderId } })).attemptCount, before.attemptCount); assert.equal(plan.history.find((entry) => entry.number === 1)?.approval?.id, approvedId);
    await assert.rejects(prints.approve(owner, workspace.id, plan.preparation.id, { revision: 2, outputChecksum: plan.current.full!.result!.sha256, inspectedOutput: true }), statusError(409));
  });

  await t.test("an enlarged low-resolution file still has only 75 source PPI and cannot pass the required 300-PPI check", async () => {
    let low = await prints.create(operator, workspace.id, { requestKey: randomUUID(), artworkId: small.artworkId, versionId: small.version.id, settings: printSettings({ size: { family: "4:5", width: 16, height: 20, unit: "in", orientation: "portrait" } }) });
    assert.equal(low.current.geometry.effectivePpi.minimum, 75); assert.equal(low.current.checks.resolutionPassed, false);
    low = (await queueAndRun(low.preparation.id, 1, "preview", operator)).data;
    await prints.review(operator, workspace.id, low.preparation.id, { revision: 1, previewChecksum: low.current.preview!.result!.sha256, clippingConfirmed: true });
    low = (await queueAndRun(low.preparation.id, 1, "full", operator)).data; assert.equal(low.current.full?.result?.width, 4800); assert.equal(low.current.full?.result?.height, 6000); assert.equal(low.current.geometry.effectivePpi.minimum, 75);
    await assert.rejects(prints.approve(owner, workspace.id, low.preparation.id, { revision: 1, outputChecksum: low.current.full!.result!.sha256, inspectedOutput: true }), statusError(409));
    assert.equal((await prints.get(owner, workspace.id, low.preparation.id)).current.approval, null);
  });

  await t.test("a recorded protected text area crossing trim blocks approval even after a general visual check", async () => {
    let protectedPlan = await prints.create(owner, workspace.id, { requestKey: randomUUID(), artworkId: source.artworkId, versionId: source.version.id, settings: printSettings({ size: { family: "2:3", width: 6, height: 9, unit: "in", orientation: "portrait" }, protectedAreas: [{ x: 550, y: 4000, width: 100, height: 200, label: "T-Rex name" }] }) });
    assert.equal(protectedPlan.current.checks.resolutionPassed, true); assert.equal(protectedPlan.current.checks.trimPassed, false);
    protectedPlan = (await queueAndRun(protectedPlan.preparation.id, 1, "preview")).data; await prints.review(owner, workspace.id, protectedPlan.preparation.id, { revision: 1, previewChecksum: protectedPlan.current.preview!.result!.sha256, clippingConfirmed: true });
    protectedPlan = (await queueAndRun(protectedPlan.preparation.id, 1, "full")).data;
    await assert.rejects(prints.approve(owner, workspace.id, protectedPlan.preparation.id, { revision: 1, outputChecksum: protectedPlan.current.full!.result!.sha256, inspectedOutput: true }), statusError(409));
  });

  await t.test("a replacement master creates fresh print review without changing old master or approval references", async () => {
    const revisedBytes = await sharp({ create: { width: 7200, height: 9000, channels: 3, background: "#b8c5d2" } }).png().toBuffer(); const replacement = await master("Revised T-Rex master", revisedBytes, owner, workspace.id, source.artworkId);
    plan = await prints.save(operator, workspace.id, plan.preparation.id, { revision: 2, versionId: replacement.version.id, settings: printSettings() }); assert.equal(plan.current.number, 3); assert.equal(plan.current.version.id, replacement.version.id); assert.equal(plan.current.review, null); assert.equal(plan.current.approval, null);
    assert.equal(printHash((await prints.download(owner, workspace.id, plan.preparation.id, { revision: 1, purpose: "full" })).bytes), approvedHash);
    assert.equal(printHash((await artwork.download(owner, workspace.id, source.artworkId, source.version.id)).bytes), printHash(sourceBytes));
  });

  await t.test("an unapproved stale review tab cannot approve or review a different current crop", async () => {
    let stale = await prints.create(owner, workspace.id, { requestKey: randomUUID(), artworkId: small.artworkId, versionId: small.version.id, settings: printSettings({ size: { family: "4:5", width: 4, height: 5, unit: "in", orientation: "portrait" } }) });
    stale = (await queueAndRun(stale.preparation.id, 1, "preview")).data;
    const checksum = stale.current.preview!.result!.sha256;
    await prints.review(owner, workspace.id, stale.preparation.id, { revision: 1, previewChecksum: checksum, clippingConfirmed: true });
    stale = (await queueAndRun(stale.preparation.id, 1, "full")).data; const oldChecksum = stale.current.full!.result!.sha256;
    stale = await prints.save(owner, workspace.id, stale.preparation.id, { revision: 1, versionId: small.version.id, settings: printSettings({ size: { family: "2:3", width: 3, height: 4.5, unit: "in", orientation: "portrait" }, position: { x: 1, y: 0.5 } }) });
    assert.equal(stale.current.number, 2); assert.equal(stale.current.checks.resolutionPassed, true);
    await assert.rejects(prints.approve(owner, workspace.id, stale.preparation.id, { revision: 1, outputChecksum: oldChecksum, inspectedOutput: true }), statusError(409));
    await assert.rejects(prints.review(owner, workspace.id, stale.preparation.id, { revision: 1, previewChecksum: checksum, clippingConfirmed: true }), statusError(409));
    assert.ok((await prints.get(owner, workspace.id, stale.preparation.id)).history.every((revision) => revision.approval === null));
  });

  await t.test("JPEG format and quality form part of the durable render identity and exact approved download", async () => {
    const configured = printSettings({ size: { family: "4:5", width: 4, height: 5, unit: "in", orientation: "portrait" }, border: { size: 0.25, unit: "in", color: "#ffffff" }, format: "jpeg", quality: 80 });
    let jpeg = await prints.create(owner, workspace.id, { requestKey: randomUUID(), artworkId: small.artworkId, versionId: small.version.id, settings: configured });
    jpeg = (await queueAndRun(jpeg.preparation.id, 1, "preview")).data; await prints.review(owner, workspace.id, jpeg.preparation.id, { revision: 1, previewChecksum: jpeg.current.preview!.result!.sha256, clippingConfirmed: true });
    jpeg = (await queueAndRun(jpeg.preparation.id, 1, "full")).data; assert.equal(jpeg.current.full?.status, "completed"); assert.equal(jpeg.current.full?.result?.contentType, "image/jpeg");
    const oldId = jpeg.current.full!.renderId; const oldChecksum = jpeg.current.full!.result!.sha256;
    jpeg = await prints.approve(owner, workspace.id, jpeg.preparation.id, { revision: 1, outputChecksum: oldChecksum, inspectedOutput: true }); assert.equal(jpeg.current.approved, true);
    const file = await prints.download(owner, workspace.id, jpeg.preparation.id, { revision: 1, purpose: "full" }); assert.equal(file.contentType, "image/jpeg"); assert.equal(printHash(file.bytes), oldChecksum); assert.equal((await sharp(file.bytes).metadata()).density, 300);
    jpeg = await prints.save(owner, workspace.id, jpeg.preparation.id, { revision: 1, versionId: small.version.id, settings: { ...configured, quality: 100 } }); assert.equal(jpeg.current.approved, false);
    jpeg = (await queueAndRun(jpeg.preparation.id, 2, "full")).data; assert.notEqual(jpeg.current.full?.renderId, oldId, "Changed encoder quality must not reuse the previously approved logical output.");
    assert.equal(printHash((await prints.download(owner, workspace.id, jpeg.preparation.id, { revision: 1, purpose: "full" })).bytes), oldChecksum);
  });

  await t.test("a later renderer cannot replace a reviewed proof or the exact file retained by an earlier approval", async () => {
    const history = (await prints.get(owner, workspace.id, plan.preparation.id)).history.find((entry) => entry.number === 1)!;
    const retainedPreviewId = history.preview!.renderId; const retainedPreviewChecksum = history.preview!.result!.sha256;
    const immutableError = (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P0001");
    for (const purpose of ["preview", "full"] as const) {
      const settings = createPrintRenderSettings(history.version, history.settings, purpose === "preview" ? "print-preview" : "print-full");
      const future = await withWorkspaceAccess(database.prisma, owner, workspace.id, "artwork:upload", async (transaction, access) => enqueueRenderJobInTransaction(transaction, access, await getVerifiedWorkspaceActor(transaction, owner), { requestKey: randomUUID(), versionIds: [source.version.id], settings, rendererVersion: PRINT_RENDERER_VERSION + "-future", outputPrefix: "artwork-prints" }, clock));
      const futureRender = await database.prisma.artworkRender.findUniqueOrThrow({ where: { id: future.items[0].id } });
      const dimensions = purpose === "preview" ? { width: 1280, height: 1600 } : { width: 2400, height: 3000 };
      const bytes = await sharp({ create: { ...dimensions, channels: 3, background: "#12ab34" } }).png().toBuffer();
      const checksum = printHash(bytes); assert.notEqual(checksum, purpose === "preview" ? retainedPreviewChecksum : approvedHash);
      await store.storage.writeImmutable({ key: futureRender.outputKey, bytes, contentType: "image/png" });
      await database.pool.query("UPDATE artwork_renders SET status='completed',attempt_count=1,retry_attempt=1,output_byte_size=$1,output_width=$2,output_height=$3,output_sha256=$4,output_content_type='image/png',completed_at=$5,updated_at=$5 WHERE id=$6", [bytes.length, dimensions.width, dimensions.height, checksum, clock, futureRender.id]);
      await assert.rejects(database.pool.query("INSERT INTO print_render_links (id,revision_id,workspace_id,purpose,render_id,job_id,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)", [randomUUID(), history.id, workspace.id, purpose, futureRender.id, future.job.id, new Date(clock.getTime() + 1000)]), immutableError);
    }
    const refreshed = await prints.get(owner, workspace.id, plan.preparation.id); const old = refreshed.history.find((entry) => entry.number === 1)!;
    assert.equal(old.approval?.id, approvedId); assert.equal(old.full?.renderId, approvedRenderId); assert.equal(old.full?.result?.sha256, approvedHash); assert.equal(old.preview?.renderId, retainedPreviewId);
    assert.equal(printHash((await prints.download(owner, workspace.id, plan.preparation.id, { revision: 1, purpose: "full" })).bytes), approvedHash);
    assert.equal(printHash((await prints.download(owner, workspace.id, plan.preparation.id, { revision: 1, purpose: "preview" })).bytes), retainedPreviewChecksum);
    const oldDecision = await prints.approve(owner, workspace.id, plan.preparation.id, { revision: 1, outputChecksum: approvedHash, inspectedOutput: true }); assert.equal(oldDecision.current.approved, false); assert.equal(oldDecision.history.find((entry) => entry.number === 1)?.approval?.outputChecksum, approvedHash);
  });

  await t.test("print revision, review and approval history cannot be rewritten through direct database changes", async () => {
    const guardError = (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P0001");
    await assert.rejects(database.pool.query("UPDATE print_revisions SET settings='{}'::jsonb WHERE id=$1", [plan.history.find((entry) => entry.number === 1)!.id]), guardError);
    await assert.rejects(database.pool.query("UPDATE print_approvals SET output_checksum=$1 WHERE id=$2", ["f".repeat(64), approvedId]), guardError);
    await assert.rejects(database.pool.query("DELETE FROM print_approvals WHERE id=$1", [approvedId]), guardError);
    assert.equal((await prints.get(owner, workspace.id, plan.preparation.id)).history.find((entry) => entry.number === 1)?.approval?.id, approvedId);
  });

  await t.test("actual detail, queue, review, approval and version-file routes reject another workspace and forged settings", async () => {
    for (const person of [reviewer, other, admin]) {
      assert.equal((await detailRoute.GET(request(person, `${path}/${plan.preparation.id}`), context(plan.preparation.id))).status, 403);
      assert.equal((await queueRoute.POST(request(person, `${path}/${plan.preparation.id}/queue`, "POST", { revision: 3, purpose: "full", requestKey: randomUUID() }), context(plan.preparation.id))).status, 403);
      assert.equal((await reviewRoute.POST(request(person, `${path}/${plan.preparation.id}/review`, "POST", { revision: 3, previewChecksum: approvedHash, clippingConfirmed: true }), context(plan.preparation.id))).status, 403);
      assert.equal((await approveRoute.POST(request(person, `${path}/${plan.preparation.id}/approve`, "POST", { revision: 3, outputChecksum: approvedHash, inspectedOutput: true }), context(plan.preparation.id))).status, 403);
      assert.equal((await fileRoute.GET(request(person, `${path}/${plan.preparation.id}/revisions/1/file?purpose=full`), revisionFileContext(plan.preparation.id, 1))).status, 403);
    }
    const foreign = await master("Other merchant print", smallBytes, other, foreignWorkspace.id);
    await assert.rejects(prints.create(owner, workspace.id, { requestKey: randomUUID(), artworkId: foreign.artworkId, versionId: foreign.version.id, settings: printSettings() }), statusError(404));
    await assert.rejects(prints.save(owner, workspace.id, plan.preparation.id, { revision: 3, versionId: foreign.version.id, settings: printSettings() }), statusError(404));
    assert.equal((await detailRoute.PATCH(request(owner, `${path}/${plan.preparation.id}`, "PATCH", { revision: 3, versionId: source.version.id, settings: { ...printSettings(), crop: { left: 0, top: 0, width: 1, height: 1 } } }), context(plan.preparation.id))).status, 400);
    const listing = await collection.GET(request(owner, `${path}?artworkId=${source.artworkId}`), { params: Promise.resolve({ workspaceId: workspace.id }) }); assert.equal(listing.status, 200); assert.doesNotMatch(JSON.stringify(await listing.json()), /X-Amz-Signature|artwork-versions\/|artwork-prints\//u);
  });

  await t.test("revocation blocks an already-open print form and fresh downloads while preserving the person's personal artwork", async () => {
    await invitations.revoke(owner, workspace.id, operator.id);
    assert.equal((await detailRoute.PATCH(request(operator, `${path}/${plan.preparation.id}`, "PATCH", { revision: 3, versionId: source.version.id, settings: printSettings() }), context(plan.preparation.id))).status, 403);
    assert.equal((await queueRoute.POST(request(operator, `${path}/${plan.preparation.id}/queue`, "POST", { revision: 3, purpose: "preview", requestKey: randomUUID() }), context(plan.preparation.id))).status, 403);
    assert.equal((await fileRoute.GET(request(operator, `${path}/${plan.preparation.id}/revisions/1/file?purpose=full`), revisionFileContext(plan.preparation.id, 1))).status, 403);
    assert.equal(printHash((await prints.download(owner, workspace.id, plan.preparation.id, { revision: 1, purpose: "full" })).bytes), approvedHash);
    const personal = await master("Personal print master", smallBytes, operator, personalWorkspace.id); const mine = await prints.create(operator, personalWorkspace.id, { requestKey: randomUUID(), artworkId: personal.artworkId, versionId: personal.version.id, settings: printSettings() }); assert.equal(mine.preparation.currentRevision, 1);
  });
});
