import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { register } from "node:module";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { promisify } from "node:util";
import sharp from "sharp";
import { createDoodleFleetAuth, type AuthEmail } from "../lib/auth/config";
import { getDatabase } from "../lib/db";
import { resolvePersonalWorkspace } from "../lib/data/workspaces";
import { createArtworkService } from "../lib/artwork/service";
import { createRenderJobService } from "../lib/render-jobs/service";
import { createRenderWorker } from "../lib/render-jobs/worker";
import { normalizePreviewSettings } from "../lib/render-jobs/policy";
import { renderArtworkPreview } from "../lib/render-jobs/renderer";
import type { WorkspaceActor } from "../lib/workspaces/access";
import { createInvitationService } from "../lib/workspaces/invitations";
import { createTestDatabase } from "./helpers/database";
import { renderFixtureStorage } from "./helpers/render-storage";
import { setFixtureRenderService } from "./helpers/render-runtime";

register(new URL("./helpers/render-runtime-loader.mjs", import.meta.url));
const baseURL = "https://doodlefleet.example.test";
type Identity = WorkspaceActor & { email: string; cookie: string };
const statusError = (status: number) => (error: unknown) => Boolean(error && typeof error === "object" && "status" in error && error.status === status);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

test("PP-014 additive migration preserves genuine PP-013 immutable masters and reviewed rights", async (t) => {
  const database = await createTestDatabase({ migrateThrough: "20261202080000_private_artwork_register" });
  t.after(() => database.close());
  const uploadId = randomUUID(); const versionId = randomUUID();
  await database.pool.query('INSERT INTO "user" (id,name,email,role,"emailVerified") VALUES (\'legacy-render-owner\',\'Existing merchant\',\'legacy-render-owner@example.test\',\'seller\',true)');
  await database.pool.query("INSERT INTO workspaces (id,owner_id,name) VALUES ('legacy-render-workspace','legacy-render-owner','CosyHousePrints')");
  await database.pool.query("INSERT INTO listings (id,owner_id,workspace_id,title) VALUES ('legacy-render-listing','legacy-render-owner','legacy-render-workspace','T-Rex nursery print')");
  await database.pool.query("INSERT INTO artworks (id,workspace_id,title,creator_id,creator_name,created_at,updated_at) VALUES ('legacy-render-art','legacy-render-workspace','T-Rex original','legacy-render-owner','Existing merchant','2026-12-01T10:00:00.123456Z','2026-12-01T10:00:00.123456Z')");
  await database.pool.query("INSERT INTO artwork_uploads (id,artwork_id,workspace_id,request_key,version_id,staging_key,final_key,filename,content_type,byte_size,uploader_id,uploader_name,status,operation_id,operation_expires_at,expires_at,created_at) VALUES ($1,'legacy-render-art','legacy-render-workspace',$2,$3,'artwork-staging/legacy-render-workspace/legacy-render-art/existing','artwork-versions/legacy-render-workspace/legacy-render-art/'||($3::uuid)::text||'/existing','T-Rex.png','image/png',123,'legacy-render-owner','Existing merchant','processing',$4,'2026-12-01T10:05:00Z','2026-12-01T10:10:00Z','2026-12-01T10:00:00.123456Z')", [uploadId, randomUUID(), versionId, randomUUID()]);
  await database.pool.query("INSERT INTO artwork_versions (id,artwork_id,workspace_id,upload_id,number,object_key,filename,content_type,byte_size,width,height,sha256,has_alpha,uploader_id,uploader_name,created_at) VALUES ($1,'legacy-render-art','legacy-render-workspace',$2,1,'artwork-versions/legacy-render-workspace/legacy-render-art/'||($1::uuid)::text||'/existing','T-Rex.png','image/png',123,7200,9000,$3,true,'legacy-render-owner','Existing merchant','2026-12-01T10:01:00.654321Z')", [versionId, uploadId, "a".repeat(64)]);
  await database.pool.query("UPDATE artwork_uploads SET status='completed',operation_id=NULL,operation_expires_at=NULL,completed_at='2026-12-01T10:01:00.654321Z' WHERE id=$1", [uploadId]);
  const rights = { holder: "Existing merchant", basis: "Original illustration", permittedUses: "Nursery prints", exclusivity: "Exclusive", merchantInvolvement: "Original drawing", aiDisclosure: "None", productionDisclosure: "Print partner" };
  await database.pool.query("INSERT INTO artwork_rights_revisions (id,version_id,artwork_id,workspace_id,revision,status,content,actor_id,actor_name,created_at) VALUES ('legacy-render-rights',$1,'legacy-render-art','legacy-render-workspace',1,'reviewed',$2::jsonb,'legacy-render-owner','Existing merchant','2026-12-01T10:02:00.123456Z')", [versionId, JSON.stringify(rights)]);
  const tables = ["user", "workspaces", "listings", "artworks", "artwork_uploads", "artwork_versions", "artwork_rights_revisions"];
  // Compare every pre-existing column while permitting additive nullable metadata.
  const columns = new Map<string, string[]>();
  for (const table of tables) columns.set(table, (await database.pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [table])).rows.map((row) => row.column_name));
  async function records() { const result: Record<string, unknown[]> = {}; for (const table of tables) result[table] = (await database.pool.query(`SELECT to_jsonb(record) AS data FROM "${table}" record`)).rows.map((row) => Object.fromEntries(columns.get(table)!.map((column) => [column, row.data[column]]))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); return result; }
  const before = await records(); await database.migrate(); assert.deepEqual(await records(), before); await database.migrate(); assert.deepEqual(await records(), before);
  await promisify(execFile)(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "diff", "--config", "prisma7.config.ts", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], { cwd: resolve("."), env: { ...process.env, DATABASE_URL: database.connectionString }, windowsHide: true });
});

test("PP-014 durable jobs render exact private versions and recover independently of browser requests", async (t) => {
  const database = await createTestDatabase();
  const environmentKeys = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUST_RAILWAY_PROXY"];
  const previous = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  const secret = randomBytes(48).toString("hex");
  Object.assign(process.env, { DATABASE_URL: database.connectionString, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: baseURL, AUTH_TRUST_RAILWAY_PROXY: "false" });
  t.after(async () => { await getDatabase().$disconnect(); await database.close(); for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const verificationEmails: AuthEmail[] = []; const invitationEmails: AuthEmail[] = [];
  const auth = createDoodleFleetAuth({ database: database.prisma, baseURL, secret, trustRailwayProxy: true, sendEmail: async (message) => { verificationEmails.push(message); } });
  const invitations = createInvitationService({ database: database.prisma, baseURL, sendEmail: async (message) => { invitationEmails.push(message); } });
  let accounts = 0;
  async function identity(name: string): Promise<Identity> {
    const email = name + "@example.test"; const ip = "192.0.2." + (++accounts);
    const signup = await auth.handler(new Request(baseURL + "/api/auth/sign-up/email", { method: "POST", headers: { origin: baseURL, "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify({ name, email, password: "RenderFixture1234!", callbackURL: "/dashboard" }) }));
    assert.equal(signup.status, 200); const { user } = await signup.json();
    const link = verificationEmails.findLast((message) => message.to === email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link);
    const verified = await auth.handler(new Request(link, { headers: { origin: baseURL, "x-real-ip": ip } })); assert.equal(verified.status, 302);
    return { id: user.id, email, role: "seller", emailVerified: true, cookie: verified.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ") };
  }
  const owner = await identity("render-owner"); const operator = await identity("render-operator"); const reviewer = await identity("render-reviewer"); const other = await identity("render-other"); const admin = await identity("render-admin");
  await database.prisma.user.update({ where: { id: admin.id }, data: { role: "admin" } }); admin.role = "admin";
  const workspace = await resolvePersonalWorkspace(database.prisma, owner); const foreignWorkspace = await resolvePersonalWorkspace(database.prisma, other); const personalWorkspace = await resolvePersonalWorkspace(database.prisma, operator);
  async function grant(person: Identity, role: "operator" | "reviewer") { await invitations.invite(owner, workspace.id, person.email, role); const link = invitationEmails.findLast((message) => message.to === person.email)?.text.match(/https?:\/\/\S+/)?.[0]; assert.ok(link); await invitations.accept(person, new URL(link).pathname.split("/").at(-1)!); }
  await grant(operator, "operator"); await grant(reviewer, "reviewer");
  const store = renderFixtureStorage(); let clock = new Date("2026-12-02T11:00:00Z");
  const service = createRenderJobService({ database: database.prisma, storage: store.storage, now: () => clock }); setFixtureRenderService(service);
  const artwork = createArtworkService({ database: database.prisma, storage: store.storage, now: () => clock });
  const worker = () => createRenderWorker({ database: database.prisma, storage: store.storage, now: () => clock, leaseMs: 1000, retryDelayMs: 1 });
  const original = await sharp({ create: { width: 720, height: 900, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: Buffer.from('<svg width="100" height="100"><path d="M10 85V35L35 10h55v35H55v20h25v20H35v10H10z" fill="#cc8860"/></svg>'), left: 300, top: 400 }]).png().toBuffer();
  const revised = await sharp({ create: { width: 720, height: 900, channels: 4, background: { r: 210, g: 140, b: 100, alpha: 0.4 } } }).png().toBuffer();
  async function master(title: string, bytes = original, person = owner, workspaceId = workspace.id, artworkId?: string) {
    clock = new Date(clock.getTime() + 1);
    const upload = await artwork.beginUpload(person, workspaceId, { requestKey: randomUUID(), ...(artworkId ? { artworkId } : { title }), filename: title + ".png", contentType: "image/png", byteSize: bytes.length });
    store.upload(upload.upload.url, bytes); const version = await artwork.completeUpload(person, workspaceId, upload.artworkId, { uploadId: upload.uploadId });
    const record = await database.prisma.artworkVersion.findUniqueOrThrow({ where: { id: version.id } }); return { artworkId: upload.artworkId, version, key: record.objectKey, bytes };
  }
  const request = (person: Identity | null, path: string, method = "GET", body?: unknown, origin = baseURL) => new Request(baseURL + path, { method, headers: { ...(person ? { cookie: person.cookie } : {}), ...(method !== "GET" ? { origin, "content-type": "application/json" } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const collection = await import("../app/api/workspaces/[workspaceId]/jobs/route");
  const detailRoute = await import("../app/api/workspaces/[workspaceId]/jobs/[jobId]/route");
  const retryRoute = await import("../app/api/workspaces/[workspaceId]/jobs/[jobId]/items/[itemId]/retry/route");
  const fileRoute = await import("../app/api/workspaces/[workspaceId]/jobs/[jobId]/items/[itemId]/file/route");
  const path = `/api/workspaces/${workspace.id}/jobs`;
  const trex = await master("T-Rex nursery master");
  let first!: Awaited<ReturnType<typeof service.queue>>;

  await t.test("the real request persists a queued job promptly while the worker is stopped and fresh reads reconstruct it", async () => {
    const before = performance.now();
    const response = await collection.POST(request(operator, path, "POST", { requestKey: randomUUID(), versionIds: [trex.version.id], settings: { maxEdge: 512 } }), { params: Promise.resolve({ workspaceId: workspace.id }) });
    assert.equal(response.status, 201); first = await response.json();
    assert.ok(performance.now() - before < 3000, "Enqueue cannot wait for image processing.");
    assert.equal(first.job.status, "queued"); assert.deepEqual(first.job.counts, { total: 1, queued: 1, running: 0, completed: 0, failed: 0 });
    assert.equal(store.calls.filter((call) => call.key.startsWith("artwork-previews/")).length, 0, "A web request must not read or write render output.");
    const reopened = await createRenderJobService({ database: database.prisma, storage: store.storage }).get(owner, workspace.id, first.job.id);
    assert.equal(reopened.job.status, "queued"); assert.equal(reopened.items[0].inputVersion.id, trex.version.id);
    const refreshed = await detailRoute.GET(request(owner, path + "/" + first.job.id), { params: Promise.resolve({ workspaceId: workspace.id, jobId: first.job.id }) }); assert.equal(refreshed.status, 200);
  });

  await t.test("a later worker completes the exact version and exposes only a private checksum-verified aspect-preserving preview", async () => {
    await worker().runOnce();
    const finished = await service.get(owner, workspace.id, first.job.id); const item = finished.items[0];
    assert.equal(finished.job.status, "completed"); assert.equal(finished.job.counts.completed, 1); assert.equal(item.status, "completed"); assert.ok(item.result);
    assert.equal(item.result.contentType, "image/png"); assert.equal(item.result.height, 512); assert.ok(Math.abs(item.result.width / item.result.height - 720 / 900) < 0.002);
    const file = await service.download(owner, workspace.id, first.job.id, item.id); assert.equal(sha(file.bytes), item.result.sha256);
    const metadata = await sharp(file.bytes).metadata(); assert.equal(metadata.hasAlpha, true); assert.equal(metadata.width, item.result.width);
    assert.deepEqual(store.objects.get(trex.key), original, "Generating a preview cannot overwrite or re-encode its master.");
    const response = await fileRoute.GET(request(owner, `${path}/${first.job.id}/items/${item.id}/file?download=1`), { params: Promise.resolve({ workspaceId: workspace.id, jobId: first.job.id, itemId: item.id }) });
    assert.equal(response.status, 200); assert.match(response.headers.get("cache-control") ?? "", /private.*no-store/u); assert.equal(response.headers.get("x-content-type-options"), "nosniff"); assert.equal(sha(Buffer.from(await response.arrayBuffer())), item.result.sha256);
    assert.doesNotMatch(JSON.stringify(finished), /artwork-previews\/|artwork-versions\/|X-Amz|fixture-private-capability/u);
  });

  await t.test("duplicate request delivery and new batch links reuse one logical output for the exact input, settings and renderer", async () => {
    const input = { requestKey: randomUUID(), versionIds: [trex.version.id], settings: { maxEdge: 512 } };
    const [one, two] = await Promise.all([service.queue(owner, workspace.id, input), service.queue(owner, workspace.id, input)]);
    assert.equal(one.job.id, two.job.id); assert.equal(one.items[0].id, first.items[0].id);
    const linked = await service.queue(owner, workspace.id, { ...input, requestKey: randomUUID() }); assert.notEqual(linked.job.id, one.job.id); assert.equal(linked.items[0].id, one.items[0].id); assert.equal(linked.items[0].status, "completed");
    const before = store.calls.filter((call) => call.operation === "write" && call.key.startsWith("artwork-previews/")).length;
    await worker().runOnce(); assert.equal(store.calls.filter((call) => call.operation === "write" && call.key.startsWith("artwork-previews/")).length, before);
    await assert.rejects(service.queue(owner, workspace.id, { ...input, settings: { maxEdge: 1024 } }), statusError(409));
    await assert.rejects(service.retry(owner, workspace.id, first.job.id, first.items[0].id), statusError(409));
  });

  await t.test("a batch keeps successful output while one item fails bounded retries and only the failed item is retried", async () => {
    const good = await master("Batch good"); const bad = await master("Batch retry");
    const job = await service.queue(owner, workspace.id, { requestKey: randomUUID(), versionIds: [good.version.id, bad.version.id], settings: { maxEdge: 512 } });
    store.failReads.add(bad.key);
    for (let pass = 0; pass < 5; pass++) { await worker().runOnce({ concurrency: 2 }); clock = new Date(clock.getTime() + 60_000); }
    let current = await service.get(owner, workspace.id, job.job.id);
    assert.deepEqual(current.job.counts, { total: 2, completed: 1, failed: 1, queued: 0, running: 0 });
    const successful = current.items.find((item) => item.status === "completed")!; const failed = current.items.find((item) => item.status === "failed")!;
    assert.ok(failed.lastError); assert.ok(failed.canRetry); assert.ok(failed.attempts <= 3);
    const successfulHash = sha((await service.download(owner, workspace.id, job.job.id, successful.id)).bytes);
    const writes = store.calls.filter((call) => call.operation === "write" && call.key.startsWith("artwork-previews/")).length;
    store.failReads.delete(bad.key);
    const retryContext = { params: Promise.resolve({ workspaceId: workspace.id, jobId: job.job.id, itemId: failed.id }) };
    const retries = await Promise.all([retryRoute.POST(request(operator, `${path}/${job.job.id}/items/${failed.id}/retry`, "POST", {}), retryContext), retryRoute.POST(request(operator, `${path}/${job.job.id}/items/${failed.id}/retry`, "POST", {}), retryContext)]);
    assert.deepEqual(retries.map((response) => response.status).sort(), [200, 409]);
    assert.equal(await database.prisma.renderRetry.count({ where: { renderId: failed.id } }), 1, "Duplicate retry clicks record one explicit retry grant.");
    await worker().runOnce({ concurrency: 2 }); current = await service.get(owner, workspace.id, job.job.id);
    assert.equal(current.job.counts.completed, 2); assert.equal(current.job.counts.failed, 0);
    assert.equal(sha((await service.download(owner, workspace.id, job.job.id, successful.id)).bytes), successfulHash);
    assert.equal(store.calls.filter((call) => call.operation === "write" && call.key.startsWith("artwork-previews/")).length, writes + 1, "Retrying one failure must never rerender successful batch items.");
  });

  await t.test("two workers claim separate items and duplicate processing cannot reverse a completed result", async () => {
    const left = await master("Concurrent left"); const right = await master("Concurrent right");
    const job = await service.queue(owner, workspace.id, { requestKey: randomUUID(), versionIds: [left.version.id, right.version.id], settings: { maxEdge: 512 } });
    const firstWorker = worker(); const secondWorker = worker(); const [a, b] = await Promise.all([firstWorker.claim(), secondWorker.claim()]); assert.ok(a); assert.ok(b); assert.notEqual(a.id, b.id);
    await Promise.all([firstWorker.process(a), secondWorker.process(b)]);
    const before = await service.get(owner, workspace.id, job.job.id); assert.equal(before.job.counts.completed, 2);
    await firstWorker.process(a); const after = await service.get(owner, workspace.id, job.job.id);
    assert.deepEqual(after.items.map((item) => item.result?.sha256), before.items.map((item) => item.result?.sha256));
  });

  await t.test("an abandoned lease recovers after restart and a lost output-write response preserves one retrievable result", async () => {
    const source = await master("Crash recovery"); const job = await service.queue(owner, workspace.id, { requestKey: randomUUID(), versionIds: [source.version.id], settings: { maxEdge: 512 } });
    const prior = worker(); const abandoned = await prior.claim(); assert.ok(abandoned);
    assert.equal((await service.get(owner, workspace.id, job.job.id)).job.status, "running");
    clock = new Date(clock.getTime() + 2000); store.loseNextWriteResponse(); await worker().runOnce();
    clock = new Date(clock.getTime() + 60_000); await worker().runOnce();
    const finished = await service.get(owner, workspace.id, job.job.id); assert.equal(finished.items[0].status, "completed"); assert.ok(finished.items[0].result);
    const before = sha((await service.download(owner, workspace.id, job.job.id, finished.items[0].id)).bytes);
    await prior.process(abandoned);
    assert.equal(sha((await service.download(owner, workspace.id, job.job.id, finished.items[0].id)).bytes), before);
    assert.equal((await service.get(owner, workspace.id, job.job.id)).items[0].completedAt?.getTime(), finished.items[0].completedAt?.getTime());
  });

  await t.test("version one finishing after version two remains attached to its original source and never replaces the newer preview", async () => {
    const v1 = await master("Out of order"); const old = await service.queue(owner, workspace.id, { requestKey: randomUUID(), versionIds: [v1.version.id], settings: { maxEdge: 512 } });
    const firstWorker = worker(); const firstClaim = await firstWorker.claim(); assert.ok(firstClaim);
    const v2 = await master("Revised out of order", revised, owner, workspace.id, v1.artworkId); const latest = await service.queue(owner, workspace.id, { requestKey: randomUUID(), versionIds: [v2.version.id], settings: { maxEdge: 512 } });
    await worker().runOnce(); const latestBefore = await service.download(owner, workspace.id, latest.job.id, latest.items[0].id);
    await firstWorker.process(firstClaim);
    const previous = await service.get(owner, workspace.id, old.job.id); const current = await service.get(owner, workspace.id, latest.job.id);
    assert.equal(previous.items[0].inputVersion.number, 1); assert.equal(current.items[0].inputVersion.number, 2); assert.notEqual(previous.items[0].id, current.items[0].id);
    assert.equal(sha((await service.download(owner, workspace.id, latest.job.id, latest.items[0].id)).bytes), sha(latestBefore.bytes));
    assert.notEqual(previous.items[0].result?.sha256, current.items[0].result?.sha256);
    assert.deepEqual((await artwork.download(owner, workspace.id, v1.artworkId, v1.version.id)).bytes, original); assert.deepEqual((await artwork.download(owner, workspace.id, v1.artworkId, v2.version.id)).bytes, revised);
  });

  await t.test("a restart after the preview upload recovers its permanent object before recording completion", async () => {
    const source = await master("Uploaded before worker crash"); const job = await service.queue(owner, workspace.id, { requestKey: randomUUID(), versionIds: [source.version.id], settings: { maxEdge: 512 } });
    const crashedWorker = worker(); const claim = await crashedWorker.claim(); assert.ok(claim);
    const generated = await renderArtworkPreview(source.bytes, normalizePreviewSettings({ maxEdge: 512 }));
    await store.storage.writeImmutable({ key: claim.outputKey, bytes: generated.bytes, contentType: "image/png" });
    assert.equal((await service.get(owner, workspace.id, job.job.id)).items[0].result, null, "An uploaded file alone is not a completed job.");
    clock = new Date(clock.getTime() + 2000); await worker().runOnce();
    const recovered = await service.get(owner, workspace.id, job.job.id); assert.equal(recovered.items[0].status, "completed"); assert.equal(recovered.items[0].result?.sha256, generated.sha256);
    assert.deepEqual(store.objects.get(claim.outputKey), generated.bytes); assert.equal(sha((await service.download(owner, workspace.id, job.job.id, claim.id)).bytes), generated.sha256);
    await crashedWorker.process(claim); assert.equal((await service.get(owner, workspace.id, job.job.id)).items[0].result?.sha256, generated.sha256);
  });

  await t.test("a stored output that cannot be read back stays incomplete until its private file is retrievable", async () => {
    const source = await master("Unreadable output"); const job = await service.queue(owner, workspace.id, { requestKey: randomUUID(), versionIds: [source.version.id], settings: { maxEdge: 512 } });
    const running = worker(); const claim = await running.claim(); assert.ok(claim); store.failReads.add(claim.outputKey);
    assert.equal((await running.process(claim)).status, "queued");
    assert.ok(store.objects.has(claim.outputKey)); const incomplete = await service.get(owner, workspace.id, job.job.id); assert.equal(incomplete.items[0].status, "queued"); assert.equal(incomplete.items[0].result, null);
    await assert.rejects(service.download(owner, workspace.id, job.job.id, claim.id), statusError(409));
    store.failReads.delete(claim.outputKey); clock = new Date(clock.getTime() + 2000); await worker().runOnce();
    assert.equal((await service.get(owner, workspace.id, job.job.id)).items[0].status, "completed");
  });

  await t.test("database guards retain completed output proof, exact version settings and append-only request history", async () => {
    const guardError = (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "P0001");
    await assert.rejects(database.pool.query("UPDATE artwork_renders SET status='queued',output_byte_size=NULL,output_width=NULL,output_height=NULL,output_sha256=NULL,output_content_type=NULL,completed_at=NULL WHERE id=$1", [first.items[0].id]), guardError);
    await assert.rejects(database.pool.query("UPDATE artwork_renders SET settings='{\"maxEdge\":1024}'::jsonb WHERE id=$1", [first.items[0].id]), guardError);
    await assert.rejects(database.pool.query("UPDATE render_jobs SET requester_id='forged-requester' WHERE id=$1", [first.job.id]), guardError);
    await assert.rejects(database.pool.query("DELETE FROM render_job_items WHERE job_id=$1", [first.job.id]), guardError);
    assert.equal((await service.get(owner, workspace.id, first.job.id)).items[0].status, "completed");
  });

  await t.test("real queue, detail, retry and file routes deny other workspaces, ungranted roles and forged input context", async () => {
    const foreign = await master("Other merchant", original, other, foreignWorkspace.id);
    for (const person of [reviewer, other, admin]) {
      assert.equal((await collection.GET(request(person, path), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 403);
      assert.equal((await detailRoute.GET(request(person, `${path}/${first.job.id}`), { params: Promise.resolve({ workspaceId: workspace.id, jobId: first.job.id }) })).status, 403);
      assert.equal((await fileRoute.GET(request(person, `${path}/${first.job.id}/items/${first.items[0].id}/file`), { params: Promise.resolve({ workspaceId: workspace.id, jobId: first.job.id, itemId: first.items[0].id }) })).status, 403);
    }
    assert.equal((await collection.GET(request(null, path), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 401);
    await assert.rejects(service.queue(owner, workspace.id, { requestKey: randomUUID(), versionIds: [foreign.version.id] }), statusError(404));
    await assert.rejects(service.queue(owner, workspace.id, { requestKey: randomUUID(), versionIds: [trex.version.id], settings: { maxEdge: 9999 } }), statusError(400));
    await assert.rejects(service.queue(owner, workspace.id, { requestKey: randomUUID(), versionIds: [trex.version.id], objectKey: foreign.key }), statusError(400));
    assert.equal((await collection.POST(request(owner, path, "POST", {}, "https://untrusted.example.test"), { params: Promise.resolve({ workspaceId: workspace.id }) })).status, 403);
  });

  await t.test("a separate current owner request authorises a deduplicated output after its Operator requester is revoked", async () => {
    const source = await master("Shared render authority");
    const delegated = await service.queue(operator, workspace.id, { requestKey: randomUUID(), versionIds: [source.version.id], settings: { maxEdge: 512 } });
    const owned = await service.queue(owner, workspace.id, { requestKey: randomUUID(), versionIds: [source.version.id], settings: { maxEdge: 512 } });
    assert.equal(delegated.items[0].id, owned.items[0].id);
    await invitations.revoke(owner, workspace.id, operator.id); await worker().runOnce();
    const completed = await service.get(owner, workspace.id, owned.job.id); assert.equal(completed.items[0].status, "completed");
    assert.ok((await service.download(owner, workspace.id, owned.job.id, owned.items[0].id)).bytes.length);
    await assert.rejects(service.get(operator, workspace.id, delegated.job.id), statusError(403));
    await grant(operator, "operator");
  });

  await t.test("revoked delegated requests cannot execute or request new results while personal work and historical successful outputs remain", async () => {
    const queuedMaster = await master("Revoked queued work"); const queued = await service.queue(operator, workspace.id, { requestKey: randomUUID(), versionIds: [queuedMaster.version.id], settings: { maxEdge: 512 } });
    await invitations.revoke(owner, workspace.id, operator.id);
    await worker().runOnce();
    const denied = await service.get(owner, workspace.id, queued.job.id); assert.equal(denied.items[0].status, "failed"); assert.ok(denied.items[0].lastError); assert.equal(denied.items[0].result, null);
    await assert.rejects(service.download(operator, workspace.id, first.job.id, first.items[0].id), statusError(403));
    await assert.rejects(service.retry(operator, workspace.id, queued.job.id, queued.items[0].id), statusError(403));
    await assert.rejects(service.queue(operator, workspace.id, { requestKey: randomUUID(), versionIds: [trex.version.id] }), statusError(403));
    const retained = await service.download(owner, workspace.id, first.job.id, first.items[0].id); assert.ok(retained.bytes.length);
    const personal = await master("Personal render", original, operator, personalWorkspace.id); const own = await service.queue(operator, personalWorkspace.id, { requestKey: randomUUID(), versionIds: [personal.version.id], settings: { maxEdge: 512 } });
    await worker().runOnce(); assert.equal((await service.get(operator, personalWorkspace.id, own.job.id)).job.status, "completed");
  });

  await t.test("the documented separate Node worker command processes persisted work after its web request ends", async () => {
    clock = new Date(Date.now() - 60_000);
    const source = await master("Separate CLI worker");
    const job = await service.queue(owner, workspace.id, { requestKey: randomUUID(), versionIds: [source.version.id], settings: { maxEdge: 512 } });
    const directory = await mkdtemp(join(tmpdir(), "doodlefleet-render-worker-fixture-"));
    try {
      await writeFile(join(directory, sha(Buffer.from(source.key))), source.bytes);
      const result = await promisify(execFile)(process.execPath, ["--conditions=react-server", "--import", "tsx", "--import", pathToFileURL(resolve("tests/helpers/render-worker-register.mjs")).href, resolve("scripts/render-worker.mjs"), "--once"], {
        cwd: resolve("."), windowsHide: true, timeout: 30_000,
        env: { ...process.env, DATABASE_URL: database.connectionString, RENDER_WORKER_CONCURRENCY: "1", DOODLEFLEET_RENDER_FIXTURE_DIRECTORY: directory, R2_ACCOUNT_ID: "a".repeat(32), R2_BUCKET_NAME: "private-render-fixture", R2_ACCESS_KEY_ID: "fixture-access-never-live", R2_SECRET_ACCESS_KEY: "fixture-secret-never-live" },
      });
      assert.match(result.stdout, /worker started/u); assert.match(result.stdout, /1 completed/u); assert.match(result.stdout, /worker stopped/u); assert.equal(result.stderr, "");
      assert.doesNotMatch(result.stdout, /fixture-secret|fixture-access|artwork-previews|T-Rex|postgresql:\/\//u);
      const finished = await service.get(owner, workspace.id, job.job.id); assert.equal(finished.items[0].status, "completed"); assert.ok(finished.items[0].result);
      const retained = await database.prisma.artworkRender.findUniqueOrThrow({ where: { id: finished.items[0].id } });
      const bytes = await readFile(join(directory, sha(Buffer.from(retained.outputKey)))); assert.equal(sha(bytes), finished.items[0].result.sha256);
      store.objects.set(retained.outputKey, bytes); assert.equal(sha((await service.download(owner, workspace.id, job.job.id, retained.id)).bytes), sha(bytes));
    } finally {
      const actual = await realpath(directory);
      assert.equal(dirname(actual), resolve(tmpdir())); assert.ok(basename(actual).startsWith("doodlefleet-render-worker-fixture-"));
      await rm(actual, { recursive: true, force: true });
    }
  });
});
